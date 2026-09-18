# Embeddings, Atlas, Knowledge Graph & LoRA Lab — Tracker

> The last action of every session is to (1) confirm its verification gate passed, (2) update the row below, and (3) surface the next session's kickoff prompt. If a gate fails, mark the row ⛔, record the blocker here, and **stop** — do not start the next session. If you need a decision the plan doesn't settle and cannot ask for it, mark the row ⛔ with `Needs decision: <question — options>` and **stop**.

Plan: `PLAN.md` (authoritative). Prompts: `prompts/session-N.md`. Session logs go to the shared `.planning/sessions/` (with `**Roadmap:** .planning/embeddings-graph-lora`).

## Status board

| # | Session | Status | Key artifacts | Verification | Notes |
|---|---|---|---|---|---|
| 1 | Foundations + canary deploy | ✅ | `src/lib/llm/{client,config,embed}.ts`, `scripts/lib/env.ts`, `src/lib/md-sections.ts`, sqlite-vec in `db.ts`/`next.config.ts`/`Dockerfile`/compose, `scripts/lab/cosine-by-hand.ts`, `docs/lab/01` | tsc+lint; `enrich` 0-pending; build traces sqlite-vec; `lab:cosine` sane; deploy log clean | 2026-09-18 · all gate lines PASS · code `8a4644d` deployed |
| 2 | Embed pipeline | ✅ | `src/lib/chunking.ts`, `scripts/lib/chunk-source.ts`, `scripts/embed.ts`, `scripts/lab/chunk-stats.ts`, `sync-data.sh` [n/5], first full index pushed | idempotent re-run; readonly-open check; `sync` no-change skips Wanda | 2026-09-18 · all gate lines PASS · 5,767 chunks live on the box |
| 3 | Hybrid search | ⬜ | `src/lib/search.ts`, `ftsQuery` OR fallback, `scripts/search.ts`, `/search` modes + provenance badges, `docs/lab/02` | CLI tables 3×3; degrade path no 500 | |
| 4 | Similar items + copilot retrieval | ⬜ | `SimilarBlock`, async `runTool`, hybrid `search_sessions`/`search_knowledge`, `find_similar`, help rewrite, deploy | copilot rows; `VEC #` on the box | |
| 5 | Eval harness + quantisation labs | ⬜ | `eval/questions.jsonl`, `scripts/eval-retrieval.ts`, `lab:quant`, `lab:mrl`, `docs/lab/05`, `EMBED_DIMS` decision | 4-system table; decision recorded | needs Kam to validate the question set |
| 6 | Atlas | ⬜ | `scripts/atlas.ts`, `atlas_*` tables, `/atlas` + `AtlasMap`, `--series-*` tokens, `docs/lab/03` | deterministic re-run; highlight; works on box | |
| 7 | Graph schema + deterministic build | ⬜ | `src/lib/kg/{schema,types,norm}.ts`, tech/shared exports, `build-graph.ts` (deterministic), `kg-overrides.json`, `docs/lab/06` | node/edge counts exact | |
| 8 | Graph extraction | ⬜ | `scripts/extract-graph.ts`, prompt v1 + schema + validators, `kg_raw` full run | drop rate < 25 %; 0 pending; no emails | ~70–100 min Wanda batch in background |
| 9 | Entity resolution | ⬜ | `src/lib/kg/resolve.ts`, embed cache, merge report + knobs, full build, `docs/lab/07` | 20-sample merge precision ≥ 90 %; isolated < 15 % | |
| 10 | Graph read API + node pages | ⬜ | `src/lib/kg/queries.ts`, `/graph/[id]`, project chips, minimal `/graph`, `--kg-*` tokens, help | pages usable without JS | |
| 11 | GraphView island + `/graph` | ⬜ | `GraphView.tsx`, `graph/actions.ts`, full `/graph`, ego graphs | hover/drag/zoom; Docker build; works on box | |
| 12 | Graph copilot + GraphRAG + pipeline | ⬜ | graph tools, prompt tier, `graphrag.ts`, `eval` hybrid+graph, `sync-data.sh` graph gate, `docs/lab/08`, CLAUDE/README | 5 graph questions; sync skips at 0 pending | |
| 13 | LoRA I — lab scaffold + dataset | ⬜ | `lab/lora/` (uv, `llm.py`, `retrieve.py`, `make_dataset.py`), `/api/retrieve` (gated), `data/mix/*.jsonl`, `docs/lab/09` | samples read well; holdout assertion passes | ~35–50 min generation in background |
| 14 | LoRA II — train + evaluate | ⬜ | LoRA configs, smoke + full adapter, `evaluate.py`, `results/results-<date>.md` | val loss falls; 4-arm results | 75–125 min training; unload LM Studio first |
| 15 | LoRA III — ship + write-up | ⬜ | `export.sh`, LM Studio model, copilot on tuned model, `docs/lab/README.md` | `lms ls`; tools parse; write-up linked | |

