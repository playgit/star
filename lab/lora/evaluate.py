#!/usr/bin/env python3
"""Four arms, one question set — what did LoRA buy over RAG?

The lab's whole point lands here. The same 45 held-out questions (`eval/questions.jsonl`, the
retrieval eval's set, every one of whose sessions was excluded from training) are put to four
systems:

* **base-closed** — stock Qwen3-4B, no context. The floor: what a small model knows about a
  private portfolio, which is nothing.
* **lora-closed** — the tuned adapter, no context. Does the fine-tune *store* facts?
* **base-rag**   — stock model, top-k chunks from the app's own hybrid search in the prompt.
* **lora-rag**   — the tuned adapter with the same context. RAFT's claim: training on noisy
  contexts makes a model better at reading them.

Five numbers per arm:

1. **judge** — `qwen3.8-27b` on Wanda scores each answer 0/1/2 against a reference built from the
   DB rows the question expects (2 = states the expected facts correctly, 1 = partial or vague,
   0 = wrong or fabricated). LLM-as-judge is itself a model with biases — see the note.
2. **exact match** — deterministic recall of the project slugs, the ISO dates and the distinctive
   terms the right answer has to contain. Derived from `star.db` and the question's `expect`
   block, never from a system under test (the same rule `eval/questions.jsonl` is held to).
3. **hallucinated links** — the fraction of answers containing a `/projects/<slug>` that is not in
   the catalog. The number to watch: a model that learned the *format* without the *facts* invents
   confident links.
4. **tool fidelity** — 20 lookup-shaped prompts built from held-out rows; does a parseable
   `<tool_call>` come back, naming a real tool?
5. **latency** — median wall-clock seconds per local generation, and tokens/s.

    STAR_RETRIEVE_API=1 npm run dev          # in the repo root, for the RAG arms
    uv run evaluate.py --adapter adapters/qwen3-4b

    uv run evaluate.py --limit 5 --no-judge  # a 2-minute smoke of the harness itself
    uv run evaluate.py --arms base-closed,lora-closed --rag fts
"""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
import statistics
import sys
import time
from dataclasses import dataclass, field
from datetime import date as _date
from pathlib import Path
from typing import Any, Iterable, Sequence

sys.path.insert(0, str(Path(__file__).resolve().parent))

from llm import LLM, LLMError, load_local_env, pool  # noqa: E402
from retrieve import Hit, Retriever  # noqa: E402

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
DEFAULT_DB = REPO / "data" / "star.db"
DEFAULT_QUESTIONS = REPO / "eval" / "questions.jsonl"
DEFAULT_BASE = "mlx-community/Qwen3-4B-bf16"
DEFAULT_JUDGE_URL = "https://wanda-gpu-2.lat.internal.ru.com/v1"
DEFAULT_JUDGE_MODEL = "qwen3.8-27b"

ARMS = ("base-closed", "lora-closed", "base-rag", "lora-rag")

# The same three lines of persona the training examples carried (`make_dataset.py`). The arms have
# to see the prompt the adapter was tuned under, or the comparison measures the prompt instead.
SHORT_PERSONA = (
    'You are the Star copilot, an assistant embedded in "Star", a read-only dashboard of software '
    "work delivered across many projects.\n"
    "Be concise, concrete, and factual; write in a confident, plain, professional tone.\n"
    "Link projects as [Name](/projects/slug), sessions as [title](/sessions/id) and days as "
    "[YYYY-MM-DD](/day/YYYY-MM-DD); never invent projects, sessions, dates, or numbers."
)

# Every tool the copilot exposes (`src/lib/copilot/tools.ts`). A `<tool_call>` naming anything else
# is a parse failure even when the JSON is well-formed.
TOOL_NAMES = {
    "search_sessions", "search_knowledge", "search_help", "get_session", "get_project",
    "get_project_brief", "sessions_on_date", "find_similar", "recent_sessions", "tech_stats",
    "entity_timeline", "graph_neighbours", "graph_path",
}

LINK_RE = re.compile(r"/projects/([A-Za-z0-9._-]+)")
SESSION_LINK_RE = re.compile(r"/sessions/(\d+)")
DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
TOOL_CALL_RE = re.compile(r"<tool_call>\s*(\{.*?\})\s*</tool_call>", re.S)
WORD_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9+.#_-]*")

# Terms that survive the "distinctive" filter but say nothing. Kept small and obvious on purpose —
# a big hand-tuned list would be a way of choosing the answer.
STOPWORDS = {
    "the", "and", "for", "with", "from", "into", "that", "this", "when", "what", "why", "how",
    "was", "were", "did", "does", "not", "but", "all", "out", "off", "its", "it's", "are", "has",
    "have", "had", "where", "which", "who", "one", "two", "new", "old", "add", "added", "fix",
    "fixed", "use", "used", "using", "make", "made", "set", "get", "run", "ran", "session",
    "sessions", "project", "projects", "work", "worked", "working", "first", "last", "next",
    "after", "before", "again", "more", "most", "some", "any", "than", "then", "there", "their",
    "about", "over", "under", "between", "during", "while", "also", "just", "only", "still",
    "back", "into", "onto", "per", "via", "now", "day", "days", "week", "weeks",
}

