---
model: opus
effort: max
rationale: "drafting good questions and reading the numbers is judgement; the gate is only that the numbers look sane"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort max` (autopilot applies it automatically).

---

# Session 5 of 15 — Eval harness + quantisation labs

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 5"; `TRACKER.md` — confirm Session 4 is ✅, mark row 5 🟡; note the open item "Kam validates the question set".
2. `CLAUDE.md`; `src/lib/search.ts`, `src/lib/llm/embed.ts`, `src/lib/db.ts`, `scripts/lab/cosine-by-hand.ts` (lab conventions), `docs/lab/01`, `docs/lab/02`.

## Objective

Give every retrieval choice a number: a validated question set, a scorer that compares keyword / semantic / hybrid, and the storage-precision experiments (int8, binary, Matryoshka truncation) that decide `EMBED_DIMS`.

## Do

1. **Question set.** `eval/questions.example.jsonl` — 3 documented examples. `eval/questions.jsonl` — draft ~40 candidates **from the data** (query `sessions`/`projects`/`knowledge` for distinctive facts; spread across ≥ 15 projects; what/why/when/which/how forms; some phrased colloquially, some with the exact term, some asking for a project or a knowledge doc rather than a session). Format per line:
   `{"id":"q07","q":"how did I get speaker diarization working","expect":{"sessions":[412,415],"session_files":["<project>/.planning/sessions/2026-05-02-….md"],"projects":["parakeet-diarized"],"knowledge":["project-parakeet-diarized"]},"tags":["how","speech"]}`
   (`session_files` keeps the set valid if ids change; a question may expect any subset of the three kinds.) Then **stop and have Kam validate/edit** (interactive: ask with `AskUserQuestion` whether to review now or accept the draft; headless: mark the file header `# DRAFT — not yet validated` and continue).
2. **`scripts/eval-retrieval.ts`** (`npm run eval`): systems `keyword-doc` (today's `searchSessions`, sessions only), `keyword-chunk`, `semantic`, `hybrid` (via `search()`); per question the top-10 parents as `(kind, id)`; metrics hit@5, hit@10, recall@5, recall@10, MRR (a question counts a hit when any expected item of any kind appears); flags `--systems`, `--k`, `--rrf-k 60`, `--weights 1,1`, `--depth 60`, `--strategy card|centroid` (a `similar` sub-eval: does each expected session's card find its siblings?), `--label`, `--compare eval/results/prev.json` (deltas); table to stdout + per-question rows to `eval/results/<date>[-label].json`; question vectors cached in `eval/.cache/embeddings.json` (gitignored) so fusion tuning needs no Wanda.
3. **Labs** (`scripts/lab/`, in-memory scratch `vec0` tables — never the shipped one):
   - `quantization.ts` (`npm run lab:quant`): copy vectors into `float[2560]`, `int8[2560]` (`vec_int8` after max-abs scaling) and `bit[2560]` (`vec_quantize_binary`) tables + the coarse-binary-then-float-rescore pattern; recall@10 vs the float ground truth over the eval questions; bytes/row and projected DB size for each.
   - `mrl-truncation.ts` (`npm run lab:mrl`): `truncateAndNormalise` to 1024/512/256 (query and docs); recall@10 vs full; DB-size projection.
4. **Tune and decide.** Try `rrf-k` (30/60/100), weights, `EMBED_SECTIONS` without `changes`, `depth`; record the table. **Decide `EMBED_DIMS`** (keep 2560, or truncate) from recall vs size; if changed: set `EMBED_DIMS`/`embeddings.dims`, `npm run embed -- --rebuild`, `npm run push:db`. Record the decision in `PLAN.md` §3 (edit the "Vector storage precision" row) and in `docs/lab/05-eval-and-quantization.md` (what recall@k/MRR mean, how the set was built, results tables, what quantisation does and costs, the decision and why).

## Boundaries

No UI, no graph, no atlas. Don't change `search.ts` semantics beyond what the flags expose. Don't edit questions after results are recorded without re-running.

## Learning note (part of the gate)

`docs/lab/05-eval-and-quantization.md` in the `PLAN.md` §4 template: **What & why** (what recall@k/MRR measure and miss, how the question set was built and why whole-item expectations, what int8/binary/MRL do to a vector and what they cost, the decision taken) · **Predict** (before running: "which system wins recall@10, by how much?", "how much recall does binary quantisation lose?") · **Try** (`npm run eval -- --rrf-k 10` vs `200`; `--weights 2,1`; `EMBED_SECTIONS` without `changes`; `lab:mrl` at 256) · **Quiz** · **Read** (an MTEB/BEIR overview; the Matryoshka Representation Learning paper; sqlite-vec binary-quantisation guide) · **Walk me through it** (`scripts/eval-retrieval.ts`, `scripts/lab/quantization.ts`, `scripts/lab/mrl-truncation.ts`). Glossary: *recall@k, MRR, hit@k, int8/binary quantisation, rescoring*.

## Verification gate

- `docs/lab/05-*.md` has all six template sections; glossary updated.
- `npm run eval` prints the 4-system table and writes `eval/results/<date>.json`; `--compare` shows deltas against a second run with different `--rrf-k`.
- `npm run lab:quant` and `npm run lab:mrl` each finish < 1 min and print recall + size tables.
- `hybrid` ≥ `keyword-doc` on recall@10 (if not, the note explains why and what was tried).
- The `EMBED_DIMS` decision is recorded in PLAN.md §3 and the note; if changed, `SELECT value FROM meta WHERE key='vec_dims'` reflects it and the devserver was re-pushed.
- `npx tsc --noEmit && npm run lint` clean.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 5 → ✅ + log entry (state whether the question set is validated or still a draft); one commit.
3. Output `prompts/session-6.md` (without frontmatter; mention `/model opus` `/effort max`).
