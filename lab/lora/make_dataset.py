"""Turn `data/star.db` into a leakage-safe SFT dataset for the LoRA lab.

The whole point of this script is the *holdout*. `eval/questions.jsonl` is the yardstick every
retrieval number in this repo is quoted against, so if a session that answers one of those
questions also appears in training, a tuned model "knowing" the answer proves nothing. Every
session id in any question's `expect.sessions` is therefore excluded from **all** splits, from
projects' "top headlines", from RAFT distractor contexts and from the tool-call examples — and
the build asserts it before it writes.

Two phases, so the expensive one runs once:

1. **Generate** — one `qwen3.8-27b` call per record (session / project / knowledge doc) asking for
   N question–answer pairs and M paraphrase statements grounded *only* in that record. Answers are
   cached to `data/gen-cache.jsonl`, keyed by record and prompt version, so a re-run costs nothing
   and a crashed 40-minute batch resumes where it stopped.
2. **Assemble** — turn those into four example forms and write
   `data/{plain,raft,mix}/{train,valid,test}.jsonl`. This phase is offline apart from the RAFT
   distractor lookups, so `--assemble-only` lets you re-cut the dataset (different `--raft-p`,
   different split seed) in seconds.

Example forms, all in mlx-lm's chat format with the assistant turn prefixed `<think>\\n\\n</think>`
(Qwen3's non-thinking SFT convention — the tag must be *present and empty*, or the tuned model
learns to open a `<think>` block it never closes):

* **qa** — `[system: SHORT_PERSONA, user: question, assistant: answer]`
* **paraphrase** — a rotating template asks for a fact; the assistant restates one, standalone.
  This is the Ovadia et al. (2312.05934) lesson: one phrasing of a fact does not stick.
* **raft** — the question with a `Context:` block that contains the oracle chunk with probability
  `--raft-p`, and only distractors otherwise (arXiv 2403.10131).
* **tool** — a lookup-shaped prompt whose answer is a real `<tool_call>` against the copilot's
  actual `TOOL_SCHEMAS`, so tuning doesn't cost us tool fidelity.

    uv run make_dataset.py --limit 20            # a sample to read by eye
    uv run make_dataset.py                       # the full build (~1,200 calls, ~23/min at
                                                 #   concurrency 8, so 45-60 min; resumable)
    uv run make_dataset.py --assemble-only --raft-p 0.5   # re-cut from cache, no network
"""

from __future__ import annotations

import argparse
import json
import random
import re
import sqlite3
import sys
import threading
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Sequence

from llm import LLM, load_local_env, pool
from retrieve import Hit, RetrievalError, Retriever

REPO = Path(__file__).resolve().parents[2]
DEFAULT_DB = REPO / "data" / "star.db"
DEFAULT_HOLDOUT = REPO / "eval" / "questions.jsonl"
DEFAULT_LLM_URL = "https://wanda-gpu-2.lat.internal.ru.com/v1"
DEFAULT_MODEL = "qwen3.8-27b"

# Bump when the generation prompt or the schema changes — it is the cache key, exactly as
# PROMPT_VERSION is for `scripts/extract-graph.ts`. Anything cached under an older version is
# regenerated rather than silently mixed in.
PROMPT_VERSION = "gen-v1"

# The tag must be present and empty. Qwen3 emits it in non-thinking mode, so training without it
# teaches the model a different output distribution than the one it will be sampled in.
THINK = "<think>\n\n</think>\n\n"

# Three lines cut from `src/lib/copilot/prompt.ts` (identity, tone, link rules). The full prompt is
# ~2 kB of catalog and tool guidance; none of that belongs in every training line.
SHORT_PERSONA = (
    'You are the Star copilot, an assistant embedded in "Star", a read-only dashboard of software '
    "work delivered across many projects.\n"
    "Be concise, concrete, and factual; write in a confident, plain, professional tone.\n"
    "Link projects as [Name](/projects/slug), sessions as [title](/sessions/id) and days as "
    "[YYYY-MM-DD](/day/YYYY-MM-DD); never invent projects, sessions, dates, or numbers."
)

SUMMARY_CAP, DECISIONS_CAP, KNOWLEDGE_CAP, OVERVIEW_CAP = 2500, 1500, 4000, 1200

GEN_SYSTEM = """You write supervised fine-tuning examples for the "Star copilot", an assistant that answers questions about a software portfolio.

You are given ONE record from the portfolio database. Write training examples grounded in that record and nothing else.

Rules, all of them hard:
- Use ONLY facts present in the record. Never infer, never generalise, never add context you happen to know. If the record does not say it, it does not exist.
- Answers are 1-4 sentences, plain and confident. No hedging, no "based on the record", no bullet lists, no headings.
- Write as the assistant talking to the person whose work this is.
- Name a project as a markdown link [Name](/projects/slug) using the slug given. Name a session as [title](/sessions/id) using the id given. Write every date as YYYY-MM-DD.
- Never mention a person's name, an email address, a username, a token, a password or any credential. If the record contains one, leave it out entirely.
- Vary the question forms across the set: what, why, when, which, how, and a yes/no "did we ..." question. Do not start every question the same way.
- A question must be answerable on its own, so name the project (and the date when it matters) inside the question rather than saying "this session".
- Questions are PLAIN ENGLISH, the way a person types them: no markdown links, no square brackets, no slugs, no session ids. Markdown links belong in answers only.

Paraphrases are different: each one is a STANDALONE STATEMENT (not a question, not an answer to anything) that restates a DIFFERENT key fact from the record, names the project, and gives the date when the record has one. Think of them as the same fact written the way someone else might write it.

Reply with JSON only."""

