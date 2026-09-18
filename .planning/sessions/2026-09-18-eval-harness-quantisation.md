# Session: Eval harness + quantisation labs (roadmap S5)

**Date:** 2026-09-18
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`

## Summary

This session gave Star's retrieval a yardstick, and it made three decisions from what it measured.

**The question set.** `eval/questions.jsonl` holds 45 questions across 26 projects, and Kam validated
it after reviewing a table of all 45.
- The expected sessions, projects and knowledge docs were found with plain SQL scans over the raw
  text and then read, never by running the search systems under test.
- 25 questions are paraphrases, 14 use the notes' exact terms and 6 are keywords. Four twin pairs ask
  the same thing both ways.

**The eval.** `npm run eval` (`scripts/eval-retrieval.ts`) scores four systems:
- the old whole-session FTS (`keyword-doc`), BM25 over chunks, vector KNN, and the hybrid RRF search
  that `/search` and the copilot run;
- on hit@5/@10, recall@5/@10 and MRR, in two scopes (all kinds, and sessions only);
- with paired bootstrap intervals, tag breakdowns, a similar-items sub-eval, and `--compare` deltas
  across runs.

Question vectors are cached, so tuning runs offline in seconds.

**What it found.**
- Hybrid doubles the old search: recall@10 is 0.88 against 0.44, +0.44 [+0.31, +0.57].
- Hybrid ties pure semantic on this set.
- Vector-leaning fusion lifts the top 5 slightly, at the edge of the noise.
- Two labs over in-memory scratch copies of the index measured precision and width:
  - `lab:quant`: int8 keeps 99.8% of float32's top 10 at 20 MB, where float32 takes 80 MB.
  - `lab:mrl`: 1024 dims keep 88% at 32 MB.
  - vec0 `chunk_size=256` saves 20 MB with no loss.

**The decisions.** `EMBED_DIMS` stays 2,560 float32, fusion stays k = 60, 1:1 weights, depth 60, and
every chunk section stays embedded. The learning note `docs/lab/05-eval-and-quantization.md` records
the tables and the reasoning.

## Changes

- `eval/questions.jsonl`: 45 validated questions, each listing its expected items.
  - Sessions carry both their id and their file, relative to the scan root or `git://…`.
  - Projects and knowledge docs are listed by slug. Each question has tags, and a note where one
    helps.
- `eval/questions.example.jsonl`: the documented format (`#` comment lines) with three worked
  examples.
- `eval/results/2026-09-18{,-rrf10,-no-changes,-dims1024}.json`: the baseline, and three comparison
  runs.
  - `-no-changes` and `-dims1024` were run on scratch DB copies.
  - Each file has one question per line: every ranked list and score, the meta (commit, params,
    index, question-set sha), the summary, the tag tables, the paired intervals and the similar
    sub-eval.
- `scripts/lib/eval-set.ts` (new):
  - `loadQuestionSet` resolves sessions by file before id, and warns when an id has drifted;
  - `questionVectors` caches question embeddings in `eval/.cache/embeddings.json`, keyed by model +
    `queryText`, at the native width;
  - `scoreRanking` / `meanScores` compute the metrics, and `vecTableDims` reads the index width.
- `scripts/eval-retrieval.ts` (new), `npm run eval`:
  - the four systems in two scopes, a degraded search fails the run, and questions are cut to the
    index width;
  - reporting: tag tables, `bootstrap` (seeded mulberry32, 2,000 resamples), the paired table against
    hybrid and the similar sub-eval (card and centroid);
  - `compare()` prints deltas, paired intervals and per-question moves;
  - flags: `--systems`, `--k`, `--rrf-k`, `--weights`, `--depth`, `--strategy`, `--label`,
    `--compare`, `--questions`, `--only`, `--no-save` and `--verbose`.
- `scripts/lib/vec-lab.ts` (new): the scratch-table plumbing for the labs.
  - `loadChunkVectors`, and `nonVectorBytes` (from `dbstat`);
  - `buildScratchTable({name, column, expr, blob, vecOf, options})` builds an in-memory vec0 with
    kind partitions; `scratchKnn` queries it;
  - `parentsOf`, plus formatting helpers.
- `scripts/lab/quantization.ts` (new), `npm run lab:quant`:
  - precisions: float32; int8 scaled per vector; int8 with the `'unit'` range; binary;
  - float32 at `chunk_size=256`; binary → float32 rescores at 40/100/200 candidates, and a binary →
    int8 rescore at 100;
  - for each: same-top-10 overlap, eval recall/MRR, bytes, measured index and DB size, ms per query.
- `scripts/lab/mrl-truncation.ts` (new), `npm run lab:mrl`:
  - widths 2560 / 1024 / 512 / 256 / 128;
  - for each: overlap, eval recall/MRR, Δcos drift, a Similar-block check on 200 session cards (the
    share of neighbours kept, and the median nearest cosine), size and ms per query.