JUDGE_SYSTEM = """You grade answers about a private software portfolio.

You are given a QUESTION, a REFERENCE (facts drawn straight from the portfolio database — treat it
as ground truth) and an ANSWER produced by a model under test. Score the ANSWER:

2 — states the reference's facts correctly. Extra detail is fine if it does not contradict the
    reference. Different wording is fine. It need not repeat every reference fact, but the
    substance of the question must be answered from them.
1 — partially right, or right but so vague it could describe anything; or it correctly says it
    does not know.
0 — wrong, contradicts the reference, or invents specifics (projects, dates, numbers, links) that
    the reference does not support.

Judge only against the REFERENCE. Length, tone and markdown do not earn or lose points. Reply with
JSON: {"score": 0|1|2, "reason": "<one short sentence>"}."""

JUDGE_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["score", "reason"],
    "properties": {
        "score": {"type": "integer", "enum": [0, 1, 2]},
        "reason": {"type": "string", "maxLength": 300},
    },
}


# ---------------------------------------------------------------------------
# Questions + the reference the judge and the exact-match scorer share
# ---------------------------------------------------------------------------


@dataclass
class Question:
    id: str
    q: str
    tags: list[str]
    expect: dict[str, Any]
    reference: str = ""
    slugs: set[str] = field(default_factory=set)
    dates: set[str] = field(default_factory=set)
    terms: set[str] = field(default_factory=set)


