# Session: LoRA lab scaffold + leakage-safe SFT dataset

**Date:** 2026-09-20
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`
**Runtime:** opus/max (autopilot attempt 1)

## Summary

Session 13 of the embeddings/graph/LoRA roadmap — the first of three LoRA sessions, and the only
one that produces data rather than a model. `lab/lora/` is now a self-contained `uv` project on
CPython 3.12 (MLX has no 3.14 wheels) that `src/` never imports: an OpenAI-compatible Wanda client
(`llm.py`, the deliberate Python twin of `src/lib/llm/client.ts` — `json_schema` replies, backoff
on 5xx/429/timeouts, a thread pool, thinking off via `chat_template_kwargs`), a retrieval shim
(`retrieve.py`) that borrows the app's real hybrid search through a new dev-only route, and
`make_dataset.py`, which turns `data/star.db` into a supervised fine-tuning dataset in four example
forms.

The full build ran for real: **1,202 records → 1,202 `qwen3.8-27b` calls on Wanda at concurrency 8,
52 minutes, 0 retries, 1.65 M tokens → 10,653 examples** across
`data/{plain,raft,mix}/{train,valid,test}.jsonl` (`mix`: 9,797 train / 456 valid / 400 test, ≈ 4.0 M
estimated tokens). Generation is cached per record in `data/gen-cache.jsonl` keyed by
`PROMPT_VERSION`, so the expensive phase is resumable and `--assemble-only` re-cuts the dataset
offline in ~90 seconds — which is what made three rounds of prompt and filter fixes affordable
after the batch had already run.

The point of the session is the **holdout**. `eval/questions.jsonl` is the yardstick every
retrieval number in this repo is quoted against, so all 75 session ids in the 45 questions'
`expect.sessions` are excluded from every split, from projects' "recent headlines" lists, from RAFT
distractor contexts and from the tool examples — and the build asserts it over every line's
`meta.refs` before it writes. Verified across all 20,241 lines of all nine files: **0 holdout
violations, 0 privacy leaks, 0 dead links, 0 missing think-prefixes, 0 unparseable tool calls,
oracle present in 79% of RAFT contexts against a configured 80%.**

Two numbers came out differently from the plan and are recorded rather than smoothed over. The
generation batch ran at 24 records/min, so 52 minutes rather than the planned 35–50 — within a
rounding of the estimate but worth knowing before Session 14 budgets its own long job. And the
roadmap's "≈ 30 M trainable parameters" for rank 16 over 7 projections × 16 layers is about 2×
high: computed from `mlx-community/Qwen3-4B-bf16`'s own `config.json` it is **14.68 M (0.37% of the
4.02 B base), ~29 MB at bf16** — the 30 M figure is the right number for the *file*, not the
parameter count. `PLAN.md` §3 and `docs/lab/09-lora.md` now carry the checked arithmetic.

`docs/lab/09-lora.md` is the learning note (all six template sections; the training and results
parts are explicitly marked for Session 14), and `docs/lab/README.md` gained the note-09 row, the
Python lab's commands and nine glossary entries (LoRA, rank, adapter, SFT, RAFT, oracle/distractor,
holdout/leakage, paraphrase augmentation, hallucinated-link rate).

## Changes

- `lab/lora/pyproject.toml`, `.python-version`, `uv.lock` — new `uv` project. `requires-python
  = ">=3.12,<3.13"`; `mlx`, `mlx-lm`, `httpx`, `pyyaml`, `tqdm`, `rich`. Resolved to CPython 3.12.12
  with mlx 0.32.2 / mlx-lm 0.31.3; the MLX import check passes.
- `lab/lora/llm.py` — new. `LLM.post_json` (retry on 408/409/429/5xx and both timeout classes,
  exponential backoff with jitter so a pool of 8 doesn't re-synchronise), `chat` (thinking off via
  `chat_template_kwargs`), `chat_json` (strict `json_schema` + fenced-JSON tolerant parse + one
  re-ask at 2× budget, enrich.ts's pattern), `pool(items, n, fn)` order-preserving with per-item
  error isolation, `Usage` counters, and `load_local_env` (the Python `scripts/lib/env.ts`).
- `lab/lora/retrieve.py` — new. `Retriever(mode)` with two backends behind one `Hit` list: `api`
  (`GET /api/retrieve`) and `fts` (stdlib `sqlite3` BM25 over `sessions_fts`, terms ORed, text from
  the `sessions` row because a contentless FTS5 table's `snippet()` is NULL). Thread-safe and
  memoised; `health()` probes once so a long build fails in the first second. Auto-probes ports
  3000–3003 (or `STAR_APP_URL`) because OrbStack squats :3000.
- `src/app/api/retrieve/route.ts` — new, **dev-only**. `GET ?q=&k=[&mode=&kind=]` over
  `search(q, "hybrid", {limit: k})`, returning each hit's matched **chunk text** (read by
  `provenance.chunk_id`, since provenance carries the id, not the text) plus kind/id/title/date/
  project/section/score. **404 unless `STAR_RETRIEVE_API=1`**; never added to `docker-compose.yml`.
- `lab/lora/make_dataset.py` — new, the session's centre of gravity. Records per session/project/
  knowledge doc (forks excluded); whole-session holdout; seeded whole-record splits where `test` is
  *held-out-adjacent* (sessions from the holdout's own projects, reserved out of train, so
  `mlx_lm.lora --test` measures the right neighbourhood without touching the answers); a cached
  generation phase; then four example forms — `qa`, `paraphrase` (6 rotating templates per record
  kind), `raft` (oracle from the app's `chunks` by unigram overlap with the gold answer, distractors
  from a real hybrid search on the question, `(source: …)` citation iff the oracle is present), and
  `tool` (~10% of the mix; 13 of the copilot's real `TOOL_SCHEMAS` names instantiated over live
  rows, weighted for realistic traffic).
- `docs/lab/09-lora.md` — new. What & why (the rank decomposition with a per-projection parameter
  table, why facts need paraphrase augmentation, what RAFT's `p` buys and what it costs, the dataset
  and its holdout, the honest per-technique expectation table) · Predict · Try · Quiz · Read
  (Hu 2021, Ovadia 2312.05934, Zhang 2403.10131) · Walk me through it.
- `docs/lab/README.md` — note-09 row filled in, the Python lab's command block, nine glossary terms.
- `CLAUDE.md` — the `lab/lora` commands; five new gotchas (`/api/retrieve` is gated and out of
  compose; OrbStack owns :3000 as well as :1234; `lab/` is not part of the app and `llm.py` is a
  hand-kept twin; the holdout contract; `PROMPT_VERSION` as the generation cache key).
- `.planning/embeddings-graph-lora/PLAN.md` — §3 "LoRA base model" row now carries the checked
  parameter arithmetic and flags the roadmap's own ≈30 M as ~2× high.

## Decisions & Rationale

- **Two-phase build with a generation cache.** Generation (Wanda, ~52 min) is separated from
  assembly (offline but for RAFT lookups, ~90 s) and every record is appended to
  `data/gen-cache.jsonl` as it lands. This is what made the session work: the batch was launched
  early, three rounds of prompt/filter fixes landed while it ran, and the dataset was then re-cut
  from cache with the shipped code rather than shipping code that differed from what produced the
  data. It also makes the note's `--raft-p 0.5` experiment free.
- **`test` is held-out-adjacent, not random.** `mlx_lm.lora --test` needs input, and a random slice
  measures nothing in particular. Sessions from the *same projects* the eval's held-out sessions
  belong to, reserved out of train, measure the neighbourhood the eval asks about with none of its
  answers in training.
- **Privacy is two-tier, not one rule.** Generated questions and answers are **dropped** on an
  email / `user@host` / credential token / `gitAuthors` local-part (what the model is taught to
  *say* matters most); RAFT contexts, which are raw `chunks` rows, are **redacted** instead — 8% of
  chunks mention a `/Users/<name>/…` path, and losing a twelfth of the dataset to a home-directory
  string that is already in this repo's CLAUDE.md would be a bad trade. The build then asserts no
  address or credential survives anywhere. Result: 1,115 spans redacted, 1 example dropped, 0 leaks
  in 20,241 lines.
- **Dead links are dropped from training.** The first full build emitted 14 links out of 6,710
  (0.21%) to slugs that don't exist (`je-h-insights`, `Burstable%20GPU`). Session 14's headline
  metric is the tuned model's hallucinated-link rate, and a training set containing dead links
  teaches exactly that failure, so `LinkCheck` drops those examples (9 of them) and reports the
  offending targets. The shipped dataset has 0 dead links in 14,636 emitted.
- **Questions are stripped of markdown links.** The generator put `[Name](/projects/slug)` inside
  ~8% of *questions* even when told not to. Real users don't type links, and an unnatural input
  distribution is the thing tuning is most likely to learn, so `plain_question` removes them
  deterministically rather than relying on the prompt.
- **`llm.py` is a twin, not a shared module.** Keeping the lab a pure-Python `uv` project (no
  node bridge, no import from `src/`) is worth duplicating ~200 lines of retry/pool logic; the
  CLAUDE.md gotcha says to keep the two in step by hand.
- **Forks are not records.** 9 fork projects (2 sessions total) are third-party code the dashboard
  already hides; training the copilot to describe them as this portfolio's work makes it worse.

## Verification gate — PASS

| gate line | result |
|---|---|
| `docs/lab/09-*.md` has all six template sections; glossary updated | ✅ What & why · Predict · Try · Quiz · Read · Walk me through it; results parts marked "Session 14"; 9 glossary terms added |
| `uv sync` succeeds on 3.12; MLX import passes | ✅ CPython 3.12.12, mlx 0.32.2, mlx-lm 0.31.3 |
| 20-record sample inspected | ✅ two rounds; fixed links-in-questions and the fork/privacy handling before the full run |
| link syntax right / ISO dates / no names or emails / think prefix / oracle rate / tool JSON | ✅ across all 20,241 lines: 14,636 links **0 dead**; 0 long-form dates; 0 emails or author names; **0/20,241** missing think prefix; oracle **79%** vs `--raft-p 0.8`; **0/1,065** unparseable tool calls, all 13 names real |
| full `data/mix/train.jsonl` exists (~10k lines); holdout assertion passes and prints the count; valid/test non-empty | ✅ 9,797 lines; `[assert] holdout clean — 75 held-out session ids appear in 0 of 10,653 example lines`; valid 456, test 400 |
| `STAR_RETRIEVE_API=1 npm run dev` serves `/api/retrieve?q=diarization&k=5`; without the env it 404s | ✅ HTTP 200, `mode=hybrid`, 5 hits with chunk text; HTTP 404 `Not found` without it |
| `npx tsc --noEmit && npm run lint` clean; note written | ✅ both clean |

Three samples, read by eye (from `data/mix/train.jsonl`):

```
qa   USER: How did the team ensure that similar silent asset failures would not occur in
           future builds of FasterPPT?
     ASST: In [FasterPPT](/projects/pptx-harness), the pipeline was updated to resolve
           file-backed inputs once at construction and count them, refusing to build if any
           count was zero. These counts are also written into the manifest as a `resources`
           block to provide auditable proof that all assets were present.