GEN_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "qa": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"q": {"type": "string"}, "a": {"type": "string"}},
                "required": ["q", "a"],
                "additionalProperties": False,
            },
        },
        "paraphrases": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["qa", "paraphrases"],
    "additionalProperties": False,
}

# Six per kind, rotated by index so the same record never gets the same wrapper twice.
PARA_TEMPLATES: dict[str, list[str]] = {
    "session": [
        "State one fact about the {project} session on {date} ({title}).",
        "Tell me something that happened in {project} on {date}.",
        "Give me a single factual statement about the {title} session in {project}.",
        "What is one thing the {date} session in {project} established?",
        "Recall one detail from {project}'s work on {date}.",
        "In one statement: what did the {project} session titled {title} do?",
    ],
    "project": [
        "State one fact about the {project} project.",
        "Tell me something about {project}.",
        "Give me a single factual statement about the project {project}.",
        "What is one thing worth knowing about {project}?",
        "Recall one detail about the {project} repository.",
        "In one statement: what is {project}?",
    ],
    "knowledge": [
        'State one fact from the "{title}" write-up.',
        'Tell me something the "{title}" document says.',
        'Give me a single factual statement from "{title}".',
        'What is one point made in "{title}"?',
        'Recall one detail from the "{title}" write-up.',
        'In one statement: what does "{title}" say?',
    ],
}


# ---------------------------------------------------------------------------
# Records
# ---------------------------------------------------------------------------


@dataclass
class Record:
    kind: str  # session | project | knowledge
    ref_id: int
    title: str
    project_slug: str | None
    project_name: str | None
    date: str | None
    body: str  # what the generator sees
    split: str = "train"

    @property
    def key(self) -> str:
        return f"{self.kind}:{self.ref_id}"


def clamp(text: str | None, cap: int) -> str:
    text = (text or "").strip()
    return text if len(text) <= cap else text[:cap].rsplit(" ", 1)[0] + " …"


def load_records(conn: sqlite3.Connection, holdout: set[int]) -> list[Record]:
    """Every session, project and knowledge doc, rendered as the block the generator reads."""
    records: list[Record] = []

    for r in conn.execute(
        """SELECT s.id, s.date, s.title, s.headline, s.summary, s.decisions, s.tech,
                  p.slug AS project_slug, p.name AS project_name
             FROM sessions s LEFT JOIN projects p ON p.id = s.project_id
            ORDER BY s.id"""
    ):
        if r["id"] in holdout:
            continue
        parts = [
            f"RECORD TYPE: work session",
            f"project: {r['project_name']} (slug: {r['project_slug']})",
            f"session id: {r['id']}",
            f"date: {r['date']}",
            f"title: {r['title']}",
        ]
        if r["headline"]:
            parts.append(f"headline: {r['headline']}")
        if r["tech"]:
            parts.append(f"technologies: {', '.join(json.loads(r['tech'] or '[]'))}")
        if r["summary"]:
            parts.append(f"summary:\n{clamp(r['summary'], SUMMARY_CAP)}")
        if r["decisions"]:
            parts.append(f"decisions:\n{clamp(r['decisions'], DECISIONS_CAP)}")
        records.append(
            Record("session", r["id"], r["title"] or "", r["project_slug"], r["project_name"], r["date"], "\n".join(parts))
        )

    # Forks are third-party code the dashboard excludes from most views; a copilot that has been
    # trained to describe them as this portfolio's work is worse, not better.
    for r in conn.execute(
        """SELECT id, slug, name, tagline, overview, tech, category, first_session, last_session,
                  session_count
             FROM projects WHERE is_fork = 0 ORDER BY id"""
    ):
        # Held-out sessions are excluded from the headline list too: a project record that quotes
        # a held-out session's headline would put that session's text into training by the back door.
        heads = conn.execute(
            """SELECT id, date, title, headline FROM sessions
                WHERE project_id = ? AND headline IS NOT NULL
                ORDER BY date DESC LIMIT 12""",
            (r["id"],),
        ).fetchall()
        kept = [h for h in heads if h["id"] not in holdout][:5]
        parts = [
            "RECORD TYPE: project",
            f"name: {r['name']}",
            f"slug: {r['slug']}",
            f"category: {r['category'] or 'uncategorised'}",
            f"tagline: {r['tagline'] or '—'}",
            f"sessions: {r['session_count']} between {r['first_session']} and {r['last_session']}",
            f"technologies: {', '.join(json.loads(r['tech'] or '[]'))}",
        ]
        if r["overview"]:
            parts.append(f"overview:\n{clamp(r['overview'], OVERVIEW_CAP)}")
        if kept:
            lines = "\n".join(f"- {h['date']} [{h['title']}](/sessions/{h['id']}): {h['headline']}" for h in kept)
            parts.append(f"recent session headlines:\n{lines}")
        records.append(
            Record("project", r["id"], r["name"] or r["slug"], r["slug"], r["name"], r["last_session"], "\n".join(parts))
        )

    for r in conn.execute("SELECT id, slug, kind, title, project_slug, content FROM knowledge ORDER BY id"):
        parts = [
            "RECORD TYPE: knowledge document",
            f"title: {r['title']}",
            f"document kind: {r['kind']}",
        ]
        if r["project_slug"]:
            parts.append(f"about project slug: {r['project_slug']}")
        parts.append(f"content:\n{clamp(r['content'], KNOWLEDGE_CAP)}")
        records.append(
            Record("knowledge", r["id"], r["title"] or r["slug"], r["project_slug"], None, None, "\n".join(parts))
        )

    return records


