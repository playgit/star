# Session: Embeddings foundations + canary deploy (roadmap Session 1)

**Date:** 2026-09-18
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`

## Summary

Landed the plumbing that the embeddings / hybrid-search / graph / LoRA roadmap builds on, proved it
end to end on the laptop and in the container, and did so before a single real vector exists.

- **Shared client.** A single OpenAI-compatible client (`src/lib/llm/client.ts`) is factored out
  of `scripts/enrich.ts`. Old and new enrich send byte-identical requests.
- **Embeddings config and entry points.** `src/lib/llm/config.ts` falls back to the copilot's
  Wanda URL and key, so the container needs only `EMBED_MODEL`. `src/lib/llm/embed.ts` provides
  `embedDocuments` / `embedQuery` with the instruct prefix, an LRU cache, an 8 s timeout and
  Matryoshka truncation.
- **sqlite-vec 0.1.9 in every connection.** It is loaded on every connection, read-only included,
  with `chunks`, `chunks_fts` and `vec_chunks` (vec0, `kind` as a text partition key) created by
  `initSchema`. `vecAvailable()` / `hasVecIndex()` let pages degrade.
- **Packaging.** The Next standalone bundle and the Docker image ship the platform binary, and the
  Dockerfile smoke-tests it.
- **Learning layer.** `npm run lab:cosine` and the first two lab notes are started.
- **Canary.** The build deployed to the devserver and serves cleanly.

**Verification gate (all PASS):**

- `npx tsc --noEmit && npm run lint`: clean.
- `docs/lab/README.md` exists. `docs/lab/01-embeddings-and-chunking.md` has all six template
  sections: What & why at 571 words, 5 folded quiz answers. Its walkthrough prompt names only files
  from this session.
- `npm run enrich` (LM Studio started on :1235):

  ```
  Warming up google/gemma-4-26b-a4b-qat (not-loaded)…
  Model ready after 20s.
  Sessions to enrich: 0 (of 0 pending)
  Projects to enrich: 0
  FTS rebuilt. Done.
  ```

  The model was unloaded and the server stopped afterwards.
- `node -e "…sqliteVec.load(db)…vec_version()"` prints `v0.1.9`.
- `npm run build && ls .next/standalone/node_modules | grep sqlite-vec` lists `sqlite-vec` and
  `sqlite-vec-darwin-arm64`.
- `npm run lab:cosine`:
  - vectors are 2560 dims with ‖v‖ from 1.000000 to 1.000000;
  - by hand vs `vec_distance_cosine` differ by at most 7.3e-7;
  - the closest pair is A1–A2 (0.939), the near-duplicates;
  - the instruct prefix widens the query margin from 0.128 to 0.267.
- `npm run deploy`:
  - the lockfile preflight passes;
  - the box's build stage prints `sqlite-vec v0.1.9` and the `test -f` for
    `sqlite-vec-linux-x64/vec0.so` passes;
  - `OK Deployed`.

  On the box, `docker logs star-web-1 --tail 50` has no sqlite-vec warning. `/`, `/search`,
  `/projects` and `/tech` all return 200 through the gateway. In-container, `vec_version` reads
  `v0.1.9` on the read-only DB (no `vec_chunks` yet, as expected), and `EMBED_MODEL` is set. A
  copilot SSE turn works (`get_stats` tool call, `done`).

## Changes

- `src/lib/llm/client.ts`: new. The shared OpenAI-compatible HTTP client:
  - `Endpoint {baseUrl, model, apiKey?, label?}`;
  - `postJson` (Bearer auth, optional `AbortSignal.timeout` combined with the caller's signal);
  - `LlmHttpError {status, fatal, timedOut}` (fatal = 4xx except 408/429);
  - `withRetry`, with enrich's `min(2000·2^(n-1), 15000)` curve exported as `backoffMs`;
  - `pool(items, concurrency, worker)`, `chatOnce(ep, system, user, maxTokens, {temperature,
    attempts, disableThinking})`, `parseJsonReply`, `tidyError`, `stripThink`, `sleep`;
  - `anySignal`, moved from the copilot;
  - `embedBatch`, which re-sorts replies by `index` and asserts the count and equal lengths.
- `src/lib/llm/config.ts`: new.
  - `getEmbedConfig()` is cached. Precedence: `EMBED_URL` → `embeddings.baseUrl` →
    `COPILOT_LLM_URL` → `copilot.baseUrl`; `EMBED_MODEL` → `embeddings.model` →
    `qwen3-embedding-4b`; `EMBED_API_KEY` → `COPILOT_API_KEY` → `embeddings.apiKey`. It also
    resolves `EMBED_DIMS` / `EMBED_BATCH` / `EMBED_CONCURRENCY` / `EMBED_TIMEOUT_MS` /
    `EMBED_QUERY_TIMEOUT_MS` / `EMBED_QUERY_INSTRUCT`.
  - `getChatEndpoint()` returns the copilot's endpoint.
  - Constants: `DEFAULT_EMBED_MODEL`, `DEFAULT_EMBED_DIMS`, `DEFAULT_QUERY_INSTRUCT`.
- `src/lib/llm/embed.ts`: new. Runtime-safe embeddings:
  - `embedEnabled`;
  - `embedDocuments` (raw text, batched through `pool` + `withRetry`);
  - `embedQuery` (`Instruct: …\nQuery: …`, one attempt, `queryTimeoutMs`, a 256-entry LRU keyed
    `model|dims|q`, throws `EmbedUnavailableError`);
  - `truncateAndNormalise` (MRL);
  - `toBlob`, and `fromBlob`, which copies through a little-endian DataView and never aliases the
    Buffer pool.
- `scripts/lib/env.ts`: new. `loadLocalEnv()` = `process.loadEnvFile(".env.local")` when present
  (verified that real env wins). For scripts only.
- `src/lib/md-sections.ts`: new. A generic `splitSections(body) → {heading|null, content}[]`,
  moved out of the copilot's help loader.
- `src/lib/copilot/help.ts`: builds `HelpChunk`s via `helpChunks()` over the shared
  `splitSections`. Behaviour is unchanged (the preamble is titled after the doc; a bare heading is
  its own content).
- `src/lib/copilot/llm.ts`: imports `anySignal` / `stripThink` from the client (re-exports
  `stripThink`); the local copies were removed.
- `scripts/enrich.ts`: now uses the shared client (`chatOnce`, `pool`, `parseJsonReply`,
  `backoffMs`, `sleep`).
  - The endpoint is built per call via `lmStudio()`, because `MODEL` is only settled once
    `pickModel()` has run.
  - `modelStates`, `pickModel`, `warmUp`, the prompts, the `ENRICH_*` env and the 2× retry are
    unchanged.
- `src/lib/db.ts`:
  - `loadVec` runs on every connection, with `[db] sqlite-vec not loaded (…) — semantic search
    disabled` on failure.
  - New exports: `vecAvailable()`; `hasVecIndex()` (the table exists and has ≥ 1 row, memoised on
    the DB + WAL mtimes); `VEC_DIMS_DEFAULT`; `createVecTable(conn, dims)` (the partition-key
    vec0 DDL); `rebuildChunksFts`.
  - `initSchema` adds `chunks` with 3 indexes, `chunks_fts`, and `vec_chunks` at the configured
    dims.
- `next.config.ts`: `serverExternalPackages` gains `sqlite-vec`, and
  `outputFileTracingIncludes["/**/*"] = ["./node_modules/sqlite-vec-*/**"]` (commented).
- `Dockerfile`: after the build stage's `npm run build`, a smoke line loads sqlite-vec, prints
  `vec_version()`, and runs `test -f` on the traced `sqlite-vec-linux-$(arch)/vec0.so`.
- `docker-compose.yml`: `EMBED_MODEL=qwen3-embedding-4b`, with a comment that URL and key fall back
  to the copilot's.
- `config/portfolio.json`: new `embeddings` block (Wanda URL, `qwen3-embedding-4b`, 2560 dims,
  batch 32, concurrency 2, 180 s timeout).
- `package.json`: adds `sqlite-vec@^0.1.9` and the `lab:cosine` script.
- `package-lock.json`: adds sqlite-vec plus its 5 platform packages, regenerated in `node:22-slim`
  (npm 11) because the mac install had pruned `@emnapi/*`.
- `scripts/lab/cosine-by-hand.ts`: new. `npm run lab:cosine` prints:
  - the six sentences and their width and ‖v‖;
  - the cosine matrix by hand and via `vec_distance_cosine`;
  - raw vs instruct query rankings with a relevant-vs-irrelevant margin.

  It then checks width, unit length, agreement within 1e-5 and the near-duplicates pair, exits
  non-zero on any failure, and doubles as the Wanda smoke test.
- `docs/lab/README.md`: new. The notes index (01 plus the planned 02–09), lab commands, "How to
  study" (the cadence and the six-section template), and the seeded glossary.
- `docs/lab/01-embeddings-and-chunking.md`: new. The embeddings half in the six-section template,
  with the chunking half stubbed for Session 2.
- `CLAUDE.md`: adds `lab:cosine`, a "Shared LLM plumbing" paragraph, and these gotchas:
  - sqlite-vec loads per connection;
  - vec0 needs BigInt integers;
  - never `VACUUM` / `.dump` star.db with the sqlite3 CLI;
  - vec0 preallocates 10 MB blocks;
  - tsx doesn't load `.env.local`;
  - the lockfile gotcha recurred;
  - how sqlite-vec gets into the image (ESM-only trace);
  - container embeddings.
- `README.md`: adds the stack line, the `lab:cosine` command, and the `embeddings` config.
- `.planning/embeddings-graph-lora/`: the roadmap, first committed here.
  - PLAN.md: the status line, the §1 "sqlite-vec facts verified in Session 1", and the §2
    `hasVecIndex` semantics plus the revised size estimate (~90 MB).
  - TRACKER.md: row 1 ✅, the session log, and open items.
- `.planning/sessions/2026-09-18-embeddings-foundations-canary.md`: this file.

## Decisions & Rationale

- **The text partition key works, so the planned DDL stands** (`kind TEXT PARTITION KEY`).
  Verified in a scratch DB with KNN `AND kind = ?`, metadata filters and a >12-char `+section`,
  so the metadata-column fallback wasn't needed.
- **`hasVecIndex()` means "exists and non-empty"**, not just "exists". The laptop DB gets an
  empty `vec_chunks` from `initSchema` well before Session 2 fills it. With this definition,
  search and similar-items degrade with a notice instead of silently returning nothing.
- **`vec_chunks` is created at `getEmbedConfig().dims`**, per the plan's "dims from config at
  creation". The alternative, a hard-coded 2560, would mis-size a fresh DB when `EMBED_DIMS` is
  set. As a result `db.ts` imports `llm/config.ts`. That is not a cycle: config imports only the
  copilot config and client types.
- **`DEFAULT_QUERY_INSTRUCT` lives in `config.ts`** and is re-exported by `embed.ts`, avoiding a
  config↔embed import cycle while keeping it a code constant.
- **`getChatEndpoint()` = the copilot's resolved endpoint** (`getCopilotConfig`). The plan asked
  for the Wanda copilot block by default with env overrides, and this reuses the existing
  precedence instead of inventing new env names.
- **Tracing include as a glob** (`sqlite-vec-*`) rather than listing only the linux packages. A
  mac `npm run build` then also copies `sqlite-vec-darwin-arm64`, which is what lets the gate's
  local `ls` prove the `"/**/*"` key applies.