Legend: ⬜ Not started · 🟡 In progress · ✅ Done · ⛔ Blocked

## Open items / blockers

- [ ] VPN/LAN access to Wanda is required for sessions 1 (lab:cosine), 2, 5, 8, 9, 13, 14 — check `curl -sk https://wanda-gpu-2.lat.internal.ru.com/v1/models -H "Authorization: Bearer $COPILOT_API_KEY"` before starting. *(S1 ✓, S2 ✓ 2026-09-18. `npm run lab:cosine` is now the quicker check: it tests the key, the CA and the model name in one go. Off the VPN, `npm run sync` now warns and pushes anyway; `npm run embed` fails fast with `ENOTFOUND` and a VPN hint.)*
- [ ] Any `npm i` on the Mac can prune linux-only lockfile entries: S1's `npm i sqlite-vec` dropped `@emnapi/*`. **Session 11 (`d3-force`)**: regenerate the lockfile in `node:22-slim` right after installing (see the Session 1 log).
- [ ] Session 5: Kam validates/edits the drafted `eval/questions.jsonl` before the numbers are trusted (a headless run continues with the draft and says so).
- [ ] Session 13/14: confirm MLX wheels for the uv-managed CPython 3.12 install on this macOS; `lms unload -a` before training.
- [ ] Session 11: `d3-force` becomes a runtime dependency — the mac lockfile preflight in `deploy.sh` must pass.
- [ ] Study cadence (Kam, not a session task): after each of Sessions 1–6, do the new note's Predict → Try → Quiz before starting the next session; use its "Walk me through it" prompt in a fresh Claude session when something is fuzzy. See `PLAN.md` §4 "The learning layer".

## Session log

### Session 1: Foundations + canary deploy (✅ 2026-09-18)

Summary: `.planning/sessions/2026-09-18-embeddings-foundations-canary.md`. Code shipped in `8a4644d`
and deployed. This log, the summary and the PLAN updates follow in a second commit. Interactive
`/session` run on Opus 5 (1M context), so there is no autopilot runtime line.

**What landed**

- **Shared client** `src/lib/llm/client.ts`, factored out of enrich: `postJson`, `withRetry`,
  `pool`, `chatOnce`, `parseJsonReply`, `tidyError`, `sleep`, `anySignal`, `stripThink`,
  `embedBatch`, `backoffMs`, `LlmHttpError`.
- **Config and embeddings**: `src/lib/llm/config.ts` (`getEmbedConfig`, `getChatEndpoint`) and
  `src/lib/llm/embed.ts` (`embedDocuments`, `embedQuery` with LRU and an 8 s timeout,
  `truncateAndNormalise`, `toBlob`/`fromBlob`, `EmbedUnavailableError`).
- **Script and markdown helpers**: `scripts/lib/env.ts` (`loadLocalEnv`) and
  `src/lib/md-sections.ts`.