def load_holdout(path: Path) -> tuple[set[int], list[str]]:
    """Every `expect.sessions` id in the eval set. Comment lines (`#`) are skipped, as in eval-set.ts."""
    ids: set[int] = set()
    qs: list[str] = []
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        row = json.loads(line)
        qs.append(row.get("q", ""))
        for sid in (row.get("expect") or {}).get("sessions") or []:
            ids.add(int(sid))
    return ids, qs


# ---------------------------------------------------------------------------
# Splits
# ---------------------------------------------------------------------------


def assign_splits(
    records: list[Record],
    conn: sqlite3.Connection,
    holdout: set[int],
    valid_frac: float,
    n_test_records: int,
    rng: random.Random,
) -> dict[str, int]:
    """Whole-record splits: every example a record produces lands in one split, never two.

    `test` is deliberately **held-out-adjacent** — sessions from the same projects the eval's
    held-out sessions belong to, but not held out themselves. That makes `mlx_lm.lora --test`
    measure the neighbourhood the eval asks about without any of its answers being in train.
    """
    holdout_projects: set[str] = set()
    if holdout:
        marks = ",".join("?" * len(holdout))
        for r in conn.execute(
            f"SELECT DISTINCT p.slug FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id IN ({marks})",
            tuple(holdout),
        ):
            if r["slug"]:
                holdout_projects.add(r["slug"])

    sessions = [r for r in records if r.kind == "session"]
    adjacent = [r for r in sessions if r.project_slug in holdout_projects]
    rng.shuffle(adjacent)
    test = {r.key for r in adjacent[:n_test_records]}

    rest = [r for r in sessions if r.key not in test]
    rng.shuffle(rest)
    n_valid = max(1, int(round(len(rest) * valid_frac))) if valid_frac > 0 else 0
    valid = {r.key for r in rest[:n_valid]}

    for r in records:
        r.split = "test" if r.key in test else "valid" if r.key in valid else "train"
    return Counter(r.split for r in records)


# ---------------------------------------------------------------------------
# Generation (phase 1)
# ---------------------------------------------------------------------------


class GenCache:
    """Append-only JSONL beside the outputs. Resumable, and `--assemble-only` reads it alone."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.rows: dict[str, dict[str, Any]] = {}
        self._lock = threading.Lock()
        if path.exists():
            for line in path.read_text().splitlines():
                if not line.strip():
                    continue
                try:
                    row = json.loads(line)
                except json.JSONDecodeError:
                    continue
                self.rows[row["key"]] = row

    def get(self, key: str, version: str, n_qa: int, n_para: int) -> dict[str, Any] | None:
        row = self.rows.get(key)
        if not row or row.get("v") != version:
            return None
        if len(row.get("qa") or []) < n_qa or len(row.get("paraphrases") or []) < n_para:
            return None
        return row

    def put(self, row: dict[str, Any]) -> None:
        with self._lock:
            self.rows[row["key"]] = row
            with self.path.open("a") as fh:
                fh.write(json.dumps(row, ensure_ascii=False) + "\n")


def generate(
    records: Sequence[Record],
    llm: LLM,
    cache: GenCache,
    n_qa: int,
    n_para: int,
    concurrency: int,
) -> None:
    todo = [r for r in records if cache.get(r.key, PROMPT_VERSION, n_qa, n_para) is None]
    print(f"[gen] {len(records)} records, {len(records) - len(todo)} cached, {len(todo)} to generate")
    if not todo:
        return
    done = [0]
    started = time.time()
    lock = threading.Lock()

    def one(rec: Record) -> None:
        user = (
            f"{rec.body}\n\n---\n"
            f"Write exactly {n_qa} question-answer pairs and exactly {n_para} paraphrase statements "
            f"about this record, following every rule."
        )
        out = llm.chat_json(GEN_SYSTEM, user, GEN_SCHEMA, schema_name="sft_examples", max_tokens=2000)
        qa = [
            {"q": str(p.get("q", "")).strip(), "a": str(p.get("a", "")).strip()}
            for p in (out.get("qa") or [])
            if str(p.get("q", "")).strip() and str(p.get("a", "")).strip()
        ]
        paras = [str(p).strip() for p in (out.get("paraphrases") or []) if str(p).strip()]
        cache.put(
            {
                "key": rec.key,
                "v": PROMPT_VERSION,
                "kind": rec.kind,
                "ref_id": rec.ref_id,
                "qa": qa,
                "paraphrases": paras,
            }
        )
        with lock:
            done[0] += 1
            if done[0] % 50 == 0 or done[0] == len(todo):
                rate = done[0] / max(1e-6, time.time() - started)
                eta = (len(todo) - done[0]) / max(1e-6, rate)
                print(
                    f"  [gen] {done[0]}/{len(todo)}  {rate*60:.0f}/min  eta {eta/60:.1f} min  "
                    f"({llm.usage.summary()})",
                    flush=True,
                )

    failures: list[str] = []

    def failed(rec: Record, err: Exception) -> None:
        failures.append(f"{rec.key}: {type(err).__name__}: {err}")
        return None

    pool(todo, concurrency, one, on_error=failed)
    if failures:
        print(f"[gen] {len(failures)} records failed (they are simply absent from the dataset):")
        for f in failures[:10]:
            print("   ", f)


# ---------------------------------------------------------------------------
# Assembly (phase 2)
# ---------------------------------------------------------------------------


@dataclass
class Example:
    messages: list[dict[str, str]]
    meta: dict[str, Any]
    variants: tuple[str, ...]  # which of plain / raft / mix this line belongs to

    def line(self) -> str:
        return json.dumps({"messages": self.messages, "meta": self.meta}, ensure_ascii=False)


def assistant(content: str) -> dict[str, str]:
    return {"role": "assistant", "content": THINK + content.strip()}


_NORM = re.compile(r"[^a-z0-9 ]+")

# The same three screens `hasPersonalData` applies in `src/lib/kg/norm.ts`, for the same reason:
# a prompt rule is a request, and training data is forever. Anything matching is dropped, counted
# and never written — so `data/**` has no email in it even if the generator ignores the rule.
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_USER_AT_HOST_RE = re.compile(
    r"[a-z0-9._%+-]@(?!\d)(?!(?:latest|stable|next|beta|alpha|canary|rc)\b)[a-z0-9-]", re.I
)
_SECRET_RE = re.compile(
    r"\b(?:sk-[A-Za-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]{15,}|gh[pousr]_[A-Za-z0-9]{20,}"
    r"|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|hf_(?=[a-z0-9]*[A-Z])[A-Za-z0-9]{6,})"
)


def _people_words(config: Path) -> frozenset[str]:
    """The local-parts of `config/portfolio.json`'s `gitAuthors` — the names never to write down."""
    try:
        authors = json.loads(config.read_text()).get("gitAuthors") or []
    except (OSError, json.JSONDecodeError):
        return frozenset()
    words: set[str] = set()
    for a in authors:
        for w in re.split(r"[^a-z0-9]+", str(a).split("@")[0].lower()):
            if len(w) >= 3:
                words.add(w)
    return frozenset(words)


