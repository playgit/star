# Session: Embed pipeline + first full index (roadmap Session 2)

**Date:** 2026-09-18
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`

## Summary

Built the embed pipeline that the rest of the roadmap searches over, and shipped the first vectors.

- **Chunking.** Every session, project and knowledge doc is now cut into context-headed section
  chunks (`src/lib/chunking.ts`), with exactly one card chunk per parent.
- **Reconcile and embed.** `scripts/embed.ts` hash-reconciles the `chunks` table against the source
  rows and embeds only what is new or changed, through Wanda's `qwen3-embedding-4b`, into
  sqlite-vec's `vec_chunks`. It is resumable, a failed batch just stays pending, and a no-change
  run makes no network call.
- **Sync step.** `npm run sync` gained step `[4/5]`. It is gated on `embed --plan`'s `pending=<n>`
  line and degrades to a warning when Wanda is unreachable, so the push still happens.
- **The whole corpus is indexed.** Right now that is 5,767 chunks, 0 failures, and it is
  live on the devserver.
- **Learning layer.** Lab note 01 has its chunking half, `npm run lab:chunks` profiles the corpus,
  and the glossary gained seven terms.

**Verification gate (all PASS):**

- `docs/lab/01-embeddings-and-chunking.md` has all six sections, each half of What & why within
  300–600 words (505 / 523), 10 folded quiz answers and two walkthrough prompts. The README glossary
  gained *chunk, context header, card chunk, reconcile, partition key, metadata column, auxiliary
  column*.
- `npm run lab:chunks` (final corpus): 5,767 chunks. By kind: session 5,491, project 114,
  knowledge 162. 1,275 cards = 1,117 + 114 + 44. 178 extra parts; the longest chunk is 2,996
  chars (< 3,000). The splitLong self-tests and the invariant checks all ✓. The numbers are in the
  note.
- The embed sequence:
  - `--dry-run`: "5,579 new … Would embed 5,579" in 0.5 s, and it wrote 0 rows.
  - `--limit 50`: 50 in 2 s, then "Index: 50 vectors = 50 embedded chunks".
  - Full run: `Embedded: 5,529, failed: 0 (2m 15s)` over 173 requests at ~41 chunks/s, then
    `Index: 5,579 vectors = 5,579 embedded chunks; 0 pending.`
  - Again: `Nothing to embed.` in 0.5 s.

  Counts: `vec_chunks` 5,579 = embedded 5,579 = `chunks` 5,579 = `chunks_fts` 5,579. Meta holds
  `embed_model=qwen3-embedding-4b`, `vec_dims=2560`, `last_embed`, and `embed_sections`. Vectors are
  2,560-d with ‖v‖ = 1.000000, metadata matches `chunks` row for row, and a self-KNN returns
  distance 0.
- Knowledge edit: one line in `knowledge/projects/marvin-base.md` "Open threads", then
  `knowledge:sync && embed --plan` printed `0 new, 1 changed … pending=1`. While it was pending the
  vector was already gone (5,578 = 5,578). Embedding it took 1 request. I **reverted the edit**
  (the brief is Claude-authored content), synced, and planned again (`pending=1`); embedding it
  restored 5,579 = 5,579, and `knowledge/` is clean.
- Read-only check: `.backup` → `journal_mode=DELETE` → `chmod a-w` → `STAR_READONLY=1` `getDb()`
  printed `true { n: 5579 } hasVecIndex: true`, and a KNN on the write-protected copy worked.
- `npm run sync`:
  - The first run was not no-change: 29 new sessions were on disk. It ingested them, started LM
    Studio and enriched all 29, then `[4/5] 185 chunk(s) need embedding` → `Embedded: 185, failed: 0
    (6s)`, pushed, unloaded the model and stopped the server.
  - A second run also found a brand-new session (transmeet-server, written by another session
    while this ran) and embedded its chunks.
  - The third run was the gate's no-change run: `[2/5] Nothing to enrich - skipping LM Studio
    entirely.`, then `[4/5] Nothing to embed - skipping Wanda.`, then the push and `Container
    star-web-1 Started`, exit 0.
- Box: `docker logs star-web-1` shows clean restarts and 0 "sqlite-vec not loaded" lines, even
  after hits to DB-backed pages (`/`, `/search?q=diarization`, `/projects/nexusos`: all 200).
  `/api/copilot/config` answers 200 `{"enabled":true,"model":"chat"}`. Inside the container, on
  the read-only DB: `vec_version v0.1.9`, `vec_chunks 5,767 = chunks 5,767 = embedded 5,767`,
  `journal_mode delete`, meta `qwen3-embedding-4b` / `2560`, and a KNN works.
- `npx tsc --noEmit && npm run lint`: clean.

**Beyond the gate** (on a scratch copy of the DB):

- `--rebuild` at the same width: "kept every vector; 5,579 restored".
- `EMBED_DIMS=1024` without `--rebuild`: refused, exit 1. With `--rebuild`: kept and truncated
  2560 → 1024; stored ‖v‖ = 1.000000 and KNN still works.
- `EMBED_MODEL=nomic`: refused.
- `EMBED_SECTIONS=card,summary`: 3,119 removed; unset again, 3,119 new. A typo is refused.
- Unresolvable host: `fetch failed (ENOTFOUND)` plus the VPN hint, exit 1. A bad key: 401 plus the
  key hint.
- `repairIndex`: 1 planted orphan vector removed and 2 hollow chunks re-queued.
- Sync step 4, run in isolation against the scratch DB:
  - Wanda unreachable → WARN, push, nudge.
  - `--plan` refusal → WARN with the indented error, push, nudge.
  - HTTP 401 → WARN "(bad key?)".
  - No key → `X`, exit 1.

## Changes

- `src/lib/chunking.ts`: new, pure.
  - `ChunkSpec`, `MAX_CHUNK_CHARS = 3000` (the whole text, header included), `SESSION_SECTIONS`,
    `parseSectionFilter` (`EMBED_SECTIONS`; a typo throws).
  - `textHash` (sha256), `tokenEstimate` (chars/4), `stripHeader`.
  - `splitLong`: blank lines → line breaks → sentence ends → hard cut, aiming for even parts.
  - `leadText`: the summary's first ~300 chars, the card fallback when a session has no headline.
  - `sessionChunks` (card/summary/decisions/next/changes), `projectChunks` (card),
    `knowledgeChunks` (intro + one per `## `; a repeated heading gets a suffix; the first section
    is the card).
  - Headers collapse "Name (slug)" to "Name" when they are the same word.
