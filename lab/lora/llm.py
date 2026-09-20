"""OpenAI-compatible chat client for the lab — the Python twin of `src/lib/llm/client.ts`.

Same shape as the TypeScript side, for the same reasons:

* Wanda's gateway times a request out at 200 s and does **not** retry, so the retry loop lives
  here: exponential backoff with jitter on 5xx / 429 / connect + read timeouts, and never on a
  4xx that isn't 429 (a bad schema will never succeed).
* Local models are thinking models. `chat_template_kwargs: {"enable_thinking": false}` is the
  only switch that actually works on Qwen3 through vLLM; `/no_think` in the prompt does not.
* Throughput comes from a small thread pool over independent requests, not from batching — the
  gateway is happy with 8 in flight and the failure mode of a batch is all-or-nothing.

Usage::

    from llm import LLM
    llm = LLM(url=..., api_key=..., model="qwen3.8-27b")
    out = llm.chat_json(system="...", user="...", schema={...}, max_tokens=2000)
    results = pool(records, 8, lambda r: llm.chat_json(...))
"""

from __future__ import annotations

import json
import os
import random
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Iterable, Sequence, TypeVar

import httpx

T = TypeVar("T")
R = TypeVar("R")

# The gateway's own ceiling is 200 s; stay under it so *we* time out first and can retry.
DEFAULT_TIMEOUT = 180.0
DEFAULT_RETRIES = 4
RETRY_STATUS = {408, 409, 429, 500, 502, 503, 504}


class LLMError(RuntimeError):
    """A request that retries could not rescue."""


def load_local_env(*names: str, root: Path | None = None) -> dict[str, str]:
    """Read `.env.local` from the repo root the way `scripts/lib/env.ts` does — real env wins.

    Python scripts are in the same boat as the `tsx` ones: only `next dev` loads `.env.local`.
    """
    root = root or Path(__file__).resolve().parents[2]
    found: dict[str, str] = {}
    path = root / ".env.local"
    if path.exists():
        for line in path.read_text().splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if not names or key in names:
                found[key] = value
    for key in list(found):
        if os.environ.get(key):
            found[key] = os.environ[key]
    for name in names:
        if name not in found and os.environ.get(name):
            found[name] = os.environ[name]
    return found


@dataclass
class Usage:
    prompt_tokens: int = 0
    completion_tokens: int = 0
    requests: int = 0
    retries: int = 0
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def add(self, prompt: int, completion: int, retries: int = 0) -> None:
        with self._lock:
            self.prompt_tokens += prompt
            self.completion_tokens += completion
            self.requests += 1
            self.retries += retries

    def summary(self) -> str:
        total = self.prompt_tokens + self.completion_tokens
        return (
            f"{self.requests} requests, {self.retries} retries, "
            f"{self.prompt_tokens:,} prompt + {self.completion_tokens:,} completion "
            f"= {total:,} tokens"
        )