- `src/lib/search.ts`:
  - `SearchOpts.weights` (per-list RRF weights) and `SearchOpts.queryVector` (a precomputed query
    embedding, so no `embedQuery`);
  - `rrfFuse(lists, k, weights = {})`, where each list's score is `w / (k + rank)`.

  Both default to exactly the old behaviour.
- `src/lib/llm/embed.ts`: `queryText(q, instruct)` is the instruct-wrapped query text. `embedQuery`
  uses it, and so does the eval's cache.
- `scripts/embed.ts`: records `meta.embed_sections` right after the reconcile, for unscoped and
  session-only runs. A run that only drops a section used to return at "Nothing to embed." before
  recording it.
- `package.json`: the `eval`, `lab:quant` and `lab:mrl` scripts.
- `.gitignore`: `eval/.cache/`.
- `docs/lab/05-eval-and-quantization.md` (new): the six-section note.
  - What & why: the metrics, how the set was built, the scopes and intervals, int8/binary/MRL, three
    results tables, and the decision.
  - Predict 3, Try 5 (the scratch-copy recipes), Quiz 6, Read (BEIR/MTEB, MRL, sqlite-vec guides,
    the HF quantisation post), and a walkthrough prompt.
- `docs/lab/README.md`: the index row for 05, the lab commands, the offline and scratch-copy notes,
  and 9 glossary terms.
- `CLAUDE.md`: the eval and lab commands, a line on the architecture decision, and two gotchas: keep
  the eval honest, and build what-if indexes on scratch copies.
- `README.md`: the eval and lab commands.
- `.planning/embeddings-graph-lora/PLAN.md`: the status line, the Session 5 facts (§1), what was built
  in Session 5 (§2), and the §3 rows "Vector storage precision" (the decision) and "Fusion
  parameters" (new).
- `.planning/embeddings-graph-lora/TRACKER.md`: row 5 ✅, the validation item ticked, three new open
  items (fusion candidate, `chunk_size`, "what is X" crowding) and the session log.

## Decisions & Rationale

- **`EMBED_DIMS` stays at 2,560 float32**, not 1,024.
  - At 1,024 the eval ties: hybrid recall@10 moves +0.02 [0.00, +0.06], so nothing is gained.
  - The chunk level does change: 12% of the top 10, and 14% of the Similar block's neighbours.
  - Cosines inflate (+0.013), which breaks the calibration the Similar tooltips quote.
  - The container would need `EMBED_DIMS` kept in step, or its queries would fall back to keyword
    search.
  - The 48 MB saved doesn't matter at 105 MB.
  - If size ever does matter, int8 at full width (0.998 at 20 MB) and vec0 `chunk_size=256` (−20 MB,
    lossless) are both better levers than truncation.
- **Fusion stays at k = 60, 1:1, depth 60.** rrf-k 10 or weights 1,3 look better at the top (recall@5
  +0.07 [+0.00, +0.14]), but:
  - the interval touches 0 on 45 questions;
  - the set is 25/45 paraphrases, which favours vectors;
  - note 02's worked numbers (1/61, 2/61) assume k = 60.

  Session 12 re-tests it with a graph list.
- **`EMBED_SECTIONS` stays unset.** Dropping `changes` (−1,142 chunks, −10 MB) moved nothing beyond
  noise, and q19 lost its only hit.
- **Two scopes instead of one table.** `keyword-doc` can only return sessions, so an all-kinds table
  alone would overstate hybrid's win. The sessions-only table is the fair fight: 0.90 against 0.55.
- **Expected sets were found without the systems under test.** Using `search.ts` to find them would
  make the eval circular. This was done with SQL `LIKE` scans, and every candidate session was read.
- **The what-ifs ran on `sqlite3 .backup` copies** through `STAR_DB_PATH`. `EMBED_SECTIONS` would
  delete real vectors, and `embed --rebuild` would narrow the real table. On a copy, both are offline
  and disposable.

## Remaining Work

- Session 6 (Atlas) is next; its prompt is below.
- Open items for Kam's call, all in TRACKER:
  - the vector-leaning fusion candidate (Session 12 re-tests it);
  - vec0 `chunk_size=256` (−20 MB, lossless: one DDL change, `embed --rebuild`, `push:db`);
  - "what is X" questions crowding a project out behind its sessions on `/search` (q41).
- Study cadence: note 05's Predict → Try → Quiz before Session 6.

## Resumption Context

Key files to review when picking this up:
- `docs/lab/05-eval-and-quantization.md`: the numbers and the decisions.
- `scripts/eval-retrieval.ts` and `scripts/lib/eval-set.ts`: the harness.
- `eval/questions.jsonl`: the set. Edit a question, then re-run `npm run eval`.
- `.planning/embeddings-graph-lora/TRACKER.md`: the Session 5 log and the open items.

Suggested opening prompt for next session:
> "Run /session to start Session 6 (Atlas) of the embeddings roadmap. Session 5 kept 2,560-d float32
> vectors, so the atlas uses the card vectors as they are. `npm run eval` is the regression check if
> anything touches search."