- `scripts/lib/chunk-source.ts`: new. `loadChunkSpecs(db, {kind?, ref?}, sections)` builds the
  desired chunks from sessions (joined to projects), projects and knowledge (`project_id` via
  `project_slug`). It is shared by `embed.ts` and `lab:chunks`.
- `scripts/embed.ts`: new, `npm run embed`.
  - Flags: `--plan | --dry-run | --limit N | --kind K [--ref ID] | --force | --rebuild`. Unknown
    args are refused.
  - Checks: exits 1 if `!vecAvailable()`, or if `meta.embed_model` or the width in `vec_chunks`'
    DDL doesn't match the config. An *empty* table at the wrong width is recreated.
  - `--rebuild` keeps vectors when it can (Matryoshka truncation) and otherwise re-queues everything.
  - `planReconcile` is pure. `applyReconcile` (new / changed / unchanged / vanished, one
    transaction) drops the vectors of changed and removed chunks, applies date-only changes in
    place, and rebuilds `chunks_fts` whenever rows changed or its count drifted.
  - `repairIndex` removes orphan vectors and re-queues embedded chunks that have no vector.
  - `--plan` prints `endpoint=` and then `pending=`.
  - The run: a serial ping (401/404/VPN hints, native width), then batches of ≤32 capped at ~40k
    estimated tokens, `pool(…, 2)`, and `withRetry` with 4 attempts; a timed-out batch is split in
    two once.
  - Per vector: length check, a degenerate-vector guard, `truncateAndNormalise` below the native
    width, and re-normalising when |‖v‖−1| > 1e-3.
  - Per batch, one transaction that marks a chunk embedded only if its `text_hash` still matches,
    then DELETE+INSERT of the vector with BigInt ids and `project_id ?? 0`.
  - Progress lines with rate and eta; `meta.embed_model/vec_dims/embed_sections/last_embed`; the
    count sanity line. Exit 0 even with failed batches.
