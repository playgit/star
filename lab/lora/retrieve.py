"""Retrieval for the lab — borrows the app's hybrid search, with an offline fallback.

Two backends, one signature:

* ``--rag api`` (default) calls ``GET /api/retrieve?q=&k=`` on the dev server. That is the *real*
  thing: the same chunks, the same BM25 ⊕ vector RRF fusion, the same `qwen3-embedding-4b` query
  vector the copilot uses. Start it with ``STAR_RETRIEVE_API=1 npm run dev``; without that env the
  route 404s.
* ``--rag fts`` reimplements keyword-only retrieval over ``sessions_fts`` with stdlib ``sqlite3``.
  No server, no network, no sqlite-vec — so it works on a plane, and it is *not* the same ranking.
  Use it to keep a dataset build moving, not to draw conclusions about retrieval.

Both return the same ``Hit`` list, so ``make_dataset.py`` doesn't care which one it got.

    uv run retrieve.py "diarization" -k 5
    uv run retrieve.py "diarization" -k 5 --rag fts --db ../../data/star.db
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

import httpx

DEFAULT_API = "http://localhost:3000/api/retrieve"
DEFAULT_DB = Path(__file__).resolve().parents[2] / "data" / "star.db"
# OrbStack squats :3000 on this machine exactly as it squats :1234 (CLAUDE.md), so `npm run dev`
# quietly lands on :3001 and the default URL gets OrbStack's 404. When the caller didn't name a
# port, try each of these and keep the first that answers like Star.
PROBE_PORTS = (3000, 3001, 3002, 3003)


@dataclass(frozen=True)
class Hit:
    kind: str
    id: int
    title: str
    project_slug: str | None
    section: str
    text: str
    date: str | None = None
    chunk_id: int | None = None
    score: float | None = None

    def context_line(self, cap: int = 900) -> str:
        """How a hit reads inside a RAFT `Context:` block — no id, so the model can't cheat."""
        head = self.title if not self.date else f"{self.title} ({self.date})"
        body = " ".join((self.text or "").split())[:cap]
        return f"{head}\n{body}"


class RetrievalError(RuntimeError):
    pass