PEOPLE_WORDS = _people_words(REPO / "config" / "portfolio.json")


_PEOPLE_TOKEN_RE = (
    re.compile(r"(?<![A-Za-z0-9])(" + "|".join(sorted(PEOPLE_WORDS, key=len, reverse=True)) + r")(?![A-Za-z0-9])", re.I)
    if PEOPLE_WORDS
    else None
)


def has_personal_data(text: str) -> bool:
    """The strict screen, applied to *generated* text: an example that trips it is dropped.

    What the model is taught to say matters more than what it is shown, so a question or answer
    naming a person or carrying a credential is thrown away rather than patched.
    """
    if _EMAIL_RE.search(text) or _USER_AT_HOST_RE.search(text) or _SECRET_RE.search(text):
        return True
    return bool(PEOPLE_WORDS & set(norm_q(text).split()))


def redact(text: str) -> tuple[str, int]:
    """The softer screen, applied to every line before it is written. Returns (text, n_edits).

    RAFT contexts are raw `chunks` rows, and 8% of them mention `/Users/kstar/…` in a path. Dropping
    those examples would cost a twelfth of the dataset to remove something that is in this repo's
    CLAUDE.md anyway; redacting the token costs nothing and still leaves no author name, no email
    and no credential-shaped token in `data/**`.
    """
    edits = 0
    out: list[str] = []
    # Split on whitespace but keep it, so replacing a token can't swallow a newline.
    for token in re.split(r"(\s+)", text):
        if not token or token.isspace():
            out.append(token)
            continue
        if _EMAIL_RE.search(token) or _USER_AT_HOST_RE.search(token):
            edits += 1
            out.append("[redacted-address]")
            continue
        if _SECRET_RE.search(token):
            edits += 1
            out.append("[redacted-credential]")
            continue
        out.append(token)
    text = "".join(out)
    if _PEOPLE_TOKEN_RE is not None:
        text, n = _PEOPLE_TOKEN_RE.subn("[user]", text)
        edits += n
    return text, edits


_MD_LINK = re.compile(r"\[([^\]]+)\]\((/[^)]*)\)")


def plain_question(q: str) -> str:
    """`[Name](/projects/slug)` → `Name`. The generator still slips a link into ~8% of questions;
    real users don't type them, and an unnatural input distribution is the thing tuning is most
    likely to learn."""
    return _MD_LINK.sub(r"\1", q).strip()


def norm_q(q: str) -> str:
    """Lowercase, punctuation-free, single-spaced — the key questions are deduped by."""
    return " ".join(_NORM.sub(" ", (q or "").lower()).split())