- `scripts/lab/chunk-stats.ts`: new, `npm run lab:chunks`, offline and read-only. It prints:
  - counts per kind and section;
  - a histogram;
  - the 10 longest chunks;
  - the sessions with the most chunks;
  - storage maths.

  It also runs the splitLong self-tests and the invariant checks, and exits non-zero on failure.
- `scripts/sync-data.sh`: now `[n/5]`, with step 4 = embed. The header comment explains the Wanda
  degradation.
  - `embed_key()` resolves env, then `.env.local` via `util.parseEnv`, with `EMBED_API_KEY` before
    `COPILOT_API_KEY`. `plan_pending()` reads the `pending=` line.
  - The gate reads `pending=` and `endpoint=` from `embed --plan`. It then curls `/models` with the
    key sent through `-H @-`:
    - 200 → embed, then re-plan to count leftovers;
    - 000 → WARN "(VPN?)";
    - any other code → WARN "(bad key?)";
    - a failed `--plan` → WARN plus its output.

    None of these block the push; a missing key exits 1.
  - `EMBED_RAN` (for later steps), `EMBED_BEHIND`, and a closing nudge. The LM Studio teardown is
    untouched.
- `package.json`: `embed`, `embed:plan`, `lab:chunks`, and `knowledge:push` = `knowledge:sync &&
  embed && push:db`.
- `src/lib/db.ts`: the `createVecTable` doc now says metadata can't be NULL (project_id 0).
  Comment only.
- `docs/lab/01-embeddings-and-chunking.md`: the chunking half.
  - What & why: why chunk, context headers, the card chunk, splitting, the hash reconcile, size
    maths.
  - Predict 4–5 and Try 4–6.
  - Quiz 6–10, answers folded.
  - Read: Anthropic's Contextual Retrieval.
  - A second walkthrough prompt.
- `docs/lab/README.md`: note 01 marked ✓, the `lab:chunks` command, and seven glossary entries.
- `CLAUDE.md`:
  - Commands: `embed`, `lab:chunks`, the new `knowledge:push`, and the five-step `sync`.
  - A third "smarter than the raw chain" bullet, for the Wanda gate.
  - Architecture: now includes `embed.ts`.
  - New gotchas: embed comes last in the pipeline; the `--plan` contract; `EMBED_SECTIONS` changes
    the index; `--rebuild` semantics; vec0 NULL metadata → 0; the DB is ~110 MB.
- `README.md`: embed and lab commands in Usage, `embed.ts` in "How it works", and `npm run sync`
  plus the ~110 MB size in Deployment.
- `.planning/embeddings-graph-lora/PLAN.md`: the status line, §1 "Verified in Session 2" facts, and
  in §2 the measured sizes and the chunking as built.
- `.planning/embeddings-graph-lora/TRACKER.md`: row 2 ✅ and the Session 2 log.
- `.planning/sessions/2026-09-18-embed-pipeline-first-index.md`: this file.
- Not in git: `data/star.db` now holds 5,767 chunks and their vectors (12 MB → ~110 MB). It
  has been pushed to the devserver.

## Decisions & Rationale

- **`--plan` reconciles (writes, no network); `--dry-run` writes nothing.** The sync gate needs
  removals and changed-chunk vector drops applied even when nothing is pending. Otherwise a deleted
  session's chunks would linger in the shipped index until the next embed. A dry run that wrote
  would surprise.
- **`--plan` also prints `endpoint=`**, and `sync-data.sh` takes `EMBED_BASE` from it instead of
  `node -p` on `portfolio.json`. One resolution path (`getEmbedConfig`, including `EMBED_URL` and
  `.env.local`), so bash and TypeScript can't drift. The key is still resolved in bash via
  `util.parseEnv`, as the prompt specified, and sent via `curl -H @-` so it never appears in `ps`.
- **Sync step 4 never blocks the push except for a missing key.** The prompt's `2>/dev/null` form
  would have aborted the whole sync under `set -e`/`pipefail` when `--plan` refused, with its
  error hidden. Now a refusal, an unreachable Wanda, a non-200 or a failed embed all WARN, push,
  and leave a closing nudge naming the reason. The plan asks for "sync warns and continues".