class Retriever:
    """Thread-safe, memoised. `make_dataset.py` asks the same question from several workers."""

    def __init__(
        self,
        mode: str = "api",
        *,
        api: str = DEFAULT_API,
        db: Path | str = DEFAULT_DB,
        timeout: float = 30.0,
    ) -> None:
        if mode not in {"api", "fts"}:
            raise ValueError(f"unknown rag mode {mode!r} (api | fts)")
        self.mode = mode
        self.api = api
        self._api_fixed = api != DEFAULT_API
        self._api_resolved = self._api_fixed
        self.db_path = str(db)
        self._cache: dict[tuple[str, int], list[Hit]] = {}
        self._lock = threading.Lock()
        self._local = threading.local()
        self._client = httpx.Client(timeout=timeout) if mode == "api" else None

    # ---- backends -------------------------------------------------------

    def _conn(self) -> sqlite3.Connection:
        conn = getattr(self._local, "conn", None)
        if conn is None:
            conn = sqlite3.connect(f"file:{self.db_path}?mode=ro", uri=True, check_same_thread=False)
            conn.row_factory = sqlite3.Row
            self._local.conn = conn
        return conn

    def _resolve_api(self) -> None:
        """Find the dev server once. Only runs when the caller accepted the default URL."""
        if self._api_resolved:
            return
        assert self._client is not None
        env = os.environ.get("STAR_APP_URL")
        candidates = (
            [f"{env.rstrip('/')}/api/retrieve"] if env else [f"http://localhost:{p}/api/retrieve" for p in PROBE_PORTS]
        )
        for url in candidates:
            try:
                resp = self._client.get(url, params={"q": "star", "k": 1})
            except httpx.HTTPError:
                continue
            if resp.status_code == 200 and isinstance(resp.json().get("hits"), list):
                self.api = url
                self._api_resolved = True
                return
        self._api_resolved = True  # nothing answered; let the real call report why

    def _via_api(self, q: str, k: int) -> list[Hit]:
        assert self._client is not None
        self._resolve_api()
        try:
            resp = self._client.get(self.api, params={"q": q, "k": k})
        except httpx.HTTPError as err:
            raise RetrievalError(
                f"{self.api} unreachable ({err}). Start it with "
                "`STAR_RETRIEVE_API=1 npm run dev`, or pass --rag fts."
            ) from err
        if resp.status_code == 404:
            raise RetrievalError(
                f"{self.api} returned 404 — the route is gated. Run the dev server with "
                "STAR_RETRIEVE_API=1, or pass --rag fts."
            )
        if resp.status_code >= 400:
            raise RetrievalError(f"{self.api} returned HTTP {resp.status_code}: {resp.text[:200]}")
        payload: dict[str, Any] = resp.json()
        return [
            Hit(
                kind=h.get("kind", "session"),
                id=int(h.get("id", 0)),
                title=h.get("title") or "",
                project_slug=h.get("project_slug"),
                section=h.get("section") or "",
                text=h.get("text") or "",
                date=h.get("date"),
                chunk_id=h.get("chunk_id"),
                score=h.get("score"),
            )
            for h in payload.get("hits", [])
        ]

    def _via_fts(self, q: str, k: int) -> list[Hit]:
        """Keyword-only BM25 over `sessions_fts`, terms ORed — `ftsQuery`'s fallback in Python.

        `sessions_fts` is contentless, so the text comes from the `sessions` row, not `snippet()`
        (which returns NULL on a contentless table — see CLAUDE.md).
        """
        terms = fts_terms(q)
        if not terms:
            return []
        match = " OR ".join(terms)
        rows = self._conn().execute(
            """
            SELECT s.id, s.title, s.date, s.headline, s.summary, p.slug AS project_slug
              FROM sessions_fts f
              JOIN sessions s ON s.id = f.rowid
              LEFT JOIN projects p ON p.id = s.project_id
             WHERE sessions_fts MATCH ?
             ORDER BY bm25(sessions_fts) LIMIT ?
            """,
            (match, k),
        ).fetchall()
        return [
            Hit(
                kind="session",
                id=int(r["id"]),
                title=r["title"] or "",
                project_slug=r["project_slug"],
                section="summary",
                text=(r["headline"] or "") + "\n" + (r["summary"] or ""),
                date=r["date"],
            )
            for r in rows
        ]

    # ---- api ------------------------------------------------------------

    def retrieve(self, q: str, k: int = 5) -> list[Hit]:
        q = (q or "").strip()
        if not q:
            return []
        key = (q, k)
        with self._lock:
            cached = self._cache.get(key)
        if cached is not None:
            return cached
        hits = self._via_api(q, k) if self.mode == "api" else self._via_fts(q, k)
        with self._lock:
            self._cache[key] = hits
        return hits

    def health(self) -> str:
        """One probe, so a 40-minute build fails in the first second instead of the last."""
        if self.mode == "fts":
            n = self._conn().execute("SELECT COUNT(*) FROM sessions").fetchone()[0]
            return f"fts backend ready ({n} sessions in {Path(self.db_path).name})"
        hits = self.retrieve("embeddings", 3)
        if not hits:
            raise RetrievalError(f"{self.api} answered but returned no hits — is the index empty?")
        return f"api backend ready ({self.api}, {len(hits)} hits for a probe query)"


_WORD = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.+#-]*")
_STOP = {
    "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "is", "was", "were",
    "did", "do", "does", "how", "what", "why", "when", "which", "that", "this", "it", "we", "i",
    "my", "our", "be", "by", "at", "as", "from", "are", "not", "but", "so", "if", "than", "then",
}


def fts_terms(q: str) -> list[str]:
    """FTS5-safe terms, stop-words dropped, quoted so `.`/`-`/`#` can't parse as syntax."""
    seen: list[str] = []
    for m in _WORD.finditer(q.lower()):
        w = m.group(0).strip(".-")
        if len(w) < 2 or w in _STOP or w in seen:
            continue
        seen.append(w)
    return [f'"{w}"' for w in seen[:16]]


def retrieve(q: str, k: int = 5, **kw: Any) -> list[Hit]:
    """Module-level convenience — builds a throwaway Retriever. Prefer the class in a loop."""
    return Retriever(**kw).retrieve(q, k)


def _main(argv: Iterable[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Query the app's hybrid retrieval (or the FTS fallback).")
    ap.add_argument("query")
    ap.add_argument("-k", type=int, default=5)
    ap.add_argument("--rag", choices=["api", "fts"], default="api")
    ap.add_argument("--api", default=DEFAULT_API)
    ap.add_argument("--db", default=str(DEFAULT_DB))
    ap.add_argument("--json", action="store_true", help="Print hits as JSON.")
    args = ap.parse_args(list(argv) if argv is not None else None)

    r = Retriever(args.rag, api=args.api, db=args.db)
    hits = r.retrieve(args.query, args.k)
    if args.json:
        print(json.dumps([h.__dict__ for h in hits], indent=2))
        return 0
    if not hits:
        print("no hits")
        return 0
    for i, h in enumerate(hits, 1):
        score = f"{h.score:.4f}" if h.score is not None else "—"
        print(f"{i:>2}. [{h.kind}:{h.id}] {h.title}  ({h.date or '—'}, {h.project_slug or '—'})")
        print(f"    section={h.section} score={score}")
        print(f"    {' '.join((h.text or '').split())[:160]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