- **sqlite-vec 0.1.9 in `db.ts`**: `loadVec` on every connection, `vecAvailable`, `hasVecIndex`,
  `createVecTable`, `VEC_DIMS_DEFAULT`, `rebuildChunksFts`, and the
  `chunks`/`chunks_fts`/`vec_chunks` DDL.
- **Packaging**: the external and tracing include, the Dockerfile smoke line, and
  `EMBED_MODEL` in compose.
- **Lab and docs**: `npm run lab:cosine`, `docs/lab/README.md` and `docs/lab/01-*`, plus the
  CLAUDE.md and README updates.

**Deviations from PLAN.md** (PLAN §1 and §2 now carry the verified facts)

1. **Two commits instead of one.** `scripts/deploy.sh` ships HEAD and refuses a dirty tree, so
   the canary can't run before a commit.
2. **The gate's enrich run loaded the model.** `npm run enrich` with 0 pending still JIT-loads
   gemma-4-26b, because `warmUp()` runs before the pending count; the gate's "without loading
   the model" assumed otherwise. The behaviour was kept unchanged, as the Boundaries require. The
   gate started LM Studio, the model loaded once (20 s), and afterwards I unloaded it and stopped
   the server, which is the state it was in before.
3. **Tracing include as a glob.** It is `./node_modules/sqlite-vec-*/**` rather than the two
   explicit linux entries, so a local mac build also proves the key applies. The image still gets
   `sqlite-vec-linux-x64`.
4. **`DEFAULT_QUERY_INSTRUCT` lives in `config.ts`** and is re-exported from `embed.ts`, which
   avoids a config↔embed import cycle.
5. **`getChatEndpoint()` returns the copilot's resolved endpoint** (`getCopilotConfig`, with
   `COPILOT_*` overrides). A batch job that needs a specific model (`qwen3.8-27b`) spreads it and
   replaces `model`.
6. **API additions**:
   - `Endpoint.label` keeps enrich's error text as "LM Studio 500: …".
   - `LlmHttpError.timedOut` gives Session 2 its "split the batch on timeout" signal.
   - `stripThink` also moved into `client.ts`; `copilot/llm.ts` re-exports it.
7. **Fatal statuses**: 4xx except 408/429, as the prompt specifies. This is the only change to
   enrich's semantics, and LM Studio emits neither status.
8. **Lockfile regenerated in `node:22-slim`**, because the mac `npm i sqlite-vec` dropped the
   `@emnapi/*` entries and the first local Docker build failed at `npm ci`. The deploy preflight
   then passed without a self-heal commit.

**Verification beyond the gate**

- Old and new `enrich.ts` recorded against a fake LM Studio that injected a 500: all 5 requests
  byte-identical, and the same 2004 ms backoff.
- The standalone bundle copied outside the repo loads vec.
- With the platform package removed: the warning appears and pages still return 200.
- A local linux image with a `:ro` DB mount serves clean.
- The copilot SSE round-trip on the box works (`get_stats` tool call, `done` event).

**Findings for later sessions**

- Bind vec0's `chunk_id` and INTEGER metadata as `BigInt`.
- vec0 allocates 10 MB blocks per partition.
- Wanda's scores wobble around ±0.002 between runs.
- The instruct prefix roughly doubled the relevant-vs-irrelevant margin in the lab
  (0.128 → 0.267).

### Session 2: Embed pipeline (✅ 2026-09-18)

Summary: `.planning/sessions/2026-09-18-embed-pipeline-first-index.md`. It is one commit, code and
docs together. The session's deploy step is data-only (`push:db` via `npm run sync`), so no
two-commit split was needed. Interactive `/session` run on Opus 5 (1M context), so there is no
autopilot runtime line.

**What landed**

- **Chunking.** `src/lib/chunking.ts` (pure) turns each parent into context-headed section chunks,
  with one card per parent. `scripts/lib/chunk-source.ts` loads the desired chunks from the DB.