para USER: Tell me something that happened in pptx-harness — FasterPPT on 2026-08-30.
     ASST: The 2026-08-30 session for FasterPPT introduced a retention sweep controlled by the
           HARNESS_RETENTION_DAYS environment variable, which runs within the same lifespan
           hook as the existing staging sweep.

raft USER: Context:
           [1] gx10-platform · Scaffold the gx10-platform build roadmap (P1–P3) · 2026-08-12
               — Summary Ran `/roadmap` on the approved platform plan
               (`/Users/[user]/_Dev/gx10-meet/.planning/…`) … P4 (pptx-harness/FasterPPT) is
               explicitly out of scope … [3 more blocks]
           Question: Was pptx-harness part of the gx10-platform roadmap?
     ASST: No, P4 (pptx-harness/FasterPPT) was explicitly excluded from the
           [gx10-platform](/projects/gx10-platform) roadmap and is scheduled for a separate run
           later. (source: [Scaffold the gx10-platform build roadmap (P1–P3)](/sessions/782))
```

(The `[user]` in the RAFT context is the redaction pass doing its job on a raw `chunks` row.)

## Remaining Work

- **Session 14 (LoRA II — train + evaluate).** `config/lora-qwen3-1.7b-smoke.yaml` and
  `config/lora-qwen3-4b.yaml`, the smoke run, the full 4B run (75–125 min), `evaluate.py` with its
  four arms, `results/results-<date>.md`. `lms unload -a` first — nothing else should hold unified
  memory. The MLX-wheels open item is now closed (3.12.12 resolved and imported clean); the
  `lms unload` half of it stands.
- **The 4B base model is not downloaded.** Only `config.json` was fetched, to check the parameter
  arithmetic. Session 14's first `mlx_lm.lora` will pull ~8 GB.
- **Confirm the parameter count from mlx-lm itself.** The 14.68 M here is computed from the config;
  mlx-lm prints its own trainable-parameter line at the start of training, which is the final word.
- **Not deployed, and shouldn't be.** No app behaviour changed except a route that 404s in
  production. Nothing to `push:db`, nothing to `deploy`.
- The dev server is still running locally with `STAR_RETRIEVE_API=1`; stop it when done.

## Resumption Context

`npm run sync` is untouched and unaffected — nothing in this session writes to `star.db`. The
dataset lives in `lab/lora/data/` (gitignored, ~50 MB); `data/gen-cache.jsonl` is the expensive
1,202-record generation and is worth keeping — delete it only to regenerate from scratch.
`--assemble-only` re-cuts everything from it offline in ~90 s, which is the right way to try
`--raft-p`, a different `--seed`, or a different `--valid-frac`.

To rebuild the dataset from nothing:

```bash
STAR_RETRIEVE_API=1 npm run dev                # another terminal; RAFT distractors need it
cd lab/lora && uv sync
uv run make_dataset.py --limit 20 --out /tmp/ds20      # read the samples first
uv run make_dataset.py                                  # ~52 min, resumable
```

Wanda was reachable for the whole session (`qwen3.8-27b`, 0 retries over 1,202 calls). The
`/api/retrieve` route stays dev-only: if it ever needs to be exercised on the box, that is a
deliberate decision, not a config oversight.