def token_estimate(text: str) -> int:
    """The repo's estimator (`tokenEstimate` in `src/lib/chunking.ts`): ~4 characters a token."""
    return -(-len(text) // 4)


@dataclass
class ChunkPool:
    """The `chunks` table, indexed for oracle lookup. Sorted so selection is deterministic."""

    by_ref: dict[tuple[str, int], list[sqlite3.Row]] = field(default_factory=lambda: defaultdict(list))

    @classmethod
    def load(cls, conn: sqlite3.Connection) -> "ChunkPool":
        pool_ = cls()
        for r in conn.execute("SELECT id, kind, ref_id, section, seq, is_card, text FROM chunks ORDER BY id"):
            pool_.by_ref[(r["kind"], r["ref_id"])].append(r)
        return pool_

    def oracle(self, rec: Record, answer: str) -> sqlite3.Row | None:
        """The record's own chunk most likely to contain the answer: best unigram overlap."""
        rows = self.by_ref.get((rec.kind, rec.ref_id)) or []
        if not rows:
            return None
        want = set(norm_q(answer).split()) - {"the", "a", "and", "of", "to", "in", "on", "for", "was", "is"}
        if not want:
            return rows[0]
        best, best_score = rows[0], -1.0
        for r in rows:
            have = set(norm_q(r["text"] or "").split())
            score = len(want & have) / max(1, len(want))
            # Ties go to the longer chunk: more context is strictly better for RAFT.
            if score > best_score or (score == best_score and len(r["text"] or "") > len(best["text"] or "")):
                best, best_score = r, score
        return best


def chunk_context(row: sqlite3.Row, cap: int = 900) -> str:
    return " ".join((row["text"] or "").split())[:cap]


_LINK_TARGET = re.compile(r"\]\((/(?:projects|sessions)/[^)#?]+)")


def dead_links(text: str, slugs: frozenset[str], session_ids: frozenset[str]) -> list[str]:
    """Links in generated text whose target isn't in the database.

    Session 14 measures the tuned model's *hallucinated-link rate*, so a training set that itself
    contains a `/projects/je-h-insights` is teaching the exact failure we are about to measure.
    Rare (0.2% of emitted links in the first full build) and free to remove, so remove it.
    """
    out = []
    for target in _LINK_TARGET.findall(text):
        key = target.split("/")[2]
        table = slugs if target.startswith("/projects/") else session_ids
        if key not in table:
            out.append(target)
    return out


class LinkCheck:
    """The set of link targets that actually exist, read once from the DB."""

    def __init__(self, conn: sqlite3.Connection) -> None:
        self.slugs = frozenset(r[0] for r in conn.execute("SELECT slug FROM projects"))
        self.session_ids = frozenset(str(r[0]) for r in conn.execute("SELECT id FROM sessions"))
        self.seen: Counter = Counter()

    def dead(self, text: str) -> list[str]:
        bad = dead_links(text, self.slugs, self.session_ids)
        for b in bad:
            self.seen[b] += 1
        return bad


def build_qa_examples(
    rec: Record, qa: list[dict[str, str]], n: int, seen: set[str], dropped: Counter, links: "LinkCheck"
) -> list[Example]:
    out: list[Example] = []
    for pair in qa[:n]:
        pair = {"q": plain_question(pair["q"]), "a": pair["a"]}
        key = norm_q(pair["q"])
        if not key or key in seen:
            dropped["duplicate"] += 1
            continue
        if has_personal_data(pair["q"] + " " + pair["a"]):
            dropped["private"] += 1
            continue
        if links.dead(pair["a"]):
            dropped["dead_link"] += 1
            continue
        seen.add(key)
        out.append(
            Example(
                messages=[
                    {"role": "system", "content": SHORT_PERSONA},
                    {"role": "user", "content": pair["q"]},
                    assistant(pair["a"]),
                ],
                meta={
                    "form": "qa",
                    "kind": rec.kind,
                    "ref_id": rec.ref_id,
                    "project": rec.project_slug,
                    "split": rec.split,
                    "refs": [rec.ref_id] if rec.kind == "session" else [],
                },
                variants=("plain", "mix"),
            )
        )
    return out


def build_para_examples(
    rec: Record, paras: list[str], n: int, seen: set[str], dropped: Counter, links: "LinkCheck"
) -> list[Example]:
    out: list[Example] = []
    templates = PARA_TEMPLATES[rec.kind]
    for i, text in enumerate(paras[:n]):
        if has_personal_data(text):
            dropped["private"] += 1
            continue
        if links.dead(text):
            dropped["dead_link"] += 1
            continue
        prompt = templates[(rec.ref_id + i) % len(templates)].format(
            project=rec.project_name or rec.project_slug or "this project",
            date=rec.date or "an unrecorded date",
            title=rec.title,
        )
        key = norm_q(text)
        if not key or key in seen:
            dropped["duplicate"] += 1
            continue
        seen.add(key)
        out.append(
            Example(
                messages=[{"role": "user", "content": prompt}, assistant(text)],
                meta={
                    "form": "paraphrase",
                    "kind": rec.kind,
                    "ref_id": rec.ref_id,
                    "project": rec.project_slug,
                    "split": rec.split,
                    "refs": [rec.ref_id] if rec.kind == "session" else [],
                },
                variants=("plain", "mix"),
            )
        )
    return out


def build_raft_example(
    rec: Record,
    pair: dict[str, str],
    oracle: sqlite3.Row | None,
    distractors: list[Hit],
    raft_p: float,
    rng: random.Random,
) -> Example | None:
    n_distract = rng.choice([2, 3])
    with_oracle = oracle is not None and rng.random() < raft_p
    if not with_oracle:
        n_distract += 1  # keep the context roughly the same length either way
    picked = distractors[:n_distract]
    if len(picked) < 2:
        return None

    blocks = [h.context_line() for h in picked]
    if with_oracle and oracle is not None:
        blocks.insert(rng.randrange(len(blocks) + 1), chunk_context(oracle))
    context = "\n\n".join(f"[{i}] {b}" for i, b in enumerate(blocks, 1))

    answer = pair["a"]
    if with_oracle and rec.kind == "session":
        cite = f"(source: [{rec.title}](/sessions/{rec.ref_id}))"
        if cite not in answer:
            answer = f"{answer.rstrip()} {cite}"

    return Example(
        messages=[
            {"role": "system", "content": SHORT_PERSONA},
            {"role": "user", "content": f"Context:\n{context}\n\nQuestion: {plain_question(pair['q'])}"},
            assistant(answer),
        ],
        meta={
            "form": "raft",
            "kind": rec.kind,
            "ref_id": rec.ref_id,
            "project": rec.project_slug,
            "split": rec.split,
            "oracle": bool(with_oracle),
            # Every session whose text is in this line, oracle and distractors alike — this is what
            # the holdout assertion reads.
            "refs": ([rec.ref_id] if rec.kind == "session" and with_oracle else [])
            + [h.id for h in picked if h.kind == "session"],
        },
        variants=("raft", "mix"),
    )


# ---- tool fidelity ---------------------------------------------------------


def tool_call(name: str, arguments: dict[str, Any]) -> str:
    return '<tool_call>\n' + json.dumps({"name": name, "arguments": arguments}, ensure_ascii=False) + "\n</tool_call>"


def build_tool_examples(
    conn: sqlite3.Connection,
    holdout: set[int],
    target: int,
    rng: random.Random,
    valid_frac: float,
) -> list[Example]:
    """Lookup-shaped prompts whose assistant turn is a real `<tool_call>`.

    Built from live rows so the arguments are things the tools can actually resolve, and drawn only
    from held-in data so a tool example can't smuggle a held-out id or date into training.
    """
    projects = [
        r for r in conn.execute(
            "SELECT slug, name, category FROM projects WHERE is_fork = 0 AND session_count > 0 ORDER BY slug"
        )
    ]
    marks = ",".join("?" * len(holdout)) if holdout else "NULL"
    sessions = conn.execute(
        f"""SELECT s.id, s.date, s.title, p.slug AS project_slug, p.name AS project_name
              FROM sessions s JOIN projects p ON p.id = s.project_id
             WHERE s.id NOT IN ({marks}) AND s.title IS NOT NULL
             ORDER BY s.id""",
        tuple(holdout),
    ).fetchall()
    techs = Counter()
    for r in conn.execute("SELECT tech FROM sessions WHERE tech IS NOT NULL"):
        for t in json.loads(r["tech"] or "[]"):
            techs[t] += 1
    tech_list = [t for t, _ in techs.most_common(60)]
    if not (projects and sessions and tech_list):
        return []

    def P():  # noqa: N802 - a sampler, not a class
        return rng.choice(projects)

    def S():  # noqa: N802
        return rng.choice(sessions)

    def T():  # noqa: N802
        return rng.choice(tech_list)

    # One builder per tool, each returning (prompt, assistant turn). The weights keep the common
    # tools common, roughly as they are in real copilot traffic.
    forms: list[tuple[int, Any]] = []

    def form(weight: int):
        def deco(fn):
            forms.append((weight, fn))
            return fn

        return deco

    @form(5)
    def _search_tech():
        t = T()
        prompt = rng.choice([f"Find sessions about {t}.", f"What work touched {t}?", f"Search the sessions for {t}."])
        return prompt, tool_call("search_sessions", {"query": t})

    @form(3)
    def _search_scoped():
        p, t = P(), T()
        prompt = rng.choice(
            [f"What did {p['name']} do about {t}?", f"Show me {t} work inside {p['name']}.", f"Any {t} sessions in {p['name']}?"]
        )
        return prompt, tool_call("search_sessions", {"query": t, "project": p["slug"]})

    @form(2)
    def _get_session():
        s = S()
        prompt = rng.choice([f"Open session {s['id']}.", f"Show me the details of session {s['id']}.", f"What is in session {s['id']}?"])
        return prompt, tool_call("get_session", {"id": int(s["id"])})

    @form(3)
    def _get_project():
        p = P()
        prompt = rng.choice([f"Tell me about {p['name']}.", f"What is the {p['slug']} project?", f"Open the {p['name']} project."])
        return prompt, tool_call("get_project", {"slug": p["slug"]})

    @form(3)
    def _brief():
        p = P()
        prompt = rng.choice([f"Give me the story of {p['name']}.", f"Summarize {p['name']}.", f"Why was {p['name']} built the way it was?"])
        return prompt, tool_call("get_project_brief", {"slug": p["slug"]})

    @form(2)
    def _on_date():
        s = S()
        prompt = rng.choice([f"What was worked on on {s['date']}?", f"Show me everything from {s['date']}.", f"Anything happen on {s['date']}?"])
        return prompt, tool_call("sessions_on_date", {"date": s["date"]})

    @form(2)
    def _similar():
        s = S()
        prompt = rng.choice([f"What else is like session {s['id']}?", f"Find work similar to session {s['id']}.", f"Related sessions to {s['id']}?"])
        return prompt, tool_call("find_similar", {"kind": "session", "id": int(s["id"])})

    @form(2)
    def _similar_project():
        p = P()
        prompt = rng.choice([f"What projects are similar to {p['name']}?", f"Anything else like {p['name']}?"])
        return prompt, tool_call("find_similar", {"kind": "project", "slug": p["slug"]})

    @form(2)
    def _timeline():
        t = T()
        prompt = rng.choice([f"When did {t} first appear?", f"Give me the history of {t}.", f"How far back does {t} go?"])
        return prompt, tool_call("entity_timeline", {"name": t})

    @form(2)
    def _neighbours():
        t = T()
        prompt = rng.choice([f"How is {t} connected?", f"What depends on {t}?", f"Which decisions touched {t}?"])
        return prompt, tool_call("graph_neighbours", {"name_or_id": t})

    @form(2)
    def _path():
        a, b = T(), P()
        prompt = rng.choice([f"How are {a} and {b['name']} related?", f"Is there a path between {a} and {b['name']}?"])
        return prompt, tool_call("graph_path", {"a": a, "b": b["name"]})

    @form(1)
    def _tech_stats():
        prompt = rng.choice(["Which technologies come up most?", "Rank the tech by how much it is used.", "What is the stack, by frequency?"])
        return prompt, tool_call("tech_stats", {"limit": rng.choice([10, 20, 30])})

    @form(1)
    def _recent():
        prompt = rng.choice(["What have I worked on lately?", "Show me the most recent sessions.", "What is the latest?"])
        return prompt, tool_call("recent_sessions", {"limit": rng.choice([5, 10, 15])})

    @form(1)
    def _knowledge():
        prompt = rng.choice(
            ["What does this portfolio show about testing?", "What are the recurring themes?", "What does the work say about self-hosted AI?"]
        )
        q = {"What does this portfolio show about testing?": "testing and quality practices",
             "What are the recurring themes?": "recurring themes across projects",
             "What does the work say about self-hosted AI?": "self-hosted versus cloud AI"}[prompt]
        return prompt, tool_call("search_knowledge", {"query": q})

    @form(1)
    def _help():
        prompt = rng.choice(["How do I search by meaning?", "How do I read the atlas?", "How do I filter sessions by project?"])
        return prompt, tool_call("search_help", {"query": prompt.rstrip("?").replace("How do I ", "")})

    weights = [w for w, _ in forms]
    fns = [f for _, f in forms]
    out: list[Example] = []
    seen: set[str] = set()
    attempts = 0
    while len(out) < target and attempts < target * 20:
        attempts += 1
        fn = rng.choices(fns, weights=weights, k=1)[0]
        prompt, call = fn()
        key = norm_q(prompt)
        if key in seen:
            continue
        seen.add(key)
        split = "valid" if rng.random() < valid_frac else "train"
        out.append(
            Example(
                messages=[{"role": "system", "content": SHORT_PERSONA}, {"role": "user", "content": prompt}, assistant(call)],
                meta={"form": "tool", "kind": "tool", "ref_id": 0, "project": None, "split": split, "refs": []},
                variants=("mix",),
            )
        )
    return out


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--db", default=str(DEFAULT_DB))
    ap.add_argument("--out", default="data")
    ap.add_argument("--n-qa", type=int, default=3)
    ap.add_argument("--n-para", type=int, default=2)
    ap.add_argument("--raft", action="store_true", default=True)
    ap.add_argument("--no-raft", dest="raft", action="store_false")
    ap.add_argument("--raft-p", type=float, default=0.8, help="P(oracle chunk is in the context).")
    ap.add_argument("--raft-k", type=int, default=8, help="Hits fetched per question before filtering.")
    ap.add_argument("--tool-frac", type=float, default=0.10, help="Tool examples as a fraction of the mix.")
    ap.add_argument("--holdout", default=str(DEFAULT_HOLDOUT))
    ap.add_argument("--valid-frac", type=float, default=0.05)
    ap.add_argument("--test-records", type=int, default=50)
    ap.add_argument("--llm-url", default=DEFAULT_LLM_URL)
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--concurrency", type=int, default=8)
    ap.add_argument("--limit", type=int, default=0, help="Only the first N records (a sample run).")
    ap.add_argument("--seed", type=int, default=17)
    ap.add_argument("--rag", choices=["api", "fts"], default="api")
    ap.add_argument("--api", default=None, help="Override the /api/retrieve URL.")
    ap.add_argument("--assemble-only", action="store_true", help="Skip generation; assemble from the cache.")
    # Wanda is behind the internal CA, which httpx's certifi bundle does not carry. Default off;
    # `--verify-tls` turns it back on once `SSL_CERT_FILE` points at the internal root.
    ap.add_argument("--verify-tls", action="store_true", help="Verify Wanda's TLS certificate.")
    return ap.parse_args(list(argv) if argv is not None else None)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    rng = random.Random(args.seed)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(f"file:{args.db}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row

    holdout, questions = load_holdout(Path(args.holdout))
    print(f"[holdout] {len(holdout)} session ids from {len(questions)} eval questions are excluded from every split")

    records = load_records(conn, holdout)
    if args.limit:
        # Round-robin the three kinds rather than taking the first N sessions: a sample of only
        # sessions would never exercise the project or knowledge prompts, which read differently.
        by_kind: dict[str, list[Record]] = defaultdict(list)
        for r in records:
            by_kind[r.kind].append(r)
        picked: list[Record] = []
        for i in range(args.limit):
            for kind in ("session", "project", "knowledge"):
                if len(picked) < args.limit and i < len(by_kind[kind]):
                    picked.append(by_kind[kind][i])
        records = picked
    counts = assign_splits(records, conn, holdout, args.valid_frac, args.test_records, rng)
    print(f"[records] {len(records)} ({Counter(r.kind for r in records)}) → splits {dict(counts)}")

    cache = GenCache(out_dir / "gen-cache.jsonl")
    if not args.assemble_only:
        env = load_local_env("COPILOT_API_KEY")
        key = env.get("COPILOT_API_KEY")
        if not key:
            print("[gen] COPILOT_API_KEY is not set (.env.local or env) — cannot reach Wanda.", file=sys.stderr)
            return 2
        with LLM(args.llm_url, key, args.model, verify=args.verify_tls) as llm:
            generate(records, llm, cache, args.n_qa, args.n_para, args.concurrency)
            print(f"[gen] {llm.usage.summary()}")

    # ---- assemble ---------------------------------------------------------
    chunks = ChunkPool.load(conn)
    retriever: Retriever | None = None
    if args.raft:
        kw: dict[str, Any] = {"db": args.db}
        if args.api:
            kw["api"] = args.api
        retriever = Retriever(args.rag, **kw)
        try:
            print(f"[raft] {retriever.health()}")
        except RetrievalError as err:
            print(f"[raft] {err}\n[raft] falling back to --rag fts")
            retriever = Retriever("fts", db=args.db)
            print(f"[raft] {retriever.health()}")

    examples: list[Example] = []
    seen_q: set[str] = set()
    seen_p: set[str] = set()
    dropped: Counter = Counter()
    links = LinkCheck(conn)
    raft_pending: list[tuple[Record, dict[str, str]]] = []

    for rec in records:
        row = cache.get(rec.key, PROMPT_VERSION, 1, 0)
        if not row:
            continue
        qa = [p for p in (row.get("qa") or []) if not has_personal_data(p["q"] + " " + p["a"])]
        examples += build_qa_examples(rec, qa, args.n_qa, seen_q, dropped, links)
        examples += build_para_examples(rec, row.get("paraphrases") or [], args.n_para, seen_p, dropped, links)
        if args.raft:
            raft_pending += [(rec, p) for p in qa[: args.n_qa] if not links.dead(p["a"])]
    dropped_private = dropped["private"]
    print(f"[dedupe] {dropped['duplicate']} duplicate question(s)/paraphrase(s) dropped")
    print(
        f"[links] {dropped['dead_link']} example(s) dropped for a link to something that does not "
        f"exist: {dict(links.seen) or 'none'}"
    )

    if args.raft and retriever is not None and raft_pending:
        print(f"[raft] retrieving distractors for {len(raft_pending)} questions …")

        def fetch(item: tuple[Record, dict[str, str]]) -> tuple[Record, dict[str, str], list[Hit]]:
            rec, pair = item
            hits = retriever.retrieve(pair["q"], args.raft_k)
            # A distractor must come from a *different* record, and never from a held-out session:
            # a held-out session's text in a training context is leakage by another route.
            picked = [
                h
                for h in hits
                if not (h.kind == rec.kind and h.id == rec.ref_id) and not (h.kind == "session" and h.id in holdout)
            ]
            return rec, pair, picked

        fetched = pool(raft_pending, min(8, args.concurrency), fetch)
        made = 0
        for rec, pair, picked in fetched:
            ex = build_raft_example(rec, pair, chunks.oracle(rec, pair["a"]), picked, args.raft_p, rng)
            if ex:
                examples.append(ex)
                made += 1
        print(
            f"[raft] {made} examples from {len(fetched)} lookups "
            f"({len(raft_pending) - len(fetched)} lookups failed, "
            f"{len(fetched) - made} had fewer than 2 usable distractors)"
        )

    if args.tool_frac > 0:
        mix_now = sum(1 for e in examples if "mix" in e.variants)
        target = int(round(mix_now * args.tool_frac / max(1e-9, 1 - args.tool_frac)))
        tools = build_tool_examples(conn, holdout, target, rng, args.valid_frac)
        examples += tools
        print(f"[tool] {len(tools)} tool-fidelity examples (target {target})")

    # ---- privacy screen ---------------------------------------------------
    # The strict drop already ran on generated questions and answers; this pass redacts whatever
    # the RAFT contexts (raw `chunks` rows) and the tool prompts carry, then checks its own work.
    redactions = 0
    for e in examples:
        for m in e.messages:
            m["content"], n = redact(m["content"])
            redactions += n
    leaks = [
        e.meta
        for e in examples
        if any(
            _EMAIL_RE.search(m["content"]) or _USER_AT_HOST_RE.search(m["content"]) or _SECRET_RE.search(m["content"])
            for m in e.messages
        )
    ]
    if leaks:
        raise AssertionError(f"PRIVACY SCREEN FAILED: {len(leaks)} lines still carry an address or credential (first: {leaks[0]})")
    print(f"[privacy] {dropped_private} generated example(s) dropped, {redactions} span(s) redacted, 0 addresses or credentials remain")

    # ---- the assertion the whole build exists for -------------------------
    offenders = [
        e.meta
        for e in examples
        if e.meta.get("split") != "test" and set(e.meta.get("refs") or []) & holdout
    ]
    if offenders:
        raise AssertionError(
            f"HOLDOUT VIOLATED: {len(offenders)} training/valid lines reference a held-out session "
            f"(first: {offenders[0]})"
        )
    print(
        f"[assert] holdout clean — {len(holdout)} held-out session ids appear in 0 of "
        f"{len(examples)} example lines"
    )

    # ---- write ------------------------------------------------------------
    written: dict[str, int] = {}
    for variant in ("plain", "raft", "mix"):
        vdir = out_dir / variant
        vdir.mkdir(parents=True, exist_ok=True)
        for split in ("train", "valid", "test"):
            rows = [e for e in examples if variant in e.variants and e.meta.get("split") == split]
            rng.shuffle(rows)
            with (vdir / f"{split}.jsonl").open("w") as fh:
                for e in rows:
                    fh.write(e.line() + "\n")
            written[f"{variant}/{split}"] = len(rows)

    # ---- stats ------------------------------------------------------------
    forms = Counter(e.meta["form"] for e in examples)
    toks = Counter()
    n_by_form = Counter()
    for e in examples:
        n = sum(token_estimate(m["content"]) for m in e.messages)
        toks[e.meta["form"]] += n
        n_by_form[e.meta["form"]] += 1
    oracle_rate = 0.0
    rafts = [e for e in examples if e.meta["form"] == "raft"]
    if rafts:
        oracle_rate = sum(1 for e in rafts if e.meta.get("oracle")) / len(rafts)

    print("\n[stats]")
    for f in ("qa", "paraphrase", "raft", "tool"):
        if n_by_form[f]:
            print(f"  {f:<11} {n_by_form[f]:>6} examples   avg {toks[f] / n_by_form[f]:>6.0f} est. tokens")
    print(f"  {'total':<11} {len(examples):>6} examples   {sum(toks.values()):,} est. tokens")
    if rafts:
        print(f"  oracle present in {oracle_rate:.0%} of RAFT contexts (--raft-p {args.raft_p})")
    print("\n[files]")
    for k, v in written.items():
        print(f"  {out_dir}/{k}.jsonl  {v:>6} lines")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