- **The embed step.** `scripts/embed.ts` (`npm run embed`) does the hash reconcile, the repair
  step, the Wanda batches with a split-on-timeout, the vec0 writes with BigInt ids and
  `project_id ?? 0`, and `--plan` / `--dry-run` / `--rebuild`.
- **The lab.** `scripts/lab/chunk-stats.ts` (`npm run lab:chunks`).
- **The sync.** `sync-data.sh` is now `[n/5]`, with the embed gate.
- **Docs.** The chunking half of `docs/lab/01`, the glossary, and the CLAUDE.md / README / PLAN
  updates.
- **The data.** 5,767 chunks and vectors in `data/star.db` (12 → ~110 MB), live on the
  devserver.

**Deviations from PLAN.md / the prompt** (PLAN §1 and §2 now carry the verified facts)

1. **vec0 metadata can't be NULL.** Project-less knowledge docs therefore get `project_id = 0` in
   `vec_chunks`, and `chunks` keeps the NULL. Session 3's project filter must know this.
2. **`--plan` applies the reconcile** (writes `chunks`, drops stale vectors, rebuilds `chunks_fts`;
   no network). **`--dry-run` writes nothing.** `--plan` also prints `endpoint=`, which
   `sync-data.sh` uses instead of `node -p` on `portfolio.json`, so `EMBED_URL` and `.env.local`
   are honoured.
3. **Sync step 4 degrades on every failure except a missing key.** A refused `--plan`, an
   unreachable Wanda (000), a non-200 or a failed embed each WARN and push, and a closing nudge
   names the reason. The prompt's `$(… 2>/dev/null | …)` form would have killed the sync silently
   under `set -e`/`pipefail`. The key goes to curl via `-H @-`.
4. **The FTS rebuild lives in the reconcile transaction** (when rows change, or the FTS count
   drifts), not after embedding. Added `repairIndex()` and a `text_hash` guard on store; neither
   was in the plan.
5. **Splitting.** The cap covers header + body. Added a `\n` level between `\n\n` and `. `, and
   parts are balanced. The no-headline card fallback is `leadText` (~300 chars), not the first
   sentence.
6. **Smaller behaviour choices.**
   - `--force` re-embeds in place, without resetting everything first.
   - `--ref` requires `--kind`, and unknown args are refused.
   - The ping retries 3× with a 15 s timeout.
   - An empty `vec_chunks` at the wrong width is recreated without `--rebuild`.
   - `meta.embed_sections` is recorded too.
7. **Size is ~110 MB, not ~75–90 MB.** vec0 is 80.5 MB (8 blocks), `chunks` 9.3 MB, `chunks_fts`
   2.8 MB.
8. **The first `npm run sync` was not a no-change run.**
   - 29 new sessions were on disk. It ingested them, loaded LM Studio, enriched them, embedded 185
     chunks, pushed, and unloaded.
   - A second run caught one more session written meanwhile by another project's session (5
     chunks).
   - The third run was the no-change run the gate asks for.
9. **The gate's knowledge edit was reverted** (`marvin-base.md` "Open threads"), and the original
   text re-embedded.

**Findings for later sessions**

- Wanda embeds at about 41 chunks/s with batch 32 × concurrency 2 (0 failures in 5,767). A full
  re-embed is about 2½ minutes.
- The biggest sessions make 10–11 chunks: 635 through splits of every section, 1104 through a
  6-part summary.
- vec0 supports metadata `UPDATE`, `SELECT embedding` read-back, and `DROP`+recreate inside a
  transaction.
- `fetch` to a blocked port (e.g. `:9`) fails with no `cause.code`, so use an unresolvable host to
  simulate "off the VPN".
- `push-db.sh` uploads the full file on every push (no rsync basis on the box). That is an
  optional improvement, for Kam to decide, since the script is frozen here.