class LLM:
    def __init__(
        self,
        url: str,
        api_key: str,
        model: str,
        *,
        timeout: float = DEFAULT_TIMEOUT,
        retries: int = DEFAULT_RETRIES,
        verify: bool | str = True,
    ) -> None:
        self.url = url.rstrip("/")
        self.model = model
        self.retries = retries
        self.usage = Usage()
        # One client, shared across the pool's threads: httpx.Client is thread-safe and this is
        # what keeps the TLS handshake off the per-request path.
        self._client = httpx.Client(
            timeout=httpx.Timeout(timeout, connect=20.0),
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            verify=verify,
            limits=httpx.Limits(max_connections=32, max_keepalive_connections=32),
        )

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> "LLM":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    # ---- transport ------------------------------------------------------

    def post_json(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        """POST with backoff. Retries 5xx/429/timeouts; a 4xx raises straight away."""
        last: Exception | None = None
        for attempt in range(self.retries + 1):
            try:
                resp = self._client.post(f"{self.url}{path}", json=body)
                if resp.status_code in RETRY_STATUS and attempt < self.retries:
                    last = LLMError(f"HTTP {resp.status_code}: {resp.text[:200]}")
                elif resp.status_code >= 400:
                    raise LLMError(f"HTTP {resp.status_code}: {resp.text[:400]}")
                else:
                    self._last_retries = attempt
                    return resp.json()
            except (httpx.TimeoutException, httpx.TransportError) as err:
                last = err
                if attempt >= self.retries:
                    break
            # 300 ms, 600, 1.2 s, 2.4 s — plus up to 250 ms of jitter so a pool of 8 doesn't
            # synchronise its retries into a second thundering herd.
            time.sleep(0.3 * (2**attempt) + random.random() * 0.25)
        raise LLMError(f"{path} failed after {self.retries + 1} attempts: {last}")

    def chat(
        self,
        messages: Sequence[dict[str, str]],
        *,
        max_tokens: int = 2000,
        temperature: float = 0.7,
        thinking: bool = False,
        response_format: dict[str, Any] | None = None,
        **extra: Any,
    ) -> tuple[str, dict[str, Any]]:
        """One completion. Returns (content, raw). Thinking is off by default."""
        body: dict[str, Any] = {
            "model": self.model,
            "messages": list(messages),
            "max_tokens": max_tokens,
            "temperature": temperature,
            "chat_template_kwargs": {"enable_thinking": thinking},
            **extra,
        }
        if response_format:
            body["response_format"] = response_format
        raw = self.post_json("/chat/completions", body)
        usage = raw.get("usage") or {}
        self.usage.add(
            int(usage.get("prompt_tokens") or 0),
            int(usage.get("completion_tokens") or 0),
            getattr(self, "_last_retries", 0),
        )
        choice = (raw.get("choices") or [{}])[0]
        content = (choice.get("message") or {}).get("content") or ""
        return content, raw

    # ---- JSON -----------------------------------------------------------

    def chat_json(
        self,
        system: str,
        user: str,
        schema: dict[str, Any],
        *,
        schema_name: str = "result",
        max_tokens: int = 2000,
        temperature: float = 0.7,
        strict: bool = True,
        retry_wider: bool = True,
    ) -> dict[str, Any]:
        """A JSON reply, validated by shape at the server (`json_schema`) and parsed here.

        `enrich.ts`'s lesson, carried over: a thinking model that runs out of budget returns a
        truncated object, so an unparseable reply is re-asked **once at twice the budget** before
        it is called a failure.
        """
        messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        fmt = {
            "type": "json_schema",
            "json_schema": {"name": schema_name, "strict": strict, "schema": schema},
        }
        budgets = [max_tokens, max_tokens * 2] if retry_wider else [max_tokens]
        last: Exception | None = None
        for budget in budgets:
            content, _ = self.chat(
                messages, max_tokens=budget, temperature=temperature, response_format=fmt
            )
            try:
                return parse_json(content)
            except ValueError as err:
                last = err
        raise LLMError(f"unparseable JSON reply: {last}")


_FENCE = re.compile(r"```(?:json)?\s*(.+?)\s*```", re.S)


def parse_json(text: str) -> dict[str, Any]:
    """Parse a model's JSON, tolerating a fence or prose either side of the object."""
    text = (text or "").strip()
    if not text:
        raise ValueError("empty reply")
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass
    fenced = _FENCE.search(text)
    if fenced:
        try:
            return json.loads(fenced.group(1))
        except json.JSONDecodeError:
            pass
    start, end = text.find("{"), text.rfind("}")
    if start >= 0 and end > start:
        try:
            return json.loads(text[start : end + 1])
        except json.JSONDecodeError as err:
            raise ValueError(f"no JSON object in reply: {err}") from err
    raise ValueError("no JSON object in reply")


def pool(
    items: Iterable[T],
    n: int,
    fn: Callable[[T], R],
    *,
    on_error: Callable[[T, Exception], R | None] | None = None,
) -> list[R]:
    """Run `fn` over `items` with `n` workers, preserving input order.

    An item that raises goes to `on_error` (default: dropped with a warning) so one bad record
    can't lose a 40-minute batch.
    """
    items = list(items)
    out: list[R | None] = [None] * len(items)

    def run(pair: tuple[int, T]) -> None:
        i, item = pair
        try:
            out[i] = fn(item)
        except Exception as err:  # noqa: BLE001 — one record must not kill the batch
            if on_error is not None:
                out[i] = on_error(item, err)
            else:
                print(f"  ! item {i} failed: {type(err).__name__}: {err}")

    with ThreadPoolExecutor(max_workers=max(1, n)) as ex:
        list(ex.map(run, enumerate(items)))
    return [r for r in out if r is not None]