- **vec0 metadata can't be NULL** (verified: "Expected integer … received NULL"). So `project_id`
  is 0 in `vec_chunks` for project-less knowledge docs, and stays NULL in `chunks`. 0 can't
  collide with a real project, because rowids start at 1.
- **The cap covers the whole chunk text, header included**, so "max chars < 3,000" is literally
  true.
- **A `\n` level between `\n\n` and `. `**: decisions are usually single-newline bullet lists,
  which sentence-splitting would cut mid-item.
- **Parts aim at even sizes**: a small tail makes a weak, noisy vector.
- **The card fallback is `leadText` (~300 chars), not the first sentence.** The two headline-less
  sessions open with "Session N of the X roadmap.", which says nothing about the work.
- **FTS is rebuilt inside the reconcile transaction** whenever chunk rows change, not at the end of
  the embed run. Only the reconcile changes chunk text; embedding touches only `embedded_at`.
- **`repairIndex()` self-heal and the `text_hash` guard on store.** They keep "vectors = embedded
  chunks" true even after a hand edit, a recreated table or a concurrent reconcile. The gate's
  count check then holds by construction.
- **`--force` re-embeds in place** (batch by batch, DELETE+INSERT) rather than resetting everything
  up front. `--force --limit 10` can't strand thousands of chunks without vectors, which is enrich's
  `--force` semantics.
- **The ping uses `withRetry` (3 attempts, 15 s)**, so one transient 5xx doesn't fail a run, while
  401/404 are still fatal at once.
- **Changes chunks keep the first 40 entries** (65–69 extra parts, ~1 %) and `MAX_CHUNK_CHARS`
  stays at 3,000: p50 is ~1,100 chars (~280 tokens) and the splits are rare. `lab:chunks` showed
  nothing to tune.
- **The knowledge edit was reverted** after the gate: briefs are `/build-knowledge` output, not a
  scratchpad.
- **The first sync ran for real** (29 new sessions: LM Studio load, enrich, embed, push) rather than
  skipping ingest to fake a no-change run. That exercised step 4's pending path end to end; the
  no-change run came after.

## Remaining Work

- **Session 3: Hybrid search** (next, `/model opus`, `/effort max`): `src/lib/search.ts` (BM25 +
  KNN + RRF), the `ftsQuery` OR fallback, `scripts/search.ts`, `/search` modes with provenance
  badges, and `docs/lab/02`.
- Carry into Session 3:
  - `vec_chunks.project_id = 0` means "no project".
  - `chunks_fts` rowid = `chunks.id`, and it is rebuilt by the reconcile.
  - `stripHeader()` gives snippet bodies.
  - The KNN partition filter is `AND kind = ?`, one KNN per kind.
  - Query vectors must use `meta.vec_dims` (currently 2560).
- **9 of 33 project briefs are stale** (the sync's knowledge nudge: sls-2026, marvin-base,
  transmeet, RISE-interactive, astrolabe-demo, +4). That is `/build-knowledge`, then
  `npm run knowledge:push`, which now re-embeds what changed. It is Kam's call, not a roadmap
  session.
- Optional, out of scope: `push-db.sh` rsyncs to `star.db.new`, which has no basis file on the box,
  so every push uploads the whole ~110 MB. `rsync --copy-dest`, or pushing onto a copy of the live
  file, would make it a delta. `push-db.sh` is frozen by the roadmap, so this is a decision for Kam.
- Study cadence (Kam): note 01's chunking Predict → Try → Quiz before Session 3.

## Resumption Context

Key files to review when picking this up:
- `.planning/embeddings-graph-lora/PLAN.md` (§1 verified facts, §2 vector and retrieval layers),
  `TRACKER.md` (Session 2 log), `prompts/session-3.md`
- `src/lib/chunking.ts`, `scripts/lib/chunk-source.ts`, `scripts/embed.ts`
- `scripts/sync-data.sh` (step 4), `src/lib/db.ts` (`createVecTable`, `hasVecIndex`,
  `rebuildChunksFts`)
- `docs/lab/01-embeddings-and-chunking.md`

Suggested opening prompt for next session:
> "Run `/session` for `.planning/embeddings-graph-lora` (Session 3 — hybrid search). Session 2
> indexed 5,767 chunks into vec_chunks. Remember: project_id 0 = no project in vec_chunks,
> chunks_fts rowid = chunks.id, one KNN per kind partition."