- **enrich behaviour kept, including a model load on a 0-pending run.** The boundary forbids
  changing enrich's observable behaviour, and `warmUp()` precedes the pending count. So the gate
  run loaded gemma once. It was unloaded and the server stopped afterwards, which is the state it
  was in before. `npm run sync` already skips enrich entirely when nothing is pending.
- **Two commits for this session** (the work in `8a4644d`, then this summary, the tracker and the
  PLAN updates). `deploy.sh` ships HEAD and refuses a dirty tree, and the summary has to record the
  deploy's result.
- **Lockfile regenerated before committing** rather than letting deploy's self-heal make its own
  commit. The first local Docker build had failed at `npm ci` (`Missing: @emnapi/runtime@1.11.3`).

## Remaining Work

- **Session 2: Embed pipeline** (next, `/model opus`, `/effort max`):
  - `src/lib/chunking.ts`, `npm run lab:chunks`;
  - `scripts/embed.ts` with the hash reconcile and the `--plan` gate;
  - the `sync-data.sh` [n/5] step;
  - the first full index plus `push:db`;
  - finishing the chunking half of `docs/lab/01`.
- Carry these into Session 2:
  - bind `chunk_id`, `project_id`, `is_card` and `ref_id` as `BigInt` on vec0 inserts;
  - expect 10 MB blocks per partition (DB → ~90 MB);
  - `LlmHttpError.timedOut` is the "split the batch" signal;
  - use `embedBatch` directly for custom batching.