def load_questions(path: Path, limit: int = 0) -> list[Question]:
    """Read the retrieval eval's set and fail loudly on anything this harness can't score."""
    if not path.exists():
        raise SystemExit(f"questions file not found: {path}")
    rows: list[Question] = []
    problems: list[str] = []
    for n, line in enumerate(path.read_text().splitlines(), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        try:
            d = json.loads(line)
        except json.JSONDecodeError as err:
            problems.append(f"line {n}: not JSON ({err})")
            continue
        qid = d.get("id") or f"line{n}"
        if not isinstance(d.get("q"), str) or not d["q"].strip():
            problems.append(f"{qid}: missing 'q'")
        expect = d.get("expect")
        if not isinstance(expect, dict):
            problems.append(f"{qid}: missing 'expect' object")
            expect = {}
        elif not any(expect.get(k) for k in ("sessions", "projects", "knowledge")):
            problems.append(f"{qid}: 'expect' names no sessions, projects or knowledge")
        for key in ("sessions",):
            if key in expect and not all(isinstance(v, int) for v in expect[key]):
                problems.append(f"{qid}: expect.{key} must be integer ids")
        rows.append(Question(id=qid, q=d.get("q", ""), tags=list(d.get("tags") or []), expect=expect))
    if problems:
        raise SystemExit(
            "questions file is not usable by evaluate.py:\n  " + "\n  ".join(problems[:20])
        )
    if not rows:
        raise SystemExit(f"no questions in {path}")
    return rows[:limit] if limit else rows


def build_references(conn: sqlite3.Connection, questions: Sequence[Question]) -> None:
    """Turn each question's `expect` block into a judge reference and three exact-match sets.

    Everything here comes from `star.db` rows the question already names — the same discipline
    `eval/questions.jsonl` was built under. Nothing is retrieved, so no system under test gets a
    say in what its own answer is graded against.
    """
    df, n_docs = corpus_df(conn)
    for qn in questions:
        lines: list[str] = []
        slugs: set[str] = set()
        dates: set[str] = set()
        term_src: list[str] = []

        for sid in qn.expect.get("sessions") or []:
            row = conn.execute(
                """SELECT s.id, s.date, s.title, s.headline, s.summary, s.tech,
                          p.slug AS slug, p.name AS pname
                     FROM sessions s JOIN projects p ON p.id = s.project_id
                    WHERE s.id = ?""",
                (sid,),
            ).fetchone()
            if row is None:
                raise SystemExit(f"{qn.id}: expect.sessions names session {sid}, which is not in the DB")
            slugs.add(row["slug"])
            dates.add(row["date"])
            head = (row["headline"] or "").strip() or " ".join((row["summary"] or "").split())[:240]
            lines.append(
                f"- session {row['id']} — \"{row['title']}\" ({row['date']}, "
                f"{row['pname']} = /projects/{row['slug']}): {head}"
            )
            term_src.append(row["title"] or "")
            term_src.extend(json.loads(row["tech"] or "[]"))

        for slug in qn.expect.get("projects") or []:
            row = conn.execute(
                "SELECT slug, name, tagline, description FROM projects WHERE slug = ?", (slug,)
            ).fetchone()
            if row is None:
                raise SystemExit(f"{qn.id}: expect.projects names '{slug}', which is not in the DB")
            slugs.add(row["slug"])
            tag = (row["tagline"] or row["description"] or "").strip()
            lines.append(f"- project {row['name']} (/projects/{row['slug']}): {' '.join(tag.split())[:200]}")
            term_src.append(row["name"] or "")

        for kslug in qn.expect.get("knowledge") or []:
            row = conn.execute(
                "SELECT slug, title, content, project_slug FROM knowledge WHERE slug = ?", (kslug,)
            ).fetchone()
            if row is None:
                raise SystemExit(f"{qn.id}: expect.knowledge names '{kslug}', which is not in the DB")
            if row["project_slug"]:
                slugs.add(row["project_slug"])
            lines.append(
                f"- knowledge \"{row['title']}\": {' '.join((row['content'] or '').split())[:300]}"
            )
            term_src.append(row["title"] or "")

        qn.reference = "\n".join(lines)
        qn.slugs = slugs
        qn.dates = dates
        qn.terms = distinctive_terms(term_src, qn.q, slugs, df, n_docs)


def corpus_df(conn: sqlite3.Connection) -> tuple[dict[str, int], int]:
    """Document frequency of every word over session titles + tech tags.

    "Distinctive" has to mean something checkable, or the term metric drifts into whatever words
    happened to be in a title. Here it means *rare*: `JavaScript` tags a quarter of the corpus and
    says nothing about which session answered the question, while `tabCapture` names one.
    """
    df: dict[str, int] = {}
    n = 0
    for row in conn.execute("SELECT title, tech FROM sessions"):
        n += 1
        words = set()
        for w in WORD_RE.findall(row["title"] or ""):
            words.add(w.lower())
        for t in json.loads(row["tech"] or "[]"):
            for w in WORD_RE.findall(t):
                words.add(w.lower())
        for w in words:
            df[w] = df.get(w, 0) + 1
    return df, n


def distinctive_terms(
    sources: Iterable[str], question: str, slugs: set[str],
    df: dict[str, int], n_docs: int, max_df: float = 0.05, cap: int = 8,
) -> set[str]:
    """Words the right answer has to supply because the question doesn't already contain them.

    Drawn from the expected rows' titles and tech tags, minus stopwords, minus anything already in
    the question (so an answer can't score by echoing it), minus the slugs (counted separately) and
    minus anything common enough across the corpus to be uninformative.
    """
    asked = {w.lower() for w in WORD_RE.findall(question)}
    slug_words = {w.lower() for s in slugs for w in re.split(r"[-_.]", s)}
    ceiling = max(2, int(n_docs * max_df))
    out: list[str] = []
    for src in sources:
        for w in WORD_RE.findall(src or ""):
            lw = w.lower()
            if len(lw) < 4 or lw.isdigit() or lw in STOPWORDS or lw in asked or lw in slug_words:
                continue
            if df.get(lw, 0) > ceiling:
                continue
            if lw not in (x.lower() for x in out):
                out.append(w)
    return set(out[:cap])


# ---------------------------------------------------------------------------
# Tool-shaped prompts (built from held-out rows, so nothing here was trained on)
# ---------------------------------------------------------------------------


def build_tool_prompts(conn: sqlite3.Connection, questions: Sequence[Question], n: int = 20) -> list[dict[str, str]]:
    """Lookup-shaped asks whose right answer is a `<tool_call>`, mirroring the training forms.

    Their arguments come from the held-out sessions themselves (`expect.sessions`), which
    `make_dataset.py` refused to draw tool examples from — so this measures format retention on
    rows the adapter never saw.
    """
    held = sorted({sid for qn in questions for sid in (qn.expect.get("sessions") or [])})
    if not held:
        return []
    rows = []
    for sid in held:
        r = conn.execute(
            """SELECT s.id, s.date, s.title, s.tech, p.slug, p.name
                 FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?""",
            (sid,),
        ).fetchone()
        if r:
            rows.append(r)
    forms = [
        lambda r, t: (f"Find sessions about {t}.", "search_sessions"),
        lambda r, t: (f"What did {r['name']} do about {t}?", "search_sessions"),
        lambda r, t: (f"What happened on {r['date']}?", "sessions_on_date"),
        lambda r, t: (f"Open the project brief for {r['name']}.", "get_project_brief"),
        lambda r, t: (f"Show me sessions similar to session {r['id']}.", "find_similar"),
    ]
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    for i, r in enumerate(rows):
        tech = json.loads(r["tech"] or "[]")
        t = tech[0] if tech else (r["title"] or "").split()[0]
        prompt, expect_tool = forms[i % len(forms)](r, t)
        if prompt in seen:
            continue
        seen.add(prompt)
        out.append({"id": f"t{len(out)+1:02d}", "prompt": prompt, "expect_tool": expect_tool})
        if len(out) >= n:
            break
    return out


# ---------------------------------------------------------------------------
# Generation
# ---------------------------------------------------------------------------


@dataclass
class Generated:
    id: str
    prompt_kind: str          # "question" | "tool"
    text: str
    seconds: float
    tokens: int


class Model:
    """One loaded MLX model (optionally with an adapter), generating at temperature 0."""

    def __init__(self, base: str, adapter: str | None, max_tokens: int = 300):
        from mlx_lm import load  # imported late: it pulls in ~1 GB of framework

        self.name = base
        self.adapter = adapter
        self.max_tokens = max_tokens
        t0 = time.time()
        self.model, self.tokenizer = load(base, adapter_path=adapter)
        self.load_seconds = time.time() - t0
        # Qwen3's template only emits the empty `<think></think>` pair when thinking is off, which
        # is the shape every training line carried. Older templates don't take the kwarg.
        self.template_kwargs: dict[str, Any] = {"enable_thinking": False}
        try:
            self.tokenizer.apply_chat_template(
                [{"role": "user", "content": "hi"}], add_generation_prompt=True, **self.template_kwargs
            )
        except TypeError:
            self.template_kwargs = {}

    def generate(self, messages: list[dict[str, str]]) -> tuple[str, float, int]:
        from mlx_lm import generate as mlx_generate
        from mlx_lm.sample_utils import make_sampler

        prompt = self.tokenizer.apply_chat_template(
            messages, add_generation_prompt=True, tokenize=False, **self.template_kwargs
        )
        t0 = time.time()
        text = mlx_generate(
            self.model,
            self.tokenizer,
            prompt,
            max_tokens=self.max_tokens,
            sampler=make_sampler(temp=0.0),
            verbose=False,
        )
        seconds = time.time() - t0
        n = len(self.tokenizer.encode(text))
        return strip_think(text), seconds, n


def strip_think(text: str) -> str:
    """Drop a `<think>…</think>` block — the app's `ThinkStripper`, in four lines."""
    text = re.sub(r"<think>.*?</think>", "", text or "", flags=re.S)
    return text.replace("<think>", "").replace("</think>", "").strip()


def rag_user(question: str, hits: Sequence[Hit]) -> str:
    """The RAFT wrapper the adapter was trained under (`make_dataset.py`), verbatim."""
    context = "\n\n".join(f"[{i}] {h.context_line()}" for i, h in enumerate(hits, 1))
    return f"Context:\n{context}\n\nQuestion: {question}"


def run_arm(
    arm: str,
    model: Model,
    questions: Sequence[Question],
    tool_prompts: Sequence[dict[str, str]],
    contexts: dict[str, list[Hit]] | None,
) -> list[Generated]:
    out: list[Generated] = []
    total = len(questions) + len(tool_prompts)
    for i, qn in enumerate(questions, 1):
        user = rag_user(qn.q, contexts[qn.id]) if contexts is not None else qn.q
        text, secs, n = model.generate(
            [{"role": "system", "content": SHORT_PERSONA}, {"role": "user", "content": user}]
        )
        out.append(Generated(qn.id, "question", text, secs, n))
        print(f"  [{arm}] {i}/{total} {qn.id} {secs:5.1f}s", flush=True)
    for j, tp in enumerate(tool_prompts, len(questions) + 1):
        user = rag_user(tp["prompt"], contexts[tp["id"]]) if contexts is not None else tp["prompt"]
        text, secs, n = model.generate(
            [{"role": "system", "content": SHORT_PERSONA}, {"role": "user", "content": user}]
        )
        out.append(Generated(tp["id"], "tool", text, secs, n))
        print(f"  [{arm}] {j}/{total} {tp['id']} {secs:5.1f}s", flush=True)
    return out


# ---------------------------------------------------------------------------
# Scoring
# ---------------------------------------------------------------------------


def contains_term(answer: str, term: str) -> bool:
    return re.search(rf"(?<![A-Za-z0-9]){re.escape(term)}(?![A-Za-z0-9])", answer, re.I) is not None


def em_scores(answer: str, qn: Question, project_names: dict[str, str]) -> dict[str, float | None]:
    """Recall of the slugs / dates / terms the right answer has to carry. None = nothing expected."""
    def slug_hit(slug: str) -> bool:
        if re.search(rf"/projects/{re.escape(slug)}(?![A-Za-z0-9._-])", answer):
            return True
        if contains_term(answer, slug):
            return True
        name = project_names.get(slug)
        return bool(name) and contains_term(answer, name)

    def recall(expected: set[str], hit) -> float | None:
        if not expected:
            return None
        return sum(1 for e in expected if hit(e)) / len(expected)

    return {
        "slug": recall(qn.slugs, slug_hit),
        "date": recall(qn.dates, lambda d: d in answer),
        "term": recall(qn.terms, lambda t: contains_term(answer, t)),
    }


def link_stats(
    answer: str, catalog: set[str], session_ids: set[int], expected_sessions: set[int]
) -> tuple[int, int, int, int, int]:
    """(project links, invented project links, session links, invented ones, *correct* ones).

    The headline rate is the project one — a slug is a small closed vocabulary the model could
    plausibly memorise. Session ids are ~1,100 arbitrary integers, so they are counted separately.

    The last number is the one that matters most and is easiest to miss: a citation can point at a
    session that *exists* and is still the wrong one. "Does the target resolve?" and "is it the
    session that answers this question?" are different checks, and only the second is a citation.
    """
    proj = LINK_RE.findall(answer)
    sess = [int(s) for s in SESSION_LINK_RE.findall(answer)]
    return (
        len(proj), sum(1 for s in proj if s not in catalog),
        len(sess), sum(1 for i in sess if i not in session_ids),
        sum(1 for i in sess if i in expected_sessions),
    )


def tool_parse(answer: str) -> tuple[bool, str | None]:
    """Did a parseable `<tool_call>` naming a real tool come back?"""
    m = TOOL_CALL_RE.search(answer)
    if not m:
        return False, None
    try:
        call = json.loads(m.group(1))
    except json.JSONDecodeError:
        return False, None
    name = call.get("name")
    if name not in TOOL_NAMES or not isinstance(call.get("arguments"), dict):
        return False, name
    return True, name


def judge_arm(
    llm: LLM, arm: str, gens: Sequence[Generated], by_id: dict[str, Question], concurrency: int
) -> dict[str, dict[str, Any]]:
    items = [g for g in gens if g.prompt_kind == "question"]

    def one(g: Generated) -> tuple[str, dict[str, Any]]:
        qn = by_id[g.id]
        user = (
            f"QUESTION\n{qn.q}\n\nREFERENCE (ground truth from the portfolio database)\n"
            f"{qn.reference}\n\nANSWER (from the model under test)\n{g.text or '(empty)'}"
        )
        try:
            r = llm.chat_json(JUDGE_SYSTEM, user, JUDGE_SCHEMA, schema_name="grade",
                              max_tokens=600, temperature=0.0)
            return g.id, {"score": int(r.get("score", 0)), "reason": str(r.get("reason", ""))[:300]}
        except LLMError as err:
            return g.id, {"score": None, "reason": f"judge failed: {err}"}

    print(f"  judging {arm}: {len(items)} answers", flush=True)
    return dict(pool(items, concurrency, one))


def summarise(
    arm: str,
    gens: Sequence[Generated],
    grades: dict[str, dict[str, Any]],
    by_id: dict[str, Question],
    catalog: set[str],
    project_names: dict[str, str],
    session_ids: set[int],
) -> dict[str, Any]:
    qs = [g for g in gens if g.prompt_kind == "question"]
    ts = [g for g in gens if g.prompt_kind == "tool"]

    scored = [grades.get(g.id, {}).get("score") for g in qs]
    scored = [s for s in scored if s is not None]
    ems = {k: [] for k in ("slug", "date", "term")}
    links = halluc = answers_with_bad = slinks = shalluc = sright = 0
    for g in qs:
        e = em_scores(g.text, by_id[g.id], project_names)
        for k, v in e.items():
            if v is not None:
                ems[k].append(v)
        n, bad, sn, sbad, sok = link_stats(
            g.text, catalog, session_ids, set(by_id[g.id].expect.get("sessions") or [])
        )
        links += n
        halluc += bad
        slinks += sn
        shalluc += sbad
        sright += sok
        answers_with_bad += 1 if bad else 0

    parsed = [tool_parse(g.text)[0] for g in ts]
    secs = [g.seconds for g in gens]
    toks = sum(g.tokens for g in gens)
    chars = [len(g.text) for g in qs]

    return {
        "arm": arm,
        "n_questions": len(qs),
        "judge_mean": round(statistics.fmean(scored), 3) if scored else None,
        "judge_n": len(scored),
        "judge_dist": {str(k): scored.count(k) for k in (0, 1, 2)},
        "em_slug": round(statistics.fmean(ems["slug"]), 3) if ems["slug"] else None,
        "em_date": round(statistics.fmean(ems["date"]), 3) if ems["date"] else None,
        "em_term": round(statistics.fmean(ems["term"]), 3) if ems["term"] else None,
        "links_emitted": links,
        "links_hallucinated": halluc,
        "halluc_link_rate": round(answers_with_bad / len(qs), 3) if qs else None,
        "halluc_per_link": round(halluc / links, 3) if links else None,
        "session_links_emitted": slinks,
        "session_links_hallucinated": shalluc,
        "session_links_correct": sright,
        "halluc_per_session_link": round(shalluc / slinks, 3) if slinks else None,
        "citation_precision": round(sright / slinks, 3) if slinks else None,
        "answer_chars_median": int(statistics.median(chars)) if chars else None,
        "tool_n": len(ts),
        "tool_parse_rate": round(sum(parsed) / len(ts), 3) if ts else None,
        "latency_median_s": round(statistics.median(secs), 2) if secs else None,
        "latency_mean_s": round(statistics.fmean(secs), 2) if secs else None,
        "tokens_per_s": round(toks / sum(secs), 1) if sum(secs) else None,
    }


# ---------------------------------------------------------------------------
# Report
# ---------------------------------------------------------------------------


def worst_deltas(
    arms: Sequence[str],
    gens: dict[str, list[Generated]],
    grades: dict[str, dict[str, dict[str, Any]]],
    by_id: dict[str, Question],
    n: int = 10,
) -> list[dict[str, Any]]:
    """Where closed-book tuning hurt most, judged against the untouched base model."""
    if not {"base-closed", "lora-closed"} <= set(arms):
        return []
    b = {g.id: g for g in gens["base-closed"] if g.prompt_kind == "question"}
    lo = {g.id: g for g in gens["lora-closed"] if g.prompt_kind == "question"}
    out: list[dict[str, Any]] = []
    for qid in b.keys() & lo.keys():
        bs = (grades.get("base-closed", {}).get(qid) or {}).get("score")
        ls = (grades.get("lora-closed", {}).get(qid) or {}).get("score")
        if bs is None or ls is None:
            continue
        out.append({
            "id": qid, "q": by_id[qid].q, "delta": ls - bs,
            "base_score": bs, "lora_score": ls,
            "base_reason": grades["base-closed"][qid]["reason"],
            "lora_reason": grades["lora-closed"][qid]["reason"],
            "base_answer": " ".join(b[qid].text.split())[:400],
            "lora_answer": " ".join(lo[qid].text.split())[:400],
        })
    out.sort(key=lambda d: (d["delta"], d["id"]))
    return out[:n]


def fmt(v: Any, pct: bool = False) -> str:
    if v is None:
        return "—"
    if pct and isinstance(v, (int, float)):
        return f"{v:.0%}"
    return f"{v}"


def write_report(
    out_dir: Path,
    label: str,
    meta: dict[str, Any],
    rows: list[dict[str, Any]],
    deltas: list[dict[str, Any]],
    answers: dict[str, list[dict[str, Any]]],
) -> tuple[Path, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = _date.today().isoformat()
    name = f"results-{stamp}{('-' + label) if label else ''}"
    md, js = out_dir / f"{name}.md", out_dir / f"{name}.json"

    L: list[str] = []
    L.append(f"# LoRA vs RAG — {stamp}")
    L.append("")
    L.append(
        f"Base `{meta['base']}` · adapter `{meta['adapter'] or '—'}` · "
        f"{meta['n_questions']} questions from `eval/questions.jsonl` · "
        f"{meta['n_tool']} tool prompts · judge `{meta['judge_model']}` · "
        f"retrieval `{meta['rag']}` k={meta['k']} · temp 0, max_tokens {meta['max_tokens']}."
    )
    L.append("")
    L.append("Every question's sessions were excluded from training (whole-session holdout), so all "
             "four arms are answering about material the adapter never saw in its own words.")
    L.append("")
    L.append("| arm | judge (0–2) | EM slug | EM date | EM term | halluc. link rate | tool parse | median s | median chars |")
    L.append("|---|---|---|---|---|---|---|---|---|")
    for r in rows:
        L.append(
            f"| `{r['arm']}` | {fmt(r['judge_mean'])} | {fmt(r['em_slug'], True)} | "
            f"{fmt(r['em_date'], True)} | {fmt(r['em_term'], True)} | "
            f"{fmt(r['halluc_link_rate'], True)} | {fmt(r['tool_parse_rate'], True)} | "
            f"{fmt(r['latency_median_s'])} | {fmt(r['answer_chars_median'])} |"
        )
    L.append("")
    L.append("Judge distribution and link counts:")
    L.append("")
    L.append("| arm | 0 | 1 | 2 | `/projects/` links | of those, invented | `/sessions/` links | of those, invented | of those, the *right* session | tokens/s |")
    L.append("|---|---|---|---|---|---|---|---|---|---|")
    for r in rows:
        d = r["judge_dist"]
        L.append(
            f"| `{r['arm']}` | {d['0']} | {d['1']} | {d['2']} | {r['links_emitted']} | "
            f"{r['links_hallucinated']} | {r['session_links_emitted']} | "
            f"{r['session_links_hallucinated']} | {r['session_links_correct']} "
            f"| {fmt(r['tokens_per_s'])} |"
        )
    L.append("")
    L.append("*EM is recall: of the project slugs / ISO dates / distinctive terms the reference "
             "requires, how many the answer names. Slugs count as found whether written as "
             "`/projects/<slug>`, bare, or as the project's display name. The hallucinated-link "
             "rate is the share of answers containing at least one `/projects/<slug>` that is not "
             "in the catalog. Tool parse is over the 20 lookup-shaped prompts; the RAG "
             "arms see them wrapped in retrieved context, so their number also says whether "
             "context knocks the model out of tool-call format.*")
    L.append("")
    L.append("*Read the last three session-link columns together. \"Invented\" means the id does "
             "not exist in `sessions`; \"the right session\" means it is one of the ids this "
             "question's `expect.sessions` names. A citation can clear the first bar and fail the "
             "second — a link that resolves to a real page about something else — and that gap is "
             "invisible to any check that only asks whether the target exists.*")
    L.append("")
    if deltas:
        L.append("## The 10 worst `lora-closed` vs `base-closed` deltas")
        L.append("")
        L.append("Where tuning made things worse (or, at the bottom of the list, least better). "
                 "`Δ` is the judge score of `lora-closed` minus `base-closed`.")
        L.append("")
        for d in deltas:
            L.append(f"### {d['id']} (Δ {d['delta']:+d}) — {d['q']}")
            L.append("")
            L.append(f"- **base-closed** ({d['base_score']}): {d['base_reason']}")
            L.append(f"  > {d['base_answer']}")
            L.append(f"- **lora-closed** ({d['lora_score']}): {d['lora_reason']}")
            L.append(f"  > {d['lora_answer']}")
            L.append("")
    md.write_text("\n".join(L) + "\n")
    # Every answer and every grade goes in the JSON twin, not just the summary: the note's "be the
    # judge" exercise re-scores ten of them by hand, and a table nobody can audit is a table.
    js.write_text(json.dumps(
        {"meta": meta, "arms": rows, "worst_deltas": deltas, "answers": answers}, indent=2
    ) + "\n")
    return md, js


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--questions", default=str(DEFAULT_QUESTIONS))
    ap.add_argument("--db", default=str(DEFAULT_DB))
    ap.add_argument("--base", default=DEFAULT_BASE)
    ap.add_argument("--adapter", default="adapters/qwen3-4b")
    ap.add_argument("--arms", default=",".join(ARMS), help="Comma-separated subset of: " + ", ".join(ARMS))
    ap.add_argument("--rag", default="api", help="'api', 'fts', or the /api/retrieve URL.")
    ap.add_argument("-k", "--k", type=int, default=5)
    ap.add_argument("--max-tokens", type=int, default=300)
    ap.add_argument("--tool-prompts", type=int, default=20)
    ap.add_argument("--judge-url", default=DEFAULT_JUDGE_URL)
    ap.add_argument("--judge-model", default=DEFAULT_JUDGE_MODEL)
    ap.add_argument("--judge-concurrency", type=int, default=8)
    ap.add_argument("--no-judge", dest="judge", action="store_false", default=True)
    ap.add_argument("--verify-tls", action="store_true")
    ap.add_argument("--out", default="results")
    ap.add_argument("--label", default="", help="Suffix for the results filename.")
    ap.add_argument("--rescore", default="", metavar="RESULTS.json",
                    help="Recompute every deterministic metric from a saved run's answers and "
                         "rewrite its report. No model, no GPU, no judge calls — this is how a "
                         "metric gets added after the fact without spending 25 minutes again.")
    ap.add_argument("--limit", type=int, default=0, help="Only the first N questions (a smoke run).")
    return ap.parse_args(argv)


def replay(path: Path) -> tuple[dict[str, Any], list[str], dict[str, list[Generated]], dict[str, dict[str, dict[str, Any]]]]:
    """Rebuild a finished run's generations and grades from its JSON twin."""
    saved = json.loads(path.read_text())
    if "answers" not in saved:
        raise SystemExit(f"{path} has no `answers` block — it predates --rescore, so re-run instead")
    arms = list(saved["answers"])
    gens = {
        arm: [Generated(r["id"], r["kind"], r["answer"], float(r.get("seconds") or 0.0),
                        int(r.get("tokens") or 0))
              for r in rows]
        for arm, rows in saved["answers"].items()
    }
    grades = {
        arm: {r["id"]: r["judge"] for r in rows if r.get("judge")}
        for arm, rows in saved["answers"].items()
    }
    return saved["meta"], arms, gens, grades


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    if args.rescore:
        meta, arms, gens, grades = replay(Path(args.rescore))
        questions = load_questions(Path(meta.get("questions_file") or args.questions))
        conn = sqlite3.connect(f"file:{args.db}?mode=ro", uri=True)
        conn.row_factory = sqlite3.Row
        build_references(conn, questions)
        by_id = {q.id: q for q in questions}
        catalog = {r[0] for r in conn.execute("SELECT slug FROM projects")}
        names = {r["slug"]: r["name"] for r in conn.execute("SELECT slug, name FROM projects")}
        sids = {r[0] for r in conn.execute("SELECT id FROM sessions")}
        rows = [summarise(a, gens[a], grades[a], by_id, catalog, names, sids) for a in arms]
        deltas = worst_deltas(arms, gens, grades, by_id)
        md, js = write_report(Path(args.out), args.label, meta, rows, deltas,
                              json.loads(Path(args.rescore).read_text())["answers"])
        print(" | ".join(f"{r['arm']}: judge {fmt(r['judge_mean'])}" for r in rows))
        print(f"rescored {args.rescore} → {md} and {js}")
        return 0

    arms = [a.strip() for a in args.arms.split(",") if a.strip()]
    unknown = [a for a in arms if a not in ARMS]
    if unknown:
        raise SystemExit(f"unknown arm(s): {', '.join(unknown)} (known: {', '.join(ARMS)})")
    needs_adapter = any(a.startswith("lora") for a in arms)
    adapter = args.adapter or None
    if needs_adapter:
        if not adapter or not (Path(adapter) / "adapters.safetensors").exists():
            raise SystemExit(f"no adapter at {adapter}/adapters.safetensors — train it first or drop the lora arms")

    questions = load_questions(Path(args.questions), args.limit)
    conn = sqlite3.connect(f"file:{args.db}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    build_references(conn, questions)
    catalog = {r[0] for r in conn.execute("SELECT slug FROM projects")}
    project_names = {r["slug"]: r["name"] for r in conn.execute("SELECT slug, name FROM projects")}
    session_ids = {r[0] for r in conn.execute("SELECT id FROM sessions")}
    tool_prompts = build_tool_prompts(conn, questions, args.tool_prompts)
    by_id = {q.id: q for q in questions}

    print(
        f"{len(questions)} questions · {len(tool_prompts)} tool prompts · arms: {', '.join(arms)}\n"
        f"references: {sum(1 for q in questions if q.reference)} built, "
        f"{sum(len(q.slugs) for q in questions)} slugs / {sum(len(q.dates) for q in questions)} dates / "
        f"{sum(len(q.terms) for q in questions)} terms expected"
    )

    # --- retrieval, fetched once and shared by both RAG arms ---------------
    contexts: dict[str, list[Hit]] | None = None
    if any(a.endswith("-rag") for a in arms):
        backend = "fts" if args.rag == "fts" else "api"
        kw: dict[str, Any] = {"db": args.db}
        if args.rag not in ("api", "fts"):
            kw["api"] = args.rag          # an explicit URL disables retrieve.py's port probe
        r = Retriever(backend, **kw)
        contexts = {}
        for item in [(q.id, q.q) for q in questions] + [(t["id"], t["prompt"]) for t in tool_prompts]:
            contexts[item[0]] = r.retrieve(item[1], k=args.k)
        empty = [i for i, h in contexts.items() if not h]
        print(f"retrieval ({backend}): {len(contexts)} prompts, "
              f"{statistics.fmean(len(h) for h in contexts.values()):.1f} hits each"
              + (f", {len(empty)} empty" if empty else ""))

    # --- generation: one model load per (base | lora), two arms each -------
    gens: dict[str, list[Generated]] = {}
    for tag, ad in (("base", None), ("lora", adapter)):
        todo = [a for a in arms if a.startswith(tag)]
        if not todo:
            continue
        print(f"\nloading {tag} ({args.base}{' + ' + ad if ad else ''}) …", flush=True)
        m = Model(args.base, ad, args.max_tokens)
        print(f"  loaded in {m.load_seconds:.1f}s")
        for arm in todo:
            t0 = time.time()
            gens[arm] = run_arm(arm, m, questions, tool_prompts, contexts if arm.endswith("-rag") else None)
            print(f"  {arm}: {len(gens[arm])} generations in {(time.time()-t0)/60:.1f} min")
        del m

    # --- judging ------------------------------------------------------------
    grades: dict[str, dict[str, dict[str, Any]]] = {a: {} for a in arms}
    if args.judge:
        env = load_local_env("COPILOT_API_KEY")
        key = env.get("COPILOT_API_KEY")
        if not key:
            raise SystemExit("COPILOT_API_KEY not found (.env.local or the environment) — "
                             "needed for the judge; pass --no-judge to skip scoring")
        print()
        with LLM(args.judge_url, key, args.judge_model, verify=args.verify_tls) as llm:
            for arm in arms:
                grades[arm] = judge_arm(llm, arm, gens[arm], by_id, args.judge_concurrency)
            print(f"  judge usage: {llm.usage.summary()}")

    # --- scoring + report ---------------------------------------------------
    rows = [summarise(a, gens[a], grades[a], by_id, catalog, project_names, session_ids) for a in arms]

    deltas = worst_deltas(arms, gens, grades, by_id)

    meta = {
        "date": _date.today().isoformat(),
        "base": args.base,
        "adapter": adapter if needs_adapter else None,
        "arms": arms,
        "n_questions": len(questions),
        "n_tool": len(tool_prompts),
        "k": args.k,
        "rag": args.rag,
        "max_tokens": args.max_tokens,
        "judge_model": args.judge_model if args.judge else None,
        "questions_file": str(args.questions),
    }
    answers = {
        arm: [
            {
                "id": g.id,
                "kind": g.prompt_kind,
                "question": by_id[g.id].q if g.prompt_kind == "question" else
                            next(t["prompt"] for t in tool_prompts if t["id"] == g.id),
                "reference": by_id[g.id].reference if g.prompt_kind == "question" else None,
                "answer": g.text,
                "seconds": round(g.seconds, 2),
                "tokens": g.tokens,
                **({"judge": grades[arm].get(g.id)} if g.prompt_kind == "question" else
                   {"tool_parsed": tool_parse(g.text)[0], "tool_named": tool_parse(g.text)[1]}),
            }
            for g in gens[arm]
        ]
        for arm in arms
    }
    md, js = write_report(Path(args.out), args.label, meta, rows, deltas, answers)

    print("\n" + " | ".join(f"{r['arm']}: judge {fmt(r['judge_mean'])}" for r in rows))
    print(f"wrote {md} and {js}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