- Session 11 adds `d3-force`: regenerate the lockfile in `node:22-slim` right after the install
  (tracked as a TRACKER open item).
- Study cadence (Kam): do `docs/lab/01`'s Predict → Try → Quiz before Session 2.
- Optional, not in scope: making `enrich.ts` skip `warmUp()` when nothing is pending would change
  its behaviour. That is a decision for Kam, not a roadmap session.

## Resumption Context

Key files to review when picking this up:
- `.planning/embeddings-graph-lora/PLAN.md` (§1 verified facts, §2 vector layer) and
  `TRACKER.md` (Session 1 log)
- `.planning/embeddings-graph-lora/prompts/session-2.md`
- `src/lib/llm/client.ts`, `src/lib/llm/config.ts`, `src/lib/llm/embed.ts`
- `src/lib/db.ts` (`loadVec`, `hasVecIndex`, `createVecTable`, the chunks DDL, `rebuildChunksFts`)
- `scripts/lab/cosine-by-hand.ts`, `docs/lab/01-embeddings-and-chunking.md`

Suggested opening prompt for next session:
> "Run `/session` for `.planning/embeddings-graph-lora` (Session 2 — embed pipeline). Session 1
> landed `src/lib/llm/*` and sqlite-vec plumbing; remember vec0 inserts need BigInt integers."
