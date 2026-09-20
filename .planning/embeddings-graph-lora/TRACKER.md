# Embeddings, Atlas, Knowledge Graph & LoRA Lab — Tracker

> The last action of every session is to (1) confirm its verification gate passed, (2) update the row below, and (3) surface the next session's kickoff prompt. If a gate fails, mark the row ⛔, record the blocker here, and **stop** — do not start the next session. If you need a decision the plan doesn't settle and cannot ask for it, mark the row ⛔ with `Needs decision: <question — options>` and **stop**.

Plan: `PLAN.md` (authoritative). Prompts: `prompts/session-N.md`. Session logs go to the shared `.planning/sessions/` (with `**Roadmap:** .planning/embeddings-graph-lora`).

## Status board

| # | Session | Status | Key artifacts | Verification | Notes |
|---|---|---|---|---|---|
| 1 | Foundations + canary deploy | ✅ | `src/lib/llm/{client,config,embed}.ts`, `scripts/lib/env.ts`, `src/lib/md-sections.ts`, sqlite-vec in `db.ts`/`next.config.ts`/`Dockerfile`/compose, `scripts/lab/cosine-by-hand.ts`, `docs/lab/01` | tsc+lint; `enrich` 0-pending; build traces sqlite-vec; `lab:cosine` sane; deploy log clean | 2026-09-18 · all gate lines PASS · code `8a4644d` deployed |
| 2 | Embed pipeline | ✅ | `src/lib/chunking.ts`, `scripts/lib/chunk-source.ts`, `scripts/embed.ts`, `scripts/lab/chunk-stats.ts`, `sync-data.sh` [n/5], first full index pushed | idempotent re-run; readonly-open check; `sync` no-change skips Wanda | 2026-09-18 · all gate lines PASS · 5,767 chunks live on the box |
| 3 | Hybrid search | ✅ | `src/lib/search.ts`, `ftsQuery` OR fallback, `scripts/search.ts` (`npm run search`), `/search` modes + provenance badges, `docs/lab/02` | CLI tables 3×3; degrade path no 500 | 2026-09-18 · all gate lines PASS · code only, not deployed (Session 4 deploys) |
| 4 | Similar items + copilot retrieval | ✅ | `SimilarBlock`, async `runTool`, hybrid `search_sessions`/`search_knowledge`, `find_similar`, help rewrite, deploy | copilot rows; `VEC #` on the box | 2026-09-18 · all gate lines PASS · code `9a1c455` deployed |
| 5 | Eval harness + quantisation labs | ✅ | `eval/questions.jsonl` (45, validated), `scripts/eval-retrieval.ts`, `scripts/lib/{eval-set,vec-lab}.ts`, `lab:quant`, `lab:mrl`, `docs/lab/05`, `eval/results/` | 4-system table + `--compare`; labs ~4 s each; hybrid recall@10 0.88 vs keyword-doc 0.44 | 2026-09-18 · all gate lines PASS · set validated by Kam · `EMBED_DIMS` kept at 2560 · no deploy (DB unchanged) |
| 6 | Atlas | ✅ | `scripts/atlas.ts`, `src/lib/atlas/{kmeans,queries,palette}.ts`, `atlas_*` tables, `/atlas` + `AtlasMap`, `--series-1..8`, sync hook, `docs/lab/03` | deterministic re-run; highlight; works on box | 2026-09-19 · all gate lines PASS · code `0d23fd3` deployed + `push:db` · autopilot opus/max |
| 7 | Graph schema + deterministic build | ✅ | `src/lib/kg/{schema,types,norm}.ts`, tech/shared exports, `build-graph.ts` (deterministic), `kg-overrides.json`, `docs/lab/06` | node/edge counts exact | 2026-09-19 · all gate lines PASS · 1,332 nodes / 2,015 edges · not deployed (no UI) · autopilot opus/high |
| 8 | Graph extraction | ✅ | `scripts/extract-graph.ts` (prompt kg-v1 + json_schema), `validateExtraction` + `hasPersonalData` in `norm.ts`, `StoredExtraction`, `chatComplete`, `kg_raw` full run (1,117 rows), note 06 Extraction | quote-drop 1.4 %; 0 pending; `--force --limit 3` = exactly 3; 0 emails | 2026-09-19 · all gate lines PASS · batch 1,067 sessions in 131 min on Wanda, 0 failed · not deployed · autopilot opus/max |
| 9 | Entity resolution | ✅ | `src/lib/kg/resolve.ts`, embed cache, merge report + knobs, full build, `docs/lab/07` | 20-sample merge precision ≥ 90 %; isolated < 15 % | 2026-09-19 · all gate lines PASS (hubs with the star stand-ins) · 55 merges, 20/20 sampled (blind rater 12 same / 7 borderline / 1 different) · Component 0.88, Concept 0.86 · not deployed (no UI) · autopilot opus/max |
| 10 | Graph read API + node pages | ✅ | `src/lib/kg/queries.ts`, `/graph/[id]`, project chips, minimal `/graph`, `--kg-*` tokens, help | pages usable without JS | 2026-09-19 · all gate lines PASS · code only, not deployed (Session 11 deploys) · autopilot sonnet/high |
| 11 | GraphView island + `/graph` | ✅ | `src/components/graph/{GraphView,cards,tokens}.tsx`, `src/app/graph/actions.ts`, `/graph` map, ego graphs on `/graph/[id]` + project pages, `docs/lab/06` "Reading the graph" | hover/drag/zoom; Docker build; works on box | 2026-09-19 · all gate lines PASS · 197n/798e overview, cards from server actions · deployed + `push:db` (the box's DB predated `kg_*`) · autopilot opus/max |
| 12 | Graph copilot + GraphRAG + pipeline | ✅ | graph tools, prompt tier, `graphrag.ts`, `eval` hybrid+graph, `sync-data.sh` graph gate, `docs/lab/08`, CLAUDE/README | 5 graph questions; sync skips at 0 pending | 2026-09-20 · all gate lines PASS · `hybrid+graph` recall@10 −0.13 vs hybrid (documented, not fixed) · code + graph (8,982n/21,515e) deployed + `push:db` · autopilot sonnet/high |
| 13 | LoRA I — lab scaffold + dataset | ✅ | `lab/lora/` (uv 3.12, `llm.py`, `retrieve.py`, `make_dataset.py`), `src/app/api/retrieve/route.ts` (gated), `data/{plain,raft,mix}/*.jsonl`, `docs/lab/09` | samples read well; holdout assertion passes | 2026-09-20 · all gate lines PASS · 1,202 Wanda calls in 52 min, 0 retries → 10,653 examples · 0 holdout violations / 0 dead links / 0 privacy leaks in 20,241 lines · not deployed (route 404s in prod) · autopilot opus/max |
| 14 | LoRA II — train + evaluate | ✅ | `config/lora-qwen3-{4b,1.7b-smoke}.yaml`, `evaluate.py` (4 arms + judge + `--rescore`), `adapters/qwen3-4b` (gitignored), `results/results-2026-09-20.{md,json}`, note 09 completed | val loss falls; 4-arm results | 2026-09-20 · all gate lines PASS · 125 min training, val 5.444 → 1.235 @1000 → 1.288 @1500 · RAG 0.733 vs closed 0.089; tool fidelity 0 % → 100 %; halluc. links 51 % → 9 % · not deployed · autopilot opus/max |
| 15 | LoRA III — ship + write-up | ✅ | `lab/lora/export.sh`, `star/star-copilot-4b` in LM Studio, `docs/lab/README.md` "The arc" + completed glossary + whole-course prompt, note 09 "Shipping it", README/CLAUDE, `.dockerignore` | `lms ls`; tool calls parse in the copilot; six-section audit; PLAN §7 | 2026-09-20 · all gate lines PASS · tuned model measured and **deliberately not shipped** (loops on tool calls) · code `fdea289` deployed + `push:db` · autopilot opus/high |

Legend: ⬜ Not started · 🟡 In progress · ✅ Done · ⛔ Blocked

## Open items / blockers

> **Post-roadmap session, 2026-09-20.** Kam took every decision this list was waiting on, and the
> small fixes landed (see the post-roadmap log at the end of this file). One item — hostnames as
> entities — turned out to be much bigger than written here, and is now its own piece of work:
> `.planning/hostname-redaction/PROMPT.md`. Two approved items were paused behind it because
> redaction changes the corpus they depend on. **Unpaused 2026-09-20** by that roadmap's Session 2,
> which redacted the corpus and set the guard: both are now Session 3 of
> `.planning/hostname-redaction` and are marked ▶ below.

- [x] VPN/LAN access to Wanda is required for sessions 1 (lab:cosine), 2, 5, 8, 9, 13, 14 — **all done as of S14** — check `curl -sk https://wanda-gpu-2.lat.internal.ru.com/v1/models -H "Authorization: Bearer $COPILOT_API_KEY"` before starting. *(S1 ✓, S2 ✓ 2026-09-18, S8 ✓ 2026-09-19, S13 ✓ and S14 ✓ 2026-09-20 — S14's 180 judge calls ran with 0 retries. `npm run lab:cosine` is now the quicker check: it tests the key, the CA and the model name in one go. Off the VPN, `npm run sync` now warns and pushes anyway; `npm run embed` fails fast with `ENOTFOUND` and a VPN hint.)*
- [x] Any `npm i` on the Mac can prune linux-only lockfile entries: S1's `npm i sqlite-vec` dropped `@emnapi/*`, and so did S6's `npm i -D umap-js` and S11's `npm i d3-force`. *(Closed 2026-09-20: `npm run lockfile:fix` (`scripts/lockfile-fix.sh`) validates and regenerates the lockfile in `node:22-slim` on demand — the same two commands `deploy.sh`'s preflight uses, in the same image, but leaving the result unstaged so it commits with the dependency that caused it. Verified against the current lockfile: "linux-complete - nothing to do". CLAUDE.md now points at it.)*
- [x] **Session 10/11: `--kg-*` hues on a force graph** (found in S6). A force layout interleaves node
  types like a scatter, and the dataviz gates hold for three hues all-pairs. Plan a secondary
  encoding (shape or size per type, labels, the legend) or colour only a few types. The atlas's map
  colouring doesn't transfer. See the Session 6 log. *(S11's answer: the canvas keeps all eight hues
  but never asks colour to carry identity alone. Every node is one hover from a card that names its
  type in words, the busiest nodes are labelled at rest and any node is labelled when pointed at or
  zoomed to, and the server-rendered legend and table below the map are unchanged. The eight-hue set
  still fails the validator's all-pairs CVD gate — recorded in the S10 log and unchanged here — so
  this is the `CategoryBadge` precedent applied to a canvas, not a clean pass.)*
- [x] Session 5: Kam validates/edits the drafted `eval/questions.jsonl` before the numbers are trusted. *(Validated 2026-09-18: Kam reviewed the 45-question table and accepted it as drafted.)*
- [x] Session 13/14: confirm MLX wheels for the uv-managed CPython 3.12 install on this macOS; `lms unload -a` before training. *(Both halves done 2026-09-20: `uv sync` resolved CPython 3.12.12 with mlx 0.32.2 / mlx-metal 0.32.2 / mlx-lm 0.31.3 and `import mlx.core, mlx_lm` passes; S14 trained with the model unloaded, peaking at 16.6 GB.)*
- [x] Session 11: `d3-force` becomes a runtime dependency — the mac lockfile preflight in `deploy.sh` must pass. *(Done 2026-09-19: `npm i d3-force` + `npm i -D @types/d3-force` on the Mac dropped 8 `@emnapi/*` entries again (23 → 31 after regenerating). The lockfile was regenerated in `node:22-slim` straight away and `npm ci --dry-run` passes there; the full `docker build` then ran clean locally before the deploy.)*
- [x] **Copilot SSE route: a write after a client Stop throws** (pre-existing, found in S4).
  *(Fixed 2026-09-20, with Kam's approval. `closed` is hoisted out of `start(controller)` so `cancel()`
  can set it, and `controller.enqueue` is wrapped in a try/catch that sets it too — `controller.close()`
  already had its own. No event changes while the stream is open, so the frozen SSE protocol is
  untouched. Verified: the throw is real in Node 25 at the stream level (`enqueue` after `cancel()`,
  after `close()`, and the route's own `[DONE]`-then-`close()` shape all give
  `TypeError: Invalid state: Controller is already closed`), and a normal stream still ends with
  `[DONE]` (66 events: 1 tool_call, 1 tool_result, 62 tokens, 1 done). **Not reproduced end to end**:
  aborting a real request against `next dev` didn't throw on the unpatched route either, so Next's dev
  plumbing doesn't appear to call the stream's `cancel()` on a client disconnect.)*
- [x] ▶ **Fusion could lean on the vectors** (found in S5). **CLOSED 2026-09-20 — measured and
  adopted** in `.planning/hostname-redaction` Session 3: `--rrf-k 10 --weights 1,3` *together* clear
  the rule below (hybrid recall@5 +0.13 [+0.05, +0.22]; hybrid+graph +0.09 [+0.01, +0.17]; recall@10
  +0.02 / +0.14; MRR +0.02 / +0.09), while each knob alone fails it on `hybrid+graph`. Shipped as
  `RRF_K` / `DEFAULT_WEIGHTS` in `src/lib/search.ts`, with `scripts/eval-retrieval.ts` importing them.
  Hybrid still doesn't beat `semantic` measurably (recall@10 +0.022, CI [0.000, +0.056]).
  Files: `eval/results/2026-09-20-{star-indexed,rrf10-w13}.json`. **Unpaused 2026-09-20** — the corpus has
  settled: hostname-redaction Session 2 re-embedded the 329 chunks the rule actually changed (the
  ~1,440 estimate was the broad-regex one; the suffix rule touched far fewer). Runs in
  `.planning/hostname-redaction` Session 3.
  - rrf-k 10 or weights 1,3 lifts hybrid recall@5 by ≈ 0.07 [+0.00, +0.14] and hit@10 to 0.98–1.00.
    The mechanism: q10's lone VEC #1 loses to chunks that are mediocre in both lists.
  - It was kept at k = 60: the evidence is borderline on 45 questions, the set is 25/45 paraphrase,
    and note 02's worked numbers assume k = 60.
  - **Kam's call, 2026-09-20: measure, and adopt only if it's clear.** The agreed rule, fixed in
    advance: adopt only if recall@5's paired interval excludes 0 *and* recall@10 and MRR don't
    regress, for both `hybrid` and `hybrid+graph`. Session 12 never ran the `hybrid+graph` re-test it
    promised, so that arm is still owed. Either outcome closes this item — a documented "we measured,
    it's noise" is the deliverable too.
- [~] **vec0 `chunk_size=256` is free storage** (S5, Kam's call — **approved 2026-09-20**).
  - **Rebuild done 2026-09-20** by `.planning/hostname-redaction` Session 2's `embed -- --rebuild`:
    the live `vec_chunks` DDL now carries `chunk_size=256` and the index measures **63.2 MB** in
    `dbstat`, down from ~80 MB, with all 5,825 vectors kept. The *file* is still 122 MB: the freed
    19 MB are 4,665 pages on the freelist, which only a `VACUUM` returns — and `.backup` (all
    `push-db.sh` does) copies free pages too. Remaining, and deliberately not done here: a VACUUM
    through a connection with sqlite-vec loaded (the `sqlite3` CLI has no vec0 module).
  - vec0 preallocates 8,192 slots for 5,825 vectors, so 256-slot blocks shrink the index 80 → 60 MB
    (`star.db` 125 → ~105 MB) with an identical KNN, because it is exact either way.
  - **Code landed**: `chunk_size=256` is in `createVecTable` (`src/lib/db.ts`), verified accepted by
    vec0 0.1.9 with a working KNN on a scratch table. `tableDims()`'s `/FLOAT\[(\d+)\]/i` is
    unaffected by the extra option.
  - ~~**Still owed**: `npm run embed -- --rebuild` and a `push:db`.~~ Both landed 2026-09-20, above.
- [ ] **"What is X?" questions crowd out** (S5, q41). `/search` for "what is Capacity Crunch" returns a
  dozen sls-2026 sessions ahead of the project card and its brief. **Kam's call, 2026-09-20:
  deferred** — stays open deliberately, not forgotten.
  - The copilot is unaffected: it has the catalog and `get_project_brief`.
  - Fixes to consider later: a kind quota for project/knowledge cards, or a boost when a query names a
    project.
- [ ] 🔴 **No hostnames anywhere in queryable data** (raised in S8 as a low-priority "Kam's call" about
  `transmeet.kamstar.net`; **redefined by Kam on 2026-09-20 into a much larger requirement**).
  - **The requirement**: Star must hold no hostnames at all in data that can be queried — internal
    infrastructure (`kampoc.gsq.internal`, `wanda-gpu-2.lat.internal.ru.com`, `git.internal.ru.com`,
    `rise.pluto.internal`), Kam's own domains, and client domains (`tm.expertsplus.ai`,
    `chat.corp-apps.com`, `join.corp-it.net`) alike — on the same principle that keeps Person entities
    out. This covers session text, embeddings and the graph, plus a guard so the next ingest can't
    reintroduce them.
  - **Scoped out on 2026-09-20** into `.planning/hostname-redaction/PROMPT.md`, with the survey that
    makes it tractable: 752/1,128 sessions, 1,440/5,825 chunks, 281/1,128 `kg_raw` rows, 215 `kg_nodes`,
    14/44 knowledge docs, 1,623 distinct candidate strings. The central difficulty is false positives —
    a shape-based regex also matches `llama.cpp`, `window.confirm`, `chrome.storage.sync`,
    `schema.prisma`, `gx10-meet.service` — so the rule has to be suffix-driven with a dry-run I approve.
  - **Stopgap in place**: `ban` in `config/kg-overrides.json` holds `transmeet.kamstar.net`, which drops
    the two nodes named exactly that on the next `graph:build`. It does not touch session text, and it
    cannot touch the `Decision:` and `Session:` nodes whose *titles* contain the hostname.
- [~] **Merge review after big syncs** (found in S9). The resolver alone is ~86% precise on this
  corpus: the co-occurrence guard, the lexical guard and the thresholds leave sibling errors ("Create
  Node modal" / "Edit Node modal"), which only reading catches. Nine such pairs are `split` overrides
  today. *(Automated half done 2026-09-20: `npm run sync` now counts `kg_aliases WHERE how LIKE
  'embed:%'` either side of `graph:build` — the same stand-in `build-graph.ts` itself uses, since there
  is no merge count in `meta` — and nudges when it moves, pointing at `--report-merges`. Currently 56.
  The human half stays open by nature: judging a merge means reading it.)*
- [~] **Technology names off the labels** (found in S9, Kam's call). The resolver adds 328 Technology
  nodes that aren't `TECH_LABELS`. **Kam's call, 2026-09-20: add the identities, leave the categories
  alone.**
  - **Code landed**: `KEYWORD_TECH` gains vLLM, LiteLLM, Prisma and k3s (`TECH_LABELS` 69 → 73, since it
    is derived from that list). Verified against the corpus: they fire on 69 / 58 / 26 / 23 sessions.
  - **Deliberately not promoted**: Playwright, Traefik and Caddy stay inside the `Testing` and
    `Reverse Proxy` rows. `extractTech` collects *every* matching row, so promoting them without editing
    those rows would double-chip ~97 and ~41 sessions, and editing them would silently remove a chip
    from pages already read. Verified: `Testing` still 175, `Reverse Proxy` still 62, 0 stray chips.
  - **A recorded exception to the freeze**: PLAN.md says `src/lib/tech.ts` may only *add exports*, and
    this edits `KEYWORD_TECH`. Taken knowingly, on Kam's decision.
  - **Still owed**: `npm run ingest` to rewrite `tech` on every row (the upsert sets `tech=@tech` on
    conflict, so one deterministic offline pass does it), then embed/atlas/graph/push. Folded into the
    hostname-redaction work.
- [x] ▶ **Index Star itself** (found in S3 as "there is no `star` project"). **DONE 2026-09-20** in
  `.planning/hostname-redaction` Session 3: `skipEntries` is now `[".obsidian"]`, Star is project 115
  with 29 sessions / 155 chunks / 29 `kg_raw` rows, and all 8 of its hostname-bearing logs arrived
  pseudonymised (`redact:check` still exits 0). The substitutes below stay as the record of how the
  roadmap worked around its absence. **Kam's call, 2026-09-20:
  yes, index it** — paused behind hostname redaction because Star's own session logs are the densest
  source of internal hostnames in the corpus. **Unpaused 2026-09-20**: the four write-path seams are
  in and `npm run redact:check` guards the push, so Star's logs now arrive redacted. Runs in
  `.planning/hostname-redaction` Session 3. `config/portfolio.json` `skipEntries` still lists `star`.
  - The substitutes the roadmap used stay recorded and become redundant once this lands: S8 used
    marvin-base and nexusos; S9 let NexusOS top the degree list in Star's place; S10 used
    `findPath('nexusos', 'typescript')` and checked that `/graph?project=star&depth=2` degrades to
    "0 nodes · 0 edges" rather than erroring.
  - Also then owed: a `knowledge/` brief for the new project (`/build-knowledge` → `knowledge:push`),
    since `npm run knowledge:stale` will start nudging.
- [ ] Study cadence (Kam, not a session task): after each of Sessions 1–6, do the new note's Predict → Try → Quiz before starting the next session; use its "Walk me through it" prompt in a fresh Claude session when something is fuzzy. See `PLAN.md` §4 "The learning layer".

Legend for this list: `[x]` closed · `[~]` partly done, remainder named · `[ ]` open · ▶ unpaused,
now owned by another roadmap · ⏸ paused behind
another item · 🔴 redefined and now larger than first written.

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


### Session 3: Hybrid search (✅ 2026-09-18)

Summary: `.planning/sessions/2026-09-18-hybrid-search-rrf.md`. One commit. Session 3 has no deploy
step, so `/search` goes live with Session 4's `npm run deploy`, and the DB is unchanged (no push).
Interactive `/session` run on Opus 5 (1M context), so there is no autopilot runtime line.

**What landed**

- **`src/lib/search.ts`**:
  - the legs: `keywordChunkSearch` (BM25, terms ORed, `bm25(chunks_fts, 1.0, 3.0)`) and
    `vectorSearch` (one KNN per kind, with a validated `k` literal);
  - fusion and grouping: `rrfFuse` (named lists, k = 60) and `groupToParents` (best chunk per
    parent, hydrated in score order);
  - entry points: `search()` (three modes, degradation notices, timings) and `similarItems` (card or
    centroid, `sameProject`);
  - `highlightSnippet`, which builds the snippet in JS.
- **`src/lib/queries.ts`**:
  - `ftsTerms`, `ftsQuery(q, "and"|"or")` and `withOrFallback`;
  - `searchSessions`, `searchKnowledge` and `getProjects({q})` now fall back from AND to OR;
  - `getProjectById`.
- **Knowledge and markdown helpers**: `getKnowledgeById` in `copilot/knowledge.ts`
  (`KnowledgeRow.id`). `stripMarkdown` moved to `src/lib/md-sections.ts` and now flattens tables.
- **The CLI**: `scripts/search.ts`, run as `npm run search -- "q"`, prints a provenance table. It
  also takes `--similar ID`.
- **The `/search` page**:
  - a three-link mode toggle and kind chips, both plain GET;
  - `N results · effectiveMode`, the timings, and the notice;
  - `SearchHitRow` and `ProvenanceBadges` in `cards.tsx`, with `.tip` explanations;
  - knowledge rows unfold their matched section.
- **Docs**: `docs/lab/02-hybrid-search-and-rrf.md`, the lab README (index, commands, 6 glossary
  terms), CLAUDE.md, README.md, and PLAN §1/§2.

**Deviations from PLAN.md / the prompt** (PLAN §1 and §2 now carry the facts)

1. **Snippets are built in JS.** FTS5's `snippet()` returns NULL on contentless tables:
   `chunks_fts`, and `sessions_fts` too, so the old `/search` never showed one.
   - `highlightSnippet` mirrors unicode61 tokens with prefix matching, runs on markdown-stripped
     text, and skips stop words and one-letter terms.
   - `ChunkHit` has no `snippet`. `Provenance.snippet` is made for displayed hits only.
2. **API shape.**
   - `rrfFuse` takes named lists, and `ranks` is a `Record`.
   - `UnifiedHit` is a discriminated union with a typed `row`.
   - `Provenance` gained `seq`, and `rrf_score` is null outside hybrid mode.
   - `SearchOpts.rrfK` and `--rrf-k` expose k for the lab.
   - New `getProjectById`, because chunks carry ids and `getProject` takes a slug.
3. **`searchSessions` filters by project in SQL.** It needs to for the OR fallback to be right, and
   it also fixes a latent bug in the copilot's scoped `search_sessions`: nexusos "login" with limit
   20 returned 8 sessions before, because the filter ran after the LIMIT, and returns 20 now.
   Results are identical to before whenever AND matches (checked on 3 queries).
4. **CLI.**
   - Timings go on the header line rather than in a per-row `ms` column, and there is a `sim` column.
   - Added `--limit`, `--depth`, `--rrf-k`, `--similar ID [--strategy card|centroid]
     [--same-project]`, and the `npm run search` alias.
5. **Extra behaviour beyond the prompt.**
   - Degradation also covers a failing KNN (e.g. a width mismatch).
   - An unknown project slug gives a notice.
   - Hybrid mode overlaps BM25 with the in-flight embedding.
   - Knowledge rows get a `<details>` "Read this section", because docs have no page of their own.
   - `.tip` tooltips now use the sans font.

**Verification beyond the gate**

- Unit checks on a scratch script: `ftsQuery` modes, `rrfFuse` sums against hand-computed values
  (#2 in both lists = 2/62 beats #1 alone = 1/61), `highlightSnippet` (centring, ellipses,
  diacritics, `null` on no match), and table flattening in `stripMarkdown`.
- Empty `vec_chunks` on a scratch copy: semantic runs as keyword, with the "vector index not
  loaded" notice, and `similarItems` returns `[]`.
- A `STAR_READONLY=1` read-only snapshot (`.backup`, `journal_mode=DELETE`, `chmod 444`): hybrid
  search and centroid similar-items work and create no sidecar files. The `-shm` that appeared came
  from the sqlite3 CLI's WAL→DELETE switch.
- `/`, `/projects`, `/sessions/212` and `/tech` still return 200. The real DB still holds 5,767
  vectors = chunks = embedded = FTS rows.

**Findings for later sessions**

- **No `star` project**; see the open item above.
- **Session 4:**
  - `Provenance.snippet` is a `<mark>` window, not the chunk body. For `search_sessions`' "matched
    chunk body ≤ 500 chars", read `chunks.text` by `provenance.chunk_id` and `stripHeader` it.
  - `knowledgeSection(content, section)` (private, in `cards.tsx`) maps a chunk's section name back
    to the doc's `## ` section. It is worth moving to `src/lib` if `search_knowledge` needs whole
    sections.
  - Two things are now stale and Session 4 owns both: `help_content/sessions-and-search.md`, and the
    copilot's `/search` page description in `src/components/copilot/context.ts` ("the session search
    page").
- **Session 5 knobs:**
  - Stop words in the OR query: keyword #1 for "how did I handle diarization" is an ai-hub session
    matched on "handle".
  - Semantic never says no: `x` returns 30 hits, so consider a similarity floor.
  - RRF rewards agreement: for "who spoke when in a meeting recording", semantic's #1 drops to
    hybrid #13 (1/61). The eval should show whether that costs recall.

### Session 4: Similar items + copilot retrieval (✅ 2026-09-18)

Summary: `.planning/sessions/2026-09-18-similar-items-copilot-retrieval.md`. Two commits, as in
Session 1: code and docs in `9a1c455`, deployed with `npm run deploy` (`deploy.sh` ships HEAD and
refuses a dirty tree), then this log, the summary and the PLAN updates. No `push:db`: the box
already had the vectors. Interactive `/session` run on Opus 5 (1M context), so there is no
autopilot runtime line.

**What landed**

- **Similar items.** `src/components/Similar.tsx` (`SimilarBlock`) is mounted on
  `/sessions/[id]` (after "Remaining work") and `/projects/[slug]` (between "Activity" and
  "Sessions").
  - Sessions reuse `SessionItem` through a new `aside` slot. Projects are a grid of compact cards.
  - Each item shows `round((1 − distance)·100)%` in a `<Badge end>` whose `.tip` explains cosine
    similarity.
  - It renders nothing without a vector index.
- **Copilot tools** (`src/lib/copilot/tools.ts`):
  - `runTool` is async, with `return await impl(args)` inside the try/catch; `route.ts` awaits it.
  - `search_sessions` and `search_knowledge` run hybrid `search()`. `find_similar` is new, with its
    label, activity summary, prompt routing line and a "search is semantic + keyword" note.
- **Shared helpers.**
  - `knowledgeSections` / `knowledgeSectionText` in `src/lib/chunking.ts` are the one source of
    chunk section names; `cards.tsx` uses them too.
  - `excerpt` and `chunkBody` in `src/lib/search.ts`.
  - The `.tip-end` modifier in `globals.css`.
- **Help and copilot context.** `help_content/sessions-and-search.md` is rewritten; `basics.md`
  (the injected primer) and `the-copilot.md` are updated. The `/search` page context in
  `context.ts` is updated, and session pages get a "Similar work" suggestion chip.
- **Docs.** `docs/lab/02`: What & why, Try 5, Quiz 6–7, walkthrough. Lab README index and
  glossary; CLAUDE.md, README.md.

**Deviations from PLAN.md / the prompt** (PLAN §1 and §2 now carry the facts)

1. **The `search_sessions` tail is trimmed.**
   - 20 hits with ≤ 500-char snippets are 12–14 KB raw, so `serializeResult` keeps the top 10–12
     under `RESULT_CAP` (`truncated: true`). `count` still says 20.
   - The prompt assumed they all fit. Budgeting the snippets so all 20 fit would leave ~70
     characters each, so the tail trim was kept.
2. **Snippets are excerpts.** The snippet is the ≤ 500-char stretch of the matched chunk around the
   query's words, markdown stripped, rather than the chunk's first 500 characters. A semantic-only
   match gives the chunk's opening. `search_knowledge` keeps a section's markdown when it fits
   1,500 characters.
3. **`search_knowledge` shrink loop** (−100 per step until five fit `RESULT_CAP`), where the
   prompt estimated "≈ 7.5 KB". Real payloads were 4.4–6.9 KB, so it never fired.
4. **Tool descriptions.** The top-level `description` of `search_sessions` and `search_knowledge`
   now says "by keyword and by meaning". Parameter schemas are byte-identical.
5. **`find_similar` shape.**
   - Project entries use `last_session`, not `date`, and carry `category`. Session and project
     entries both carry `headline`.
   - The result has a calibration `note`.
   - An item with no embedding returns `similar: []` with a note.
   - A project resolves by slug or id; a session needs its id.
6. **Additions not in the prompt:**
   - the "Similar work" chip, the `basics.md` / `the-copilot.md` edits, and the `/search` page
     context;
   - `.tip-end` and `Badge` exported;
   - the `knowledgeSection` fix: the old lookup returned the *first* section with a repeated
     heading's name.

**Verification beyond the gate**

- `npm run embed -- --dry-run` after the chunking refactor: 5,767 unchanged, 0 new, changed or
  removed.
- **Tools called directly** (no LLM):
  - Errors (`kind`, missing id, unknown slug, unknown tool) come back as `{error}`.
  - A scoped search with an unknown project returns the "There is no project" notice.
  - On a no-vector DB, `find_similar` errors and both searches report `mode: keyword` with the
    notice.
- **Playwright at 1280 × 900:** both blocks render, right-edge tips open leftwards and stay on the
  page, and there are no console errors. The drawer's "Similar work" chip gives the activity row
  "find_similar: 6 similar sessions".
- **On the box:** "30 results · semantic" and "· hybrid" with no notice, so the container embeds
  queries. The copilot's `search_sessions` returned `{"count":20,"mode":"hybrid",…}`.
- `npm run build` is clean locally.

**Findings for later sessions**

- **Card calibration** (this corpus, 2,560-d):
  - Random pairs of session cards: median cosine 0.35 (p5–p95 0.24–0.51). Projects: 0.44
    (0.28–0.63).
  - A session's nearest neighbour: median 0.72 (0.60–0.85). Its 6th nearest: 0.62.
  - Useful for Session 5's similarity floor and Session 6's atlas.
- **Card vs centroid** (similar sessions): overlap 2/6 (212), 4/6 (562), 5/6 (773).
  - Cards are enrich's value-language, so card neighbours share an *outcome* ("fixed bugs,
    improved stability"). The centroid includes summary, decisions and changes, so its neighbours
    share a *subject*: for 212, the pyannote stack.
  - It is worth an eval column.
- **Session 5:**
  - `changes`-section hits make poor snippets (a list of file paths, e.g. 601). Try
    `EMBED_SECTIONS` without `changes`.
  - `search_sessions.count` is 20 whatever the relevance. A floor would make it meaningful.
- **Knowledge sizes.** 153 sections: median 629 chars, 21 over 1,500 (all 9 theme sections), max
  3,753. Whole docs: median 3,572, max 8,478.
- **A pre-existing SSE quirk** (see open items): a write after a client Stop throws in the route's
  `finally`.

### Session 5: Eval harness + quantisation labs (✅ 2026-09-18)

Summary: `.planning/sessions/2026-09-18-eval-harness-quantisation.md`. One commit. There was no deploy:
the DB and the index are unchanged, and `EMBED_DIMS` was kept. Interactive `/session` run on Opus 5
(1M context), so there is no autopilot runtime line. **The question set is validated**: Kam reviewed
the 45-question table and chose "Accept as validated".

**What landed**

- **The eval set.** `eval/questions.jsonl` holds 45 questions over 26 projects: 25 paraphrase, 14
  exact, 6 keywords, and four twin pairs. The expected items were found by SQL `LIKE` over the raw
  text and then read. `eval/questions.example.jsonl` documents the format with three worked examples.
- **`scripts/lib/eval-set.ts`**:
  - `loadQuestionSet` resolves sessions by file before id, and projects and knowledge by slug;
  - `questionVectors` keeps a cache in `eval/.cache/`, keyed by model + `queryText`;
  - `scoreRanking` / `meanScores` compute hit@5/@k, recall@5/@k and MRR.
- **`scripts/eval-retrieval.ts` (`npm run eval`)**:
  - four systems, each scored in two scopes (all kinds; sessions only);
  - reporting: tag tables (wording, expected kind, form), a similar-items sub-eval (card and
    centroid), and a paired bootstrap against hybrid;
  - `--compare`: deltas plus paired intervals, and the questions that moved;
  - output: `eval/results/<date>[-label].json`, one question per line.
- **Labs.** `scripts/lab/quantization.ts` (`npm run lab:quant`) and `scripts/lab/mrl-truncation.ts`
  (`npm run lab:mrl`) run on in-memory scratch vec0 tables through the shared `scripts/lib/vec-lab.ts`.
- **Small source changes.**
  - `search.ts`: `SearchOpts.queryVector` and `weights`, with `rrfFuse(lists, k, weights)`.
  - `embed.ts`: `queryText()`, now also used by `embedQuery`.
  - `scripts/embed.ts` records `meta.embed_sections` right after the reconcile.
- **Docs.** `docs/lab/05-eval-and-quantization.md`, and in the lab README the index, commands and 9
  glossary terms. CLAUDE.md, README.md, and PLAN §1/§2/§3.
- **Results.** Four runs are committed: the baseline, `rrf10`, `no-changes` and `dims1024`. The last
  two were run on scratch copies. The full sweep is in note 05.

**Decisions** (PLAN §3)

- **`EMBED_DIMS` stays at 2,560, float32.** 1024 ties on the eval, but it changes 12% of the top-10
  chunks and 14% of Similar neighbours, and shifts cosines. The container would need the setting
  kept in step, and 48 MB buys nothing at 105 MB. int8, or vec0 `chunk_size`, is the better size
  lever.
- **Fusion stays at k = 60, 1:1, depth 60.** The vector-leaning signal is borderline (open item).
- **`EMBED_SECTIONS` stays unset.** Dropping `changes` bought nothing, and q19 lost its only hit.

**Deviations from PLAN.md / the prompt**

1. **45 questions**, not ~40.
2. **Two scopes.** `keyword-doc` can only return sessions, so a single all-kinds table would
   penalise it on the 8 project/doc questions. The sessions-only table is the fair comparison.
3. **Paired bootstrap intervals** on every comparison, and in `--compare`: added because one question
   is worth 0.02 at n = 45.
4. **`--strategy` defaults to both card and centroid.** Passing it narrows the run to one.
5. **The what-ifs ran on scratch copies.** `EMBED_SECTIONS` and `EMBED_DIMS` were measured end to end on
   `sqlite3 .backup` copies (via `STAR_DB_PATH`) rather than on `data/star.db`. The drop and the rebuild
   are both offline.
6. **Extra lab rows.** `lab:quant` gained an int8 `'unit'` row, a `chunk_size=256` row and a
   binary → int8 rescore. `lab:mrl` gained 128 dims, a Δcos column and a Similar-block check.
7. **An `embed.ts` fix beyond the Boundaries**, found while testing on a copy. A reconcile that only
   drops sections printed "Nothing to embed." and returned before recording `meta.embed_sections`, so
   the meta described sections the index no longer held. The eval now also reads the sections from
   `chunks`.

**Verification beyond the gate**

- **Offline behaviour.**
  - Uncached questions with an unreachable endpoint fail with a VPN hint.
  - `--systems keyword-doc,keyword-chunk` runs offline, and cached questions need no network.
  - `eval/questions.example.jsonl` runs.
- **Scratch copies.** `embed --rebuild` to 1024 and to 256 kept and truncated all 5,767 vectors with
  no network. `EMBED_SECTIONS=card,summary,decisions,next` removed 1,142 chunks with "Nothing to
  embed.".
- **The real index is untouched** (2560, all sections), and `npm run search -- "LDAP login"` ranks
  exactly as note 02 documents.
- **vec0 `chunk_size` measured.** 1024 → 80.3 MB, 512 → 65.2, 256 → 60.3, 128 → 57.7, 64 → 57.1; the
  floor is 56.3 MB of floats.

**Findings for later sessions**

- **Session 6 (atlas).** The card vectors stay 2,560-d. The Session 4 calibration (median nearest
  card 0.72) still holds, and quoting it is safe.
- **Session 12.**
  - Add `hybrid+graph` to `SYSTEMS` in `scripts/eval-retrieval.ts`.
  - `rrfFuse`'s named lists and `weights` take a third list as-is.
  - Re-test rrf-k 10 / weights 1,3 there.
- **Session 13.** The LoRA holdout must resolve `expect.sessions` through `session_files` the way
  `loadQuestionSet` does, or ids could drift after a rebuild.
- **Keyword-chunk is weak on paraphrases** (recall@10 0.56, MRR 0.38). Stop-word removal in the OR
  query (a Session 3 finding) is still untested.
- **Unjudged items.** Hybrid's #2 for q05 (the marvin-base brief's "Key decisions") partly answers
  the question but isn't expected. That is worth a look when the set is next revised.


### Session 6: Atlas (✅ 2026-09-19)

Summary: `.planning/sessions/2026-09-19-atlas-umap-kmeans.md`. Three commits: `5938db3` (planning
housekeeping, below), `0d23fd3` (code and docs, deployed with `npm run deploy`, whose preflight passed
without a self-heal), then this log, the summary and the PLAN updates. `npm run push:db` shipped the
DB with the atlas tables.
Runtime: opus/max (autopilot attempt 1)

**What landed**

- **`scripts/atlas.ts` (`npm run atlas`)**: card vectors → exact 15-NN by dot product → umap-js
  (`setPrecomputedKNN`, `mulberry32(seed)`, nNeighbors 15, minDist 0.1) → principal-axis turn, [0, 1]
  scaling → k-means++ (on the map; `--cluster-space hd` in 2,560-d) → LLM names → `atlas_points` +
  `atlas_clusters` + `meta.atlas_*`. Flags: `--level card|chunks`, `--clusters N`, `--cluster-space`,
  `--labels wanda|lmstudio|none`, `--relabel`, `--seed`. It prints the neighbourhood-kept share and a
  far-distance Spearman ρ.
- **`src/lib/atlas/`**: `kmeans.ts` (k-means++, Lloyd, restarts, `mulberry32`), `queries.ts`
  (`getAtlasPoints`, `getAtlasClusters`, `getAtlasMeta`, memoised `getAtlas` with cluster colours; all
  return nothing on a DB without atlas tables), `palette.ts` (series tokens, `CLASH` / `FLOOR` pairs
  from the dataviz validator, `clusterContacts`, `assignClusterSlots`, the month window).
- **`/atlas`** (server, plain GET): `q` (hybrid, top 60, hits ringed and the rest dimmed), `color`
  cluster|category|month|project, `project`, `category`, `cluster` (focus); a server-rendered legend and
  cluster list that work without JS; an empty state before the first `npm run atlas`.
- **`src/components/atlas/AtlasMap.tsx`**: a dependency-free canvas island. The view is one
  `ctx.setTransform`; wheel zoom about the cursor (non-passive listener, page scroll untouched); drag
  pan; double-click or "Reset view"; `+`/`-`/arrows/`0` keys; hover pick within 6 px; a positioned
  sibling tooltip; click → `router.push`; haloed cluster labels with collision skipping and a toggle.
- **Chrome**: `--series-1..8` (+ `--color-series-*`), NAV "Atlas" (`MapIcon`), `help_content/atlas.md`
  (order 4; the other help docs renumbered), an Atlas line in the injected `basics.md` primer (1,708 of
  1,800 chars), the `describePage` branch for `/atlas`.
- **Pipeline**: `sync-data.sh` re-maps the atlas after embed ran, or when `atlas_points` is empty; a
  failure warns and the old map ships. `umap-js` is a devDependency (script-side only); the lockfile was
  regenerated in `node:22-slim` after the mac `npm i` dropped `@emnapi/*` again.
- **Docs**: `docs/lab/03-atlas.md` (six sections; observations, experiment table), the lab README
  (index, commands, 7 glossary terms, centroid extended), CLAUDE.md, README.md.

**Deviations from PLAN.md / the prompt** (PLAN §1, §2 and §3 now carry the facts)

1. **Eight series tokens, not ten.** The dataviz skill allows eight categorical hues and forbids
   generated ones.
2. **Cluster colours are map colouring.** 13 clusters exceed eight hues, and a scatter keeps only three
   apart all-pairs. Clusters on the map are contiguous and labelled, so only touching clusters need
   validated pairs (tier 2 reached on the real map).
3. **Category mode shows one category at a time** (its badge colour against `--cell-0`, picked from
   the legend; default the largest), not a hue per category: 11 categories on a scatter fail the
   gates. This added a `category` param.
4. **Search hits are ringed in `--ink`, not `--accent`**: `--accent` is `--series-1`'s blue, so rings
   vanished round hits in blue regions.
5. **Additions:** exact kNN instead of umap-js's NN-descent (and it feeds the preservation metric);
   the principal-axis turn; label reuse by Jaccard and `--relabel`; duplicate-label retries; a fallback
   name; the `cluster` focus param; the empty state; keyboard controls; `meta.atlas_params`.
6. **The project select lives in project mode only.** Category focus comes from the legend links;
   the search form keeps the current mode.
7. **Housekeeping commit `5938db3`:** Kam's session-9 profile change (fable → opus) is committed, and
   the prompt body and PLAN §5 now match it. `.planning/*/autopilot/` is gitignored: the runner's
   logs left the tree dirty, so `deploy.sh` refused to ship.
8. **No `npm run sync`.** Ingest on a scratch copy showed 11 new sessions to enrich, which needs LM
   Studio's 26B model. The gate asks for `push:db`, so the atlas shipped with the DB as it was (1,117
   sessions). The sync hook was tested in isolation (the three cases below).

**Verification beyond the gate**

- **Browser (playwright-core + headless Chromium).** The shared Playwright MCP browser was locked by
  another process, so a local `playwright-core` drove the checks at 1280 × 900 @2x, on the dev server,
  a `STAR_READONLY=1` `next start` over a `journal_mode=DELETE` snapshot, and the box.
  - Hover shows "title / Session · TransMeet · date / cluster"; a click opens `/sessions/868`.
  - Wheel zoom leaves the page scroll unchanged, a drag pans without navigating, and a double-click
    restores the first render pixel for pixel. The labels toggle works both ways.
  - With JS off, the legend and cluster list render.
  - On the box: `?q=diarization` → "44 of the top 44 hybrid hits" (the container embeds queries); the
    console is clean (the pixel reads ran in a separate page); `docker logs` show no sqlite-vec warning.
- **Empty state.** A read-only DB without atlas tables renders "No atlas yet" (200). So did the box,
  between deploy and `push:db`.
- **Experiments on scratch copies**: `--cluster-space hd` (contiguity 80.8%, colouring falls to tier 0),
  `--clusters 8` / `16`, `--seed 7` (47.6% kept; 10 of 13 clusters match seed 42, so their names were
  reused). `--level chunks` renders 5,767 points (1.4 MB page).
- **The `sync-data.sh` atlas step, run in isolation**: EMBED_RAN=0 with a map → skip; EMBED_RAN=1 →
  re-map with 13 of 13 names kept and no LLM call; no atlas tables → map and 13 Wanda names.
- `npm run build` is clean; the copilot's `search_help` finds the atlas doc, and the primer isn't
  truncated.

**Findings for later sessions**

- **Session 10 (`--kg-*` tokens) and 11 (GraphView).** A force graph is an all-pairs form like a
  scatter: node types interleave, so the dataviz gates hold for three hues at most. Plan for secondary
  encoding (shape or size per type, labels, the legend), or give colour to few types. Map colouring
  doesn't transfer, because node types aren't regions.
- **Sessions 8–9 and 12.** The embedding space is project-first: 67% of an item's 15 nearest neighbours
  share its project, partly because every card starts with its project's name. Cross-project similarity
  (entity merges by embedding, GraphRAG neighbours) will be dominated by same-project items unless the
  text embedded for those purposes leaves the context header out.
- **Next `npm run sync`**: 11 sessions are on disk and not yet ingested (1,117 → 1,128). The sync
  enriches them (LM Studio), embeds about 60 chunks and re-maps the atlas, so regions will move a
  little and changed clusters will be renamed.
- **Untested paths.** `--labels lmstudio` was never run (it needs the 26B model loaded; it asks one
  cluster at a time with 2,500 tokens). Wheel zoom captures the page's scroll while the pointer is over
  the map, as the plan specifies.

### Session 7: Graph schema + deterministic build (✅ 2026-09-19)

Summary: `.planning/sessions/2026-09-19-graph-schema-deterministic-build.md`. One commit (code, docs,
this log). No deploy and no `push:db`: there is no UI yet, and the local star.db holds the kg tables.
Runtime: opus/high (autopilot attempt 1)

**What landed**

- `src/lib/kg/types.ts`, `schema.ts` (`KG_DDL`, `initKgSchema` from `initSchema`, `rebuildKgFts`),
  `norm.ts` (`normName`, `canonicalKey`, `verifyQuote` + `quoteScore`/`normQuoteText`).
- `tech.ts` exports `TECH_LABELS` (69) and `KEYWORD_TECH`; `PROJECT_LINK_RE` moved to
  `src/lib/copilot/shared.ts`.
- `config/kg-overrides.json` (forkOf POCMatomo/matomo-tags → matomo, both verified in `projects`).
- `scripts/build-graph.ts` (`npm run graph:build`), `graph:extract` stub, `graph`,
  `scripts/lab/kg-norm-check.ts` (`npm run lab:kg-norm`, 24 cases).
- `docs/lab/06-knowledge-graphs.md` (six sections), lab README (index, commands, 5 glossary terms,
  provenance extended).

**Gate**

| Check | Result |
|---|---|
| Nodes | 114 Project + 57 Technology + 44 Knowledge + **1,117** Session (ingest moved on from 1,087) ✓ |
| `tech` USES = Σ labels over projects | 783 = 783 ✓ |
| SIBLING_OF | **6** = 2 × Σ C(n,2): ebot×2, summit×2, techstack×2, sovereign-translate×1 (`open-translate` isn't in the DB) ✓ |
| FORK_OF = `forkOf` entries | 2 ✓ |
| link MENTIONS Σweight | 122 (107 edges; 0 links to unknown slugs) ✓ |
| Re-run identical | stats output and per-type counts / degree sums / edge weight sum / alias count diffed: identical ✓ |
| `npx tsx scripts/lab/kg-norm-check.ts` | 24/24 ✓ |
| `npx tsc --noEmit && npm run lint` | clean ✓ |
| Note | `docs/lab/06` six sections; glossary updated ✓ |

**Deviations from PLAN.md / the prompt** (PLAN "As built in Session 7" carries the facts)

1. Technology nodes are the labels *in use* (57), not all of `TECH_LABELS` (69).
2. `normName` also drops accents and folds `x.js`/`x js` → `xjs`; without that the prompt's own
   Next.js/NextJS/nextjs case fails.
3. Alias tiers (slug > name > group > link text; label > keyword), with same-tier ties between nodes
   dropped and printed (6 today). Keyword aliases are expanded from the `KEYWORD_TECH` regexes.
4. `degree` = distinct neighbours over entity–entity edges; Session/Knowledge nodes get 0.
5. SIBLING_OF is 6, not 8 (see gate). Seeds are not materialised as nodes.
6. Added `lab:kg-norm` npm script; `build-graph.ts` self-checks its counts and exits 1 on mismatch.

**Findings for later sessions**

- **Session 8**: `REL_PAIRS`/`relAllows` and `verifyQuote(quote, {summary, decisions, …})` (returns the
  field) are ready. The `graph:extract` stub is an `echo` in package.json. Replace it.
- **Session 9**: `regexSurfaces` yields some prefix aliases (`diariz`, `https certificat`, `ldap s`),
  harmless for exact keys. The dropped ambiguous aliases (e.g. the Matomo name, "ebot") are the cases
  resolution must not merge.
- **Session 10**: read-only opens never run `initKgSchema`. Queries must tolerate missing kg tables
  until a `push:db` ships them, as the atlas queries do.

### Session 8: Graph extraction (✅ 2026-09-19)

Summary: `.planning/sessions/2026-09-19-graph-extraction-wanda.md`. One commit (code, docs, this log).
No deploy and no `push:db`: there is no graph UI yet, and the local star.db holds the 1,117 `kg_raw` rows.
Runtime: opus/max (autopilot attempt 1)

**What landed**

- **`scripts/extract-graph.ts`** (`npm run graph:extract`), prompt `kg-v1`.
  - The system prompt's relation lines are rendered from `REL_PAIRS`. The request is a strict
    `response_format: json_schema` with `max_tokens` 2000, and a reply that doesn't parse is asked
    once more at 4000.
  - It has a resumable worklist, progress with an ETA, and a drop report.
  - Flags: `--session`, `--stats` (offline), `--dry-run`, `--force`, `--no-schema` (which adds a
    `SHAPE` line).
  - Guards: a VPN preflight, and a refusal of more than 25 sessions against a local URL.
- **`validateExtraction` + `hasPersonalData`** (`src/lib/kg/norm.ts`, pure). It stores a
  `StoredExtraction` (`types.ts`): kept entities and relations (with `field`, and `was` on
  downgrades), the dropped relations and why, and stats.
- **`chatComplete`** in the shared client. `chatOnce` delegates to it, and its request bodies were
  verified byte-identical.
- `lab:kg-norm`: 37 cases.
- Docs: note 06 has its Extraction parts in all six sections, with 3 new glossary terms. CLAUDE.md
  and the README carry the commands and the gotcha.

**Gate**

| Check | Result |
|---|---|
| `--dry-run --limit 1 --project star` | explains "Star doesn't index itself". The stand-in `--project marvin-base` prints a sane prompt ✓ |
| `--limit 25` on Wanda | marvin-base 25 in 4.0 min, nexusos 25 in 3.2 min, 0 failed ✓ |
| 5 rows inspected (212, 224, 226, 259, 265) | real entities and verbatim quotes; no people, even in "People Page CRUD" (265) ✓ |
| Quote-drop rate | **1.4%**: `SUM(dropped_relations)` 150 of 10,842 proposed, over 1,117 rows ✓ |
| `json LIKE '%@%'` | 45 rows, **0 emails**. All explained: npm scopes, decorators, CSS at-rules, versions, a Mattermost bot handle, a sample `@bob` in a bug report ✓ |
| Author names | 0 author words in any entity name or description; 1 entity and 8 relations dropped for privacy ✓ |
| Re-run | "Nothing to extract: 1,117 sessions have a kg-v1 row. pending=0" ✓ |
| `--force --limit 3` | re-asked exactly 73, 74 and 372; the other 1,114 rows are byte-identical to the snapshot ✓ |
| `npx tsc --noEmit && npm run lint` | clean ✓ |

**Batch:** 1,067 sessions in 130.8 min at concurrency 8, 0 failures. 1,804,001 prompt + 1,155,144
completion tokens, about 147 completion tokens/s. The full table (with iteration rows and re-asks)
holds 1,884,865 + 1,209,544 tokens.

**Deviations from PLAN.md / the prompt** (PLAN §1, §2 and §5 now carry the facts)

1. **Stand-ins for `star`**: marvin-base and nexusos (the open item's default).
2. **131 min, not 70–100.** The model decodes at 15–18 tok/s per request, and concurrency stayed at
   8 because Wanda is shared.
3. **No prompt iteration was needed**: 0.8% and 0.4% quote drops on the first pass. Two ideas were
   measured and rejected: a compact-JSON instruction (ignored under the grammar) and a "projects named
   in this log" hint (project names match generic words: "management", "claude.md", "network").
4. **`kg_raw.json` is the validated reply**, with `dropped`, `stats` and `was`, rather than the raw
   text. The schema comment is updated. `dropped_relations` counts quote failures only.
5. **Additions beyond the prompt:**
   - the flags `--session` and `--stats`;
   - the preflight and the local-URL guard;
   - the privacy screen also covers `user@host`, credential-shaped tokens (incl. `hf_…`) and quotes;
   - an npm-scope `@` is stripped from names;
   - the current project's name or slug resolves to the Project;
   - leftover input budget goes back to cut sections;
   - the title is sent as a quote field.
6. **`--no-schema` `SHAPE` fix.** Try 5 found that without the schema the model names the relation
   `type`, so every relation fell to RELATES_TO. The kg-v1 (schema) prompt was verified unchanged,
   so there was no version bump.

**Findings for later sessions**

- **Session 9:**
  - **Downgrades.** 944 (8.9%) were kept as RELATES_TO with `was`. The main ones are USES
    Component→Concept (183), DEPENDS_ON Component→Concept (93), USES Project→Concept (93), PART_OF
    Project→Component (81, the direction reversed) and DECIDED Project→Concept (80, a decision typed
    as a Concept). Widening `REL_PAIRS` or retyping needs no re-extraction.
  - **Surface variants.** Some names get different keys, e.g. "Node Intake page" (32 sessions) and
    "NodeIntakePage" (28). Some projects are typed as something else ("sovereign-translate" as a
    Technology).
  - **Technology names.** 45% of them are off the labels: Playwright 96, vLLM 33, Prisma 22,
    LiteLLM 19, Traefik 18, Caddy 14, k3s 12. A model is typed as a Technology ("qwen3.8-27b").
  - **Names with `@`** (`@dnd-kit`, "Use @tailwindcss/vite plugin") must be cleaned before the gate's
    `name LIKE '%@%'` check.
  - The input is 11,374 entities and 10,649 relations, about 10 of each per session.
- **Session 10:** 61 kept quotes mention "Kam" in verbatim session text; they are not entities. The
  `kamstar.net` hostnames are an open item.
- **Session 12:**
  - With nothing pending, `graph:extract` makes no network call and ends `pending=0`. Each new session
    costs about 7 s at concurrency 8, and a cold full run about 2¼ h. The sync gate should count
    first (`--dry-run`'s last line).
  - A re-ask isn't deterministic: session 73 gave 10 relations, then 12, at temperature 0.1.
- **Untested:** `--no-schema` against LM Studio itself; it was run on Wanda only.

### Session 9: Entity resolution (✅ 2026-09-19)

Summary: `.planning/sessions/2026-09-19-entity-resolution.md`. One commit (code, config, docs, this
log). No deploy and no `push:db`: there is no graph UI yet, and the local star.db holds the resolved
graph (8,884 nodes, 21,284 edges, 22,022 mentions).
Runtime: opus/max (autopilot attempt 1)

**What landed**

- **`src/lib/kg/resolve.ts`** (pure, `resolveGraph(input, params, embed?)`). It covers seeds (with
  project name parts), types, keys, units, the embedding merge and assembly. Its guards are the
  lexical guard (words, containment, numbers, "X-compatible is not X"), the co-occurrence guard,
  seeds, `split` and the 12-unit cap. Every pair decision goes in the report. The seed and alias
  builders moved in from `build-graph.ts`.
- **`scripts/build-graph.ts`**: the deterministic layer plus the LLM layer in one transaction; the
  knobs; a knob run prints a side-by-side with the defaults; the full report; 14 self-checks;
  `kg-resolution.json` beside the DB; `meta.kg_prompt_version` / `kg_params`.
- **`scripts/lib/embed-cache.ts`** (`data/kg-embed-cache.sqlite`, laptop-only).
- **Labs**: `scripts/lab/kg-merges.ts` (`lab:kg-merges`) and `scripts/lab/kg-resolve-check.ts`
  (`lab:kg-resolve`, 32 cases).
- `types.ts`: `EDGE_SOURCES` gains `embed` (SAME_AS under `--link-not-merge`).
- `config/kg-overrides.json`: 1 `merge` (meet → gx10-meet), 1 single `split` (`dev server`) and
  9 `split` pairs.
- Docs: `docs/lab/07-entity-resolution.md` (six sections, the 20-sample table, the ladder, the knob
  deltas); the lab README gets its index, commands and 7 glossary terms; the note 06 header;
  CLAUDE.md, README.md and PLAN (§1, §2 "As built in Session 9", §3 rows).

**Gate**

| Check | Result |
|---|---|
| `docs/lab/07` six sections; glossary | ✓ (entity resolution, alias, union-find, blocking, lexical guard, co-occurrence guard, over-merge) |
| `graph:build` < 2 min cold, seconds warm; `how` histogram, type/rel tables, top-20 printed | **86.8 s cold** (84.2 s embedding 7,665 texts, 120 requests), **2.4 s warm** ✓ |
| 20 `embed:*` merges sampled (seed 7), ≥ 90 % the same entity | **20/20** by my reading (source text checked for #2, #6, #17, #19, #20). Blind second rater (fresh Claude, no tools, 3-way): 12 SAME, 7 BORDERLINE (granularity), 1 DIFFERENT (#3 "uvicorn backend" / "uvicorn"), so 19/20 counting borderlines as same ✓ |
| Isolated LLM nodes < 15 % | **159 of 7,546 (2.1%)** ✓ |
| Top-20 contains the expected hubs | Overall: 19 projects + Docker (each project owns its components, decisions and problems; NexusOS 876 stands in for star). Projects aside: Docker, TypeScript (#2), React, Node.js, Python … SQLite #13, Next.js #14. LM Studio #48 (11 edges): Star's sessions aren't indexed. The copilot → NexusOS's "AI Copilot" (the open item's default) ✓ |
| `name LIKE '%@%'` = 0 | **0** ✓ (1 session title cleaned: "`@`-prefixed username") |
| `--link-not-merge`, `--no-lexical-guard` recorded with deltas | 0 merges + 57 SAME_AS; +25 merges. All 12 knobs are in the note's table ✓ |
| `npx tsc --noEmit && npm run lint` | clean ✓ (also `lab:kg-resolve` 32/32, `lab:kg-norm` 37/37) |

**Deviations from PLAN.md / the prompt** (PLAN §1, §2 and §3 carry the facts)

1. **The tech-map aliases only spellings of a label.** `extractTech` maps category members
   (Playwright → Testing, Traefik and Caddy → Reverse Proxy), so the literal rule would have been an
   over-merge. 49 members (270 mentions) stay their own nodes with a `RELATES_TO` (source `tech`) edge
   to the label, and `--tech-map-members` is the literal rule. Seed keyword aliases are filtered the
   same way (`isTechVariant`). "≥ 2 labels → drop" applies only to list-shaped names: the corpus had
   3 multi-label names and none was a list ("React Query", "Playwright MCP").
2. **Two guards beyond the spec's lexical one:** the co-occurrence guard (20 of 20 blocked merges
   wrong) and "X-compatible is not X" in the lexical guard. The lexical guard also checks that numbers
   agree.
3. **Thresholds:** Component 0.86 → 0.88 and Concept 0.85 → 0.86. The rest are as planned. The
   ladder is in note 07: Component precision is flat, so 0.88 is a precision-first trade (18 right
   merges for 3 wrong).
4. **Additions to the type step:** unknown Projects → ExternalSystem (spec), plus a name that is a
   catalog project's slug or name → that Project (18 names), and one type per name across Technology,
   ExternalSystem and Concept (32 names). Project seeds gained name parts, and the session's own
   project name wins over aliases. That fixed "Astrolabe" and the three "CLAUDE.md" projects: a guard
   now throws if two seeds meet in a unit.
5. **Compact fold** (`compactName`) in the exact step: "NodeIntakePage" = "Node Intake page".
6. **Overrides:** `split` covers the compact and plural folds too (single entries); `ban` and
   `retype` apply to stored rows; `merge` is `[from, to]` pairs.
7. **The cluster cap counts units**, not raw keys, so a seed with many exact aliases still accepts
   embedding merges.
8. **Node and edge semantics:** a deterministic node keeps `session_count` and dates and gains
   `mention_count`. Node mentions carry no quote (edge mentions do). Session → node `MENTIONS` edges
   (10,266) skip the session's own project. An LLM relation repeating a `tech` edge joins it (233).
   The `tech USES` self-check now filters `rel = 'USES'`.
9. **The cache is bigger than planned:** ~78 MB for the default recipe (the plan guessed 30–40 MB),
   and 232 MB of vectors with the recipe experiments.
10. `.gitignore` needed no new line (`data/` covers the cache); only its comment changed.

**Findings for later sessions**

- **Session 10:**
  - Project nodes carry the catalog's names ("Capacity Crunch - playable walkthrough demo", three
    "CLAUDE.md"s). Node pages may want the name part (`projectNameParts`) or the slug.
  - `kg_mentions` has 10,649 edge rows with quotes and 11,373 node rows without.
  - Every entity node also has Session → node `MENTIONS` edges; hide doc edges by default.
  - `kg_aliases.how` explains each alias ("also seen as").
  - Read-only opens still don't create kg tables until a `push:db` ships them.
- **Session 11:** 21,284 edges, 10,266 of them Session MENTIONS. The overall top 20 is all projects,
  so the island should size by degree with projects aside, or cap project radius.
- **Session 12:**
  - `graph:build` needs Wanda only for unit texts it hasn't cached: new sessions cost a few seconds.
  - `--no-embed-merge` is the offline fallback, but it changes the graph (55 fewer merges). The sync
    gate should prefer "skip the build" over a degraded build when Wanda is down.
  - `kg_params` records the knobs, so a push can be checked.
- **Everyone:** after a big sync, re-read the merges (open item). The method alone is ~86% precise.

### Session 10: Graph read API + node pages (✅ 2026-09-19)

Summary: `.planning/sessions/2026-09-19-graph-read-api-node-pages.md`. One commit (code, docs, this
log). No deploy and no `push:db`: nothing in the DB changed, only new code that reads the existing
`kg_*` tables.
Runtime: sonnet/high (autopilot attempt 1)

**What landed**

- **`src/lib/kg/queries.ts`**: an in-process cache of `kg_nodes`/`kg_edges`/`kg_aliases` keyed by DB
  mtime (like `copilot/catalog.ts`); `resolveNode` (id → `canonical_key` → `alias_key` →
  `kg_nodes_fts` top 5); `getNode`/`getNodeEdges` (aliases with `how`, home project, in/out edges
  sorted by weight); `getNeighbours` (BFS to a depth, sorted, capped); `getGraphSlice` (ego BFS from
  a `focus` or a resolvable `project`, else the filtered induced subgraph; capped at 400 nodes /
  1,200 edges, weakest edges dropped first then lowest-degree nodes, `truncated` reported);
  `findPath` (unweighted BFS, per-hop `evidenceCount` + one sample session); `getEntityTimeline` /
  `getEdgeEvidence` (dated, quoted sessions); `getEntitiesForSessions` (batch, for Session 12).
  Degrades to empty on a DB without the `kg_*` tables, same contract as `atlas/queries.ts`.
- **`/graph/[id]`**: badge, name, description, home project, first/last seen, session/mention/degree
  counts, "also seen as" aliases (tooltipped with `how`), `<AskButton>`, `<RegisterEntity kind="node">`,
  edges grouped by relation (outgoing/incoming), an Evidence list of dated sessions with quotes. A
  slot comment marks Session 11's ego mini-graph.
- **`/graph`**: a plain GET filter form (type checkboxes, project select, depth 1–3, min edge
  weight, "include sessions & knowledge docs", a "find a node" field via `resolveNode`), a stats
  line, a "Top nodes in view" table, the legend. A slot comment marks Session 11's `GraphView`.
- **Project page**: a "Graph neighbourhood" chip row (≥ 3 neighbours to render) linking to
  `/graph?project=<slug>` and to each neighbour's node page.
- **Chrome**: NAV `/graph` (`ShareIcon`); `--kg-project/-technology/-component/-concept/-decision/
  -problem/-external/-doc` in `globals.css` (+ `--color-kg-*`); `src/components/graph/{NodeBadge,
  GraphLegend}.tsx` (server); `PageEntity.kind` gains `"node"`; `describePage` branches for
  `/graph` and `/graph/<id>`; `help_content/the-graph.md` (order 5; technologies/the-copilot/glossary
  renumbered 6/7/8).
- **Docs**: `docs/lab/06` gains a "Reading the graph" Try item and 2 Quiz questions, and the
  walkthrough prompt's file/topic lists are extended.

**Gate**

| Check | Result |
|---|---|
| JS disabled: `/graph`, `/graph?project=…&depth=2`, `/graph?q=…`, `/graph/<id>` | curl (no JS engine at all) shows the form, table, legend, node details, edges and evidence with working links ✓ |
| `getGraphSlice` caps + `truncated` | default overview 400/1087 truncated; `?project=nexusos&depth=2` 400/849 truncated; `?q=sqlite` 400/747 truncated ✓ |
| `findPath` with per-hop evidence | `findPath('nexusos', 'typescript')` → NexusOS -USES(107, sample session)→ TypeScript ✓ |
| `resolveNode("nextjs")` | resolves via alias to `Technology:Next.js` (id 142) ✓ |
| `npx tsc --noEmit && npm run lint` | clean ✓ |
| `npm run build` | clean; `/graph` and `/graph/[id]` both listed as dynamic routes ✓ |

**Deviations from PLAN.md / the prompt** (PLAN "As built in Session 10" not yet added — see below)

1. **No `star` project**, per the standing open item: `findPath` and the project-scoped gate checks
   ran against `nexusos` instead (see the open-items update above). `/graph?project=star&depth=2`
   was also checked directly and degrades cleanly (0 nodes, "no nodes match" message, no error).
2. **`GraphNode` gained `mentionCount`/`firstSeen`/`lastSeen`** (Session 7 defined it without them,
   even though the schema always had the columns). Checked first that nothing else in the repo
   constructs a `GraphNode` literal, so this was additive, not breaking.
3. **`resolveNode`'s exact step checks `kg_nodes.canonical_key` directly, not only `kg_aliases`** —
   a node's own canonical form isn't guaranteed to also be a stored alias row.
4. **`GraphSliceOpts.project` needed two different ids**: `kg_nodes.project_id` is `projects.id`
   (used to filter the unrooted/induced-subgraph mode), while the ego-BFS `focus` fallback needs the
   project's own `kg_nodes.id` (via its canonical key). The prompt's wording didn't distinguish
   these; getting it wrong would have silently filtered nothing.
5. **`--kg-*` fails the dataviz validator's all-pairs CVD gate** (checked with
   `scripts/validate_palette.js`, dark mode, `--cell-0` surface) — same as `--series` and the project
   `CATEGORY_COLORS` before it. Kept, because `NodeBadge` always pairs the colour with an icon and
   the type name (never colour alone), the same precedent `CategoryBadge` already ships under.
6. **A small helper beyond the Do list**: `getNodeEdges` (all edges touching one node, split by
   direction) — the node page needs direction to group into "outgoing"/"incoming", which
   `getNeighbours` alone (undirected, deduplicated) can't give it.

**Findings for later sessions**

- **Session 11**: the slot comments in `/graph/page.tsx` and `/graph/[id]/page.tsx` mark exactly
  where `<GraphView>` goes. `getGraphSlice`/`getNeighbours`/`getNode` are ready to feed it as-is.
- **Session 11 (form UX)**: unchecked HTML checkboxes aren't sent at all, so `/graph`'s type filter
  can't distinguish "every box unchecked" from "the form was never submitted" — both look like a
  bare visit and fall back to the default trio. Not worked around here; worth a client toggle if
  Session 11 touches the form anyway.
- **Session 12**: `getEntitiesForSessions` exists for GraphRAG. `describePage`'s `/graph` and
  `/graph/<id>` context strings say "there is no graph tool yet" — update them once one exists, or
  the copilot's page context will keep steering the model to `search_sessions`.

### Session 11: GraphView island + `/graph` (✅ 2026-09-19)

Summary: `.planning/sessions/2026-09-19-graphview-island.md`. One commit (code, docs, this log),
then `npm run deploy` **and `npm run push:db`** — plus a follow-up commit correcting this log, since
the deploy can only run on a clean tree and so happens after the commit. The `push:db` was not
planned: Sessions 7–10 built the `kg_*` tables but never shipped them (each correctly noted "no UI,
no deploy"), so the box's `star.db` still predated the graph and `/graph` served an empty page while
`/graph/<id>` 404'd. Nothing else in the DB changed.
Runtime: opus/max (autopilot attempt 1)

**What landed**

- **`src/components/graph/GraphView.tsx`** (client island, props `{nodes, edges, focusId?, height,
  labelMin?, projectNames?, label?}` — the `GraphSlice` shape plus presentation): d3-force with
  `forceLink` (distance `40 + 20/log2(2+weight)`), `forceManyBody` (`−40·(1+log2(1+degree))` on the
  node's degree *in this slice*), `forceCollide(r+2)`, `forceCenter(0,0)` and weak `forceX/forceY`;
  300 pre-ticks run synchronously before the first paint, and under `prefers-reduced-motion` it is
  ticked to `alphaMin` and never animates. The layout lives around the origin and is fitted into the
  canvas by the same `fit()` model `AtlasMap` uses, so a resize only changes the view transform.
  Node radius `4 + 2·log2(1+mentions)` (+2 for Project, capped 22), edge width
  `0.6 + 1.2·log2(1+weight)` (capped 6), structural edges (SIBLING_OF/FORK_OF) dashed, edge stroke
  `--hairline` and `--ink-3` when lit. Pan/zoom is `{k, tx, ty}` via `ctx.setTransform` (wheel zooms
  about the cursor, clamped 0.2–6, non-passive listener); node drag sets `fx/fy` with
  `alphaTarget(0.3)` and releases on pointer-up; hit-test is `simulation.find(…, 12/k)` then a
  point–segment test at `4/k` for edges. Labels are drawn for `degree ≥ labelMin`, `k ≥ 1.6`, or
  hover/selection/focus — then only if they miss every label already placed. Keyboard: `+`/`-`/`0`,
  arrows, Escape.
- **`src/app/graph/actions.ts`** + **`src/components/graph/cards.tsx`**: `nodeCard(id)` /
  `edgeCard(id)` return *rendered* JSX (`createElement(NodeCard | EdgeCard, …)`), the pattern
  `src/app/latest-actions.ts` set. The node card is badge + description + counts + the 3 heaviest
  neighbours; the edge card is both endpoints, "evidenced by N sessions" and up to 3 dated session
  links with their quotes. Descriptions and quotes go through `MarkdownInline` **on the server**.
  The island fetches 200 ms into a hover (immediately on selection) and caches by id.
- **`src/components/graph/tokens.ts`**: `NODE_TYPE_TOKEN` / `NODE_TYPE_LABEL` / `nodeTypeColor`
  lifted out of `NodeBadge`, so the island can read the token *names* without dragging heroicons
  into the client bundle. `NodeBadge` re-exports all three, so no other call site changed.
- **`src/lib/kg/queries.ts`**: `getEdge(id)` (edge + both endpoints, off the cache) for `edgeCard`,
  an `edgeById` index, and `maxNodes`/`maxEdges` on `GraphSliceOpts` so an ego graph can cap at 60
  instead of the page-level 400.
- **Pages**: `/graph` renders the map (`height={640}`, `labelMin={8}`) above the existing stats
  line, table and legend; `/graph/[id]`'s Session 11 slot became a "Neighbourhood" section (depth 1,
  ≤ 60 nodes, `height={320}`, "Two hops out →"); the project page's "Graph neighbourhood" section
  gained the same mini-map above its chips, which stay as the no-JS fallback.
- **Docs**: `docs/lab/06` gained the "Reading the graph" What & why (force layout vs the atlas's
  projection, a table of what every mark encodes, the once-only layout, LOD, d3-force vs a wrapper,
  why the cards are server-rendered JSX, the transform rule), Predict 7–9, Try 8–10, Quiz 11–12 and
  three Read entries; `docs/lab/README.md` marks note 06 ✓ and gains four glossary terms;
  `help_content/the-graph.md` gained a "The map" section.

**Gate**

| Check | Result |
|---|---|
| `docs/lab/06-*.md` extended | "Reading the graph" in What & why / Predict / Try / Quiz / Read; walkthrough prompt extended ✓ |
| `/graph`, `/graph/<id>`, project page: canvas renders | 197n/798e overview, Docker's ego 60n, nexusos's ego — all painted ✓ |
| Hover cards load with evidence | node: name/description/counts/neighbours; edge: `pptx-harness — FasterPPT USES pytest · Evidenced by 2 sessions` + dated links + quotes ✓ |
| Drag / zoom / click / double-click | drag moves the node and its neighbours follow; wheel zooms about the cursor; click selects (non-neighbours dim, panel with "Open node page" / "Centre here"); double-click → `/graph?focus=36&depth=2` ✓ |
| No console errors | zero across `/graph`, `/graph/120`, `/graph/36`, `/projects/nexusos`, `?project=nexusos&depth=2`, `?types=Problem,Decision&min=1` ✓ (two were found and fixed — see below) |
| No-JS fallback | curl (no JS engine): the map is a one-line notice, the form/table/legend/chips render as before ✓ |
| `.tip` elsewhere unaffected | 164 `.tip` elements on a project page, 0 with a computed transform ✓ |
| `npm run build` | clean ✓ |
| Docker build with `d3-force` in `dependencies` | `docker build` clean locally, sqlite-vec smoke test passes in the build stage ✓ |
| `npm run deploy` → pages + hover cards on the box | ✓ after `push:db`: `/graph` draws 197n/798e through the TLS gateway, a hover fetches its card ("Starlette · The web framework whose ETag derivation logic…", 3 sessions, pptx-harness), a click opens the panel — **no "Invalid Server Actions request"**, 0 console errors, 0 responses ≥ 400 |
| `npx tsc --noEmit && npm run lint` | clean ✓ |

**Deviations / decisions**

1. **Sizes stop growing past 2× zoom** (`grow = min(k,2)/k`). Radii and widths are simulation units
   — the units `forceCollide` spaces nodes in — so at k = 1 the picture is exactly what the layout
   arranged. Unclamped, k = 6 turned a hub into a disc the height of the box and its lit edges into
   bands. Positions still scale.
2. **`labelMin` differs per call site** (8 on `/graph`, 1 on the ego graphs). Overlap avoidance is
   what actually limits labels; `labelMin` only decides how many are offered, and 60 nodes can offer
   them all.
3. **Two lint rules shaped the implementation.** `react-hooks/refs` forbids reading a ref during
   render, so the card cache is state (`inflight` stays a ref, callbacks only);
   `react-hooks/set-state-in-effect` forbids `useEffect(() => setReady(true))`, so the hydration
   gate is `useSyncExternalStore(never, () => true, () => false)`.
4. **Two bugs found by driving the page, not by reading it.** (a) `pointerdown` on a node started a
   drag unconditionally, so a node could never be *selected* — a press that never moves is now a
   click, whatever it landed on. (b) `/graph/120` logged a duplicate-key error: `kg_aliases` stores
   `docker-compose` twice for Docker (a `Technology:` seed and an `ExternalSystem:` retype) and the
   node page keyed "also seen as" by surface. 48 nodes have such a pair; the list now folds by
   surface, keeping the highest-`n` row. Both were pre-existing-in-spirit, neither was in the Do list.
5. **`types` now also accepts a comma-joined value.** The form sends repeated params;
   `/graph?types=Problem,Decision&min=1` (the shape a lab exercise or a shared link takes) matched
   nothing. One `flatMap(t => t.split(","))`.
6. **A small addition beyond the Do list**: `getEdge(id)` in `queries.ts`. The prompt requires the
   actions to read through `queries.ts` only, and an edge id alone had no reader.
7. **`/graph?project=star&depth=2`** (a literal gate line) is legitimately empty — Star isn't
   indexed. It renders the "no nodes match" state with no canvas and no errors; `project=nexusos`
   was used as the real check, per the standing open item.

**Findings for later sessions**

- **Session 12**: `describePage` in `src/components/copilot/context.ts` still says "there is no
  graph tool yet" on both `/graph` branches — Session 12 owns that string. `CLAUDE.md` and
  `README.md` are likewise Session 12's (the prompt puts the doc pass there), so neither mentions
  `GraphView` yet.
- **Payload**: `/graph` is ~360 KB of HTML + flight, the same order as `/atlas` (~359 KB) and `/`
  (~319 KB), because the slice's nodes cross to the client in the `GraphSlice` shape, descriptions
  included, even though only id/type/name/projectId/mentionCount are drawn. Projecting the slice
  would save roughly a third of that if a page ever needs it.
- **Ego graphs are capped at 60 nodes** via the new `maxNodes`. Docker's one-hop neighbourhood is 87
  nodes, so that page's mini-map is a truncated view of a view — the full list is right below it.
- **The box's DB is only as new as the last `push:db`.** Sessions 7–10 were right that graph *code*
  needed no deploy, but the graph *tables* then sat on the laptop only: the first session to put a
  graph page in front of a reader had to ship 118 MB of `star.db` as well. Worth remembering for
  Session 12, which changes `sync-data.sh` — after that the graph rides along with every sync.
- **The dev server is on :3001, not :3000.** OrbStack holds :3000 on this machine the same way it
  holds :1234, and `next dev` quietly moves up one port (it says so on its second line). A check
  that curls `localhost:3000` gets OrbStack's 404, which looks exactly like a broken route.

### Session 12: Graph copilot + GraphRAG + pipeline (✅ 2026-09-20)

Summary: `.planning/sessions/2026-09-20-graph-copilot-graphrag.md`. Two commits: `30a3556` (code +
docs, deployed with `npm run deploy`, TRACKER's 🟡 row stashed out of the tree first so the deploy
preflight wasn't dirty), then this log, the summary and the PLAN/TRACKER updates. `npm run push:db`
shipped the DB (11 new sessions, the rebuilt graph, the re-mapped atlas). Autopilot session; date
rolled over past midnight mid-session, so the summary and this entry are dated 2026-09-20 though
most of the work (including the S11 finding this session closes, below) happened on 2026-09-19.
Runtime: sonnet/high (autopilot attempt 1)

**What landed**

- **Copilot graph tools** (`src/lib/copilot/tools.ts` + `TOOL_SCHEMAS`, `route.ts`'s `TOOL_LABELS`/
  `labelFor`, `prompt.ts`'s fourth GRAPH tier): `graph_neighbours`, `graph_path`, `entity_timeline`,
  all reading `src/lib/kg/queries.ts`'s cache; an unresolved name returns `candidates`, never a
  guess.
- **GraphRAG-lite** (`src/lib/kg/graphrag.ts`): `buildGraphContext` — 1-hop entity expansion from a
  handful of session ids, no LLM/network cost. Hook 1 (always on): `search_sessions` gains
  `graph_context`. Hook 2 (`COPILOT_GRAPHRAG=1`, off by default): a round-0 hybrid-search prefetch
  folded into the system prompt.
- **Eval** (`scripts/eval-retrieval.ts`): system `hybrid+graph` — hybrid's ranked hits, item-level
  RRF'd with a graph-expanded candidate list. Recall@10 0.88 → 0.75, MRR 0.83 → 0.59 (both
  bootstrap intervals clear of 0): naive equal-weight fusion hurts retrieval. `eval/results/
  2026-09-19-graph.json` committed.
- **Pipeline** (`scripts/sync-data.sh`, now `[n/6]`): a graph step after the atlas re-map — extract
  when sessions are pending and Wanda answers (else WARN + continue), build when stale
  (`meta.kg_built_at` older than `meta.last_ingest`/`meta.last_knowledge_sync`, or extraction just
  ran), `--no-embed-merge` when Wanda is unreachable. `scripts/knowledge-sync.ts` now stamps
  `meta.last_knowledge_sync`.
- **Docs**: `docs/lab/08-graphrag.md` (full template, real numbers); `docs/lab/README.md` index +
  3 glossary terms; `CLAUDE.md` (five sync bullets now, architecture paragraph, `graph:extract`'s
  gating note updated); `README.md` (new "knowledge graph" build step, `/graph` + `/graph/[id]`
  added to the Pages list — they were missing entirely since Sessions 10/11).
- **Closed a Session 11 finding**: `src/components/copilot/context.ts`'s two `/graph` branches said
  "there is no graph tool yet" — both now point at the three new tools.
- **Ran the pipeline for real**: 11 new sessions (ingest → enrich → embed → extract), graph rebuilt
  to 8,982 nodes / 21,515 edges, atlas re-mapped to 13 clusters, `npm run deploy` + `npm run
  push:db` shipped both. Verified live against `kampoc.gsq.internal:3050`, not just `next dev`.

**Deviations from PLAN.md / the prompt**

1. **A real bug found and fixed during verification, not in the Do list.** `build-graph.ts` writes
   `kg_built_at` as `new Date().toISOString()` (`T`/`Z`); `ingest.ts`/`knowledge-sync.ts` write
   their meta timestamps as SQLite's `datetime('now')` (space-separated). Plain bash `\<` string
   comparison treats any space-separated stamp as sorting before any `T`-separated one on the same
   day, so the staleness check would always have said "not stale." Fixed by comparing
   `datetime(value)` (SQLite-normalized) instead of the raw column. Caught by running the gate
   logic against the real DB and seeing the wrong answer, not by reading the code.
2. **`entity_timeline` quotes truncated to 200 chars** (not specified) to keep the tool's ~2.5 KB
   budget honest at the default `limit: 30`.
3. **The eval's graph-expansion helper (`graphExpand`) is a second, parallel implementation** of
   `buildGraphContext`'s construction (session ids instead of a text block), not a shared function —
   the eval is read-only research code with one caller each side; not worth abstracting yet.
4. **Two commits via `git stash`, not a third commit.** `deploy.sh` refuses a dirty tree and
   TRACKER's 🟡 row (written per the skill, before the work) was still unstaged when it was time to
   deploy; stashed just that file, deployed, popped it back, rather than commit an interim tracker
   state.

**Verification beyond the gate**

- Five copilot questions from the gate run for real (Wanda's `chat` model, not a mock), first on
  `next dev`, then re-run against the deployed box: all five used the correct graph tool(s), linked
  `/graph/<id>`, and cited dates where the graph had evidence (and said so plainly where a `tech`-
  sourced edge had none — `getEdgeEvidence` legitimately returns `[]` for those).
- Two non-crash checks beyond the five: a made-up entity name in the live copilot returned
  candidates (`ok: true`), and `graph_neighbours`/`graph_path` called directly with garbage
  arguments returned `{error}` / `{path: [], note}` respectively.
- `npm run sync`'s graph gate tested in isolation against the real DB both ways: stale (after a
  `knowledge:sync` with no new build) → correctly chose to rebuild; freshly built → correctly
  skipped. The full `npm run sync` also ran for real (see "What landed"); its first attempt hit a
  5-minute *shell* timeout mid-extraction (not a script bug — 11 sessions' extraction alone is
  ~2 min, on top of ingest/enrich/embed/atlas), so extraction, `graph:build` and `push:db` were
  finished by hand and the result verified identical to what the script itself would have produced.
- `npx tsc --noEmit && npm run lint` clean throughout (checked after every batch of edits, not just
  once at the end).

**Findings for later sessions**

- **Session 13 (LoRA)**: nothing graph-specific carries forward — the roadmap's remaining open
  items (no `star` project, the SSE guard, fusion knobs, `chunk_size=256`, tech-label additions) are
  unchanged by this session.
- **A weighted `hybrid+graph` fusion** is the natural next experiment (docs/lab/08 Try 3) but wasn't
  attempted: the naive version's negative result was this session's deliverable, not a bug to chase
  away.

### Session 13: LoRA I — lab scaffold + dataset (✅ 2026-09-20)

Summary: `.planning/sessions/2026-09-20-lora-lab-dataset.md`. One commit. Autopilot session.
Runtime: opus/max (autopilot attempt 1)

**What landed**

- **`lab/lora/`** — a self-contained `uv` project on CPython 3.12.12 (`requires-python
  ">=3.12,<3.13"`, `.python-version`, its own `.gitignore` for `data/ adapters/ export/ .venv/`)
  that nothing in `src/` imports. `uv sync` resolved mlx 0.32.2 / mlx-metal 0.32.2 / mlx-lm 0.31.3;
  the MLX import check passes.
- **`llm.py`** — the Python twin of `src/lib/llm/client.ts`: `post_json` with backoff on
  408/409/429/5xx and both httpx timeout classes, `chat` with thinking off via
  `chat_template_kwargs`, `chat_json` with strict `json_schema` plus enrich.ts's fenced-JSON parse
  and one re-ask at 2× budget, an order-preserving `pool` with per-item error isolation, and
  `load_local_env` (the Python `scripts/lib/env.ts`).
- **`retrieve.py`** — one `Hit` list from two backends: the app's hybrid search over
  `GET /api/retrieve`, or a stdlib-`sqlite3` BM25 fallback over `sessions_fts` (`--rag fts`).
  Thread-safe, memoised, `health()`-probed once up front.
- **`src/app/api/retrieve/route.ts`** — dev-only JSON over `search(q, "hybrid", {limit: k})`
  returning each hit's matched **chunk text** (looked up by `provenance.chunk_id` — provenance
  carries the id, not the text). 404 unless `STAR_RETRIEVE_API=1`; never in compose. Both halves
  verified live.
- **`make_dataset.py`** — records per session/project/knowledge doc (forks excluded), whole-session
  holdout, seeded whole-record splits with a *held-out-adjacent* `test`, a cached generation phase,
  then four example forms (`qa`, `paraphrase` ×6 templates, `raft` with oracle-by-overlap and real
  hybrid-search distractors, `tool` from 13 real `TOOL_SCHEMAS` names).
- **The full build, for real**: 1,202 records → 1,202 `qwen3.8-27b` calls at concurrency 8,
  **52 min, 0 retries, 1.65 M tokens** → **10,653 examples** (`data/mix`: 9,797 / 456 / 400).
  Across all 20,241 lines of all nine files: **0 holdout violations, 0 privacy leaks, 0 dead links
  (14,636 emitted), 0 missing think-prefixes, 0 unparseable tool calls, oracle in 79%** against a
  configured 80%.
- **`docs/lab/09-lora.md`** with all six template sections (training/results marked Session 14),
  plus the note-09 index row, the Python lab's command block and nine glossary terms in
  `docs/lab/README.md`, and five new gotchas in `CLAUDE.md`.

**Deviations from PLAN.md**

- **The "≈ 30 M trainable params" figure in the plan is ~2× high.** Computed from
  `mlx-community/Qwen3-4B-bf16`'s own `config.json` (hidden 2,560 · 36 layers · MLP 9,728 · 32 q /
  8 kv heads of 128), rank 16 over 7 projections × the last 16 layers is **14,680,064 params —
  0.37% of the 4.02 B base, ~29 MB at bf16**. 30 M is the right number for the *file*, not the
  parameters. `PLAN.md` §3 and note 09 now carry the arithmetic; Session 14 should confirm against
  mlx-lm's own trainable-parameter line.
- **Generation took 52 min, not 35–50.** Steady 23–24 records/min at concurrency 8 over 1,202
  records. Worth knowing before Session 14 budgets its 75–125 min training run.
- **Three filters the plan didn't call for**, all added after reading the 20-record sample and the
  first full build: markdown links stripped from *questions* (the generator put them in ~8% of
  them, and real users don't type links); fork projects excluded as records; and examples dropped
  when an answer links to a slug that doesn't exist (14 of 6,710 links in the first build — the
  exact failure Session 14 measures as the hallucinated-link rate).
- **Privacy is two-tier**, which the plan didn't specify: generated text is *dropped* on an
  email / `user@host` / credential / `gitAuthors` local-part, while RAFT contexts (raw `chunks`
  rows, 8% of which mention a `/Users/<name>/…` path) are *redacted* instead. 1,115 spans redacted,
  1 example dropped, 0 leaks.
- **Not deployed**, and deliberately so: the only app-visible change is a route that 404s in
  production. No `push:db` — nothing in this session writes to `star.db`.

**Found along the way**

- **OrbStack owns :3000 as well as :1234.** `npm run dev` silently falls back to :3001 and a
  hard-coded `localhost:3000` gets OrbStack's 404 — the same false symptom CLAUDE.md already
  records for LM Studio. `retrieve.py` probes 3000–3003 (or `STAR_APP_URL`); CLAUDE.md now says so.
- **Next 16 reuses a running dev server** rather than starting a second one on another port, so the
  gated/ungated 404 check had to cycle the one server instead of running two.
- **The generation cache is what made the session work.** Because every record is appended to
  `data/gen-cache.jsonl` as it lands, the batch could be launched in the first ten minutes and the
  dataset re-cut from cache (~90 s, `--assemble-only`) three times afterwards — so the shipped code
  is the code that produced the shipped data, rather than the code as it stood when the batch
  started.

### Session 14: LoRA II — train + evaluate (✅ 2026-09-20)

Summary: `.planning/sessions/2026-09-20-lora-train-evaluate.md`. One commit. Autopilot session.
Runtime: opus/max (autopilot attempt 1)

**What landed**

- **`config/lora-qwen3-4b.yaml`** — rank 16 over `q/k/v/o` + `gate/up/down` × the last 16 of 36
  layers, `data/mix`, 1500 iters at batch 4 (**0.61 epoch** over 9,797), cosine 1e-4 → 1e-5 with a
  100-step warm-up, `max_seq_length 2048`, `grad_checkpoint`, `mask_prompt`, `save_every 250`.
  mlx-lm reported `0.365% (14.680M/4022.468M)` — Session 13's estimate confirmed to three digits.
- **`config/lora-qwen3-1.7b-smoke.yaml`** — the same shape at 200 iters on the 1.7B, ~10 min.
- **`evaluate.py`** (~640 lines) — `base-closed` / `lora-closed` / `base-rag` / `lora-rag` over the
  45 held-out `eval/questions.jsonl` questions plus 20 tool prompts. Per-question **reference** and
  exact-match sets built from the `star.db` rows the question's `expect` block names (never from a
  system under test); "distinctive term" defined as document frequency ≤ 5% so `JavaScript` drops
  and `tabCapture` stays; project- and session-link hallucination counted separately plus
  **citation precision**; tool prompts drawn from the *held-out* sessions; `qwen3.8-27b` judge on
  Wanda under `json_schema`; markdown report + JSON twin carrying **every answer and grade**;
  `--rescore` recomputes all deterministic metrics from a finished run with no GPU.
- **The trained adapter** (`adapters/qwen3-4b/adapters.safetensors`, 59 MB, gitignored) and
  **`results/results-2026-09-20.{md,json}`**.
- **`docs/lab/09-lora.md`** completed: the config line by line, the four arms and the judge's
  biases, the val-loss curve, the results and a first reading. Predict answers written *before* the
  eval and left unedited. +3 Try, +3 Quiz, +2 Read, walkthrough extended.
- **`docs/lab/README.md`**: note 09 ✓; glossary gains *epoch, gradient checkpointing, catastrophic
  forgetting, LLM-as-judge*; the stale "≈ 30 M parameters" corrected to the measured 14.68 M.
- **`lab/lora/README.md`**: training + eval commands, `--rescore`, headline numbers, 4 new gotchas.

**Numbers**

- Training: **125 min** (01:37 → 03:42), ~0.21 it/s, ~44 tok/s, peak **17.96 GB**, 310,324 tokens.
  Val **5.444 → 1.487 (200) → 1.251 (600) → 1.235 (1000) → 1.244 (1200) → 1.288 (1500)** — three
  quarters of the drop in the first 13% of the run, then a turn-around at ~0.4 epoch while train
  loss kept falling. Best checkpoint by val loss is `0001000`, not the final one (4% apart).
- Eval: 260 generations + 180 judge calls, ~25 min. Judge **base-rag 0.733 · lora-rag 0.689 ·
  base-closed 0.089 · lora-closed 0.044**; EM dates 26% / 18% / 0% / 0%; tool parse **0% / 0% /
  100% / 55%**; hallucinated-link rate **51% (base-closed) → 9% (lora-closed)**, 9% → **2%** with
  context; median answer 532 / 714 / 128 / 213 chars.

**Found along the way**

- **`mlx-community`'s newest "small Qwen" is not a text model.** `Qwen3.5-4B-bf16` and
  `Qwen3.5-2B-bf16` (2026-03-02) are `Qwen3_5ForConditionalGeneration` — VLMs with `vision_config`
  and a multimodal chat template that `mlx_lm.lora` doesn't train. PLAN §3's "otherwise" branch
  applied; recorded in §3 so the next session doesn't re-check.
- **A citation can resolve and still be wrong.** `lora-rag` emitted 15 `/sessions/<id>` links, all
  15 pointing at sessions that exist, exactly **1** of them the right session. q01's answer has the
  right project, date, mechanism and session *title* and cites 479 instead of 454. An
  existence check cannot see this; the report grew a third column so it is measured. This is the
  strongest argument in the roadmap for the copilot calling `search_sessions` instead of writing
  ids from memory.
- **Closed-book tuning scored below the untouched base model** (0.044 vs 0.089) — pre-registered as
  the session's sharp prediction, and it held. The adapter learned the copilot's confidence along
  with its formatting; a committed 128-character wrong answer earns a 0 where a 532-character hedge
  earned a 1.
- **The predicted hallucination direction was backwards.** Tuning *reduced* invented links 51% → 9%.
  A base model given a link syntax and no inventory fills the slot; a tuned one has met the catalog
  and mostly declines to guess.
- **RAFT's claim did not reproduce.** `lora-rag` 0.689 vs `base-rag` 0.733 is 2 judged points out of
  90, inside a judge noise floor measured at **±0.045** by running the identical eval twice at
  temperature 0. Reported as "no difference"; the `plain`-vs-`raft` ablation is the way to settle it.
- **`--rescore` was written before it was needed and immediately paid for itself** — the citation
  column was added to a finished run without spending another 25 GPU-minutes.


### Session 15: LoRA III — ship + write-up (✅ 2026-09-20)

Summary: `.planning/sessions/2026-09-20-lora-ship-writeup.md`. Runtime: opus/high (autopilot
attempt 1). **The roadmap is complete: 15 of 15 ✅.**

**What landed**

- **`lab/lora/export.sh`** — `mlx_lm.fuse` the adapter into its base → `export/<name>/` → copy to
  `~/.lmstudio/models/star/<name>/` → print the `lms load` and `COPILOT_*` lines. The base is read
  out of `adapter_config.json` rather than passed in, and `--dequantize` is added only when that
  base's `config.json` carries a `quantization` block. Fused `adapters/qwen3-4b` →
  `star-copilot-4b` (7.5 GB) in about a minute; installed the untouched `Qwen3-4B-bf16` beside it
  as `qwen3-4b-base` so the A/B isolates the adapter rather than model size or endpoint.
- **The feel test** — the same five questions (project summary, "similar to", a graph connection,
  a first-appearance timeline, list-with-links) through `POST /api/copilot/chat` against three
  models, links scored against `star.db`:

  | arm | median s | tool events | links | invented | raw `<tool_call>` in the answer | median words |
  |---|---|---|---|---|---|---|
  | `star-copilot-4b` (fused LoRA) | 8.8 | 18 | 2 | 1 | 3 of 5 | 9 |
  | `qwen3-4b-base` (same base, untuned) | 27.0 | 7 | 22 | 0 | 0 | 129 |
  | `qwen3.8-27b` (Wanda, the default) | 35.0 | 20 | 70 | 0 | 0 | 159 |

- **`docs/lab/README.md` § The arc** — the closing chapter: the five-row retrieval table
  (`keyword-doc` → `keyword-chunk` → `semantic` → `hybrid` → `hybrid+graph`), the four-arm
  generation table, "the bill" (build cost, recurring cost, MB of `star.db` by `dbstat`, new deps,
  what it bought, per layer), five surprises, six open experiments, and the whole-course
  "Walk me through everything" prompt. Glossary completed with fusing, tool fidelity, feel test,
  closed-book, and robustness-win-vs-ranking-win.
- **Note 09** gained `### Shipping it`, a new Try (the tuned/base copilot A/B), two Quiz items, and
  an updated walkthrough prompt. **README.md** gained a Learning lab section and the two `/graph`
  pages it was missing; **CLAUDE.md** gained the lab's train/eval/export commands and the
  `COPILOT_MODEL` swap recipe.
- **`.dockerignore`** now excludes `lab` and `eval`. The build stage is `COPY . .`, so this deploy
  would otherwise have been the first to ship the Python lab into the image.

**Gate (all PASS)**

1. `npx tsc --noEmit`, `npm run lint`, `npm run build` clean; Docker build passed the sqlite-vec
   smoke line on deploy.
2. `npm run sync` no-change: ingest → "Nothing to enrich" → knowledge:sync → "Nothing to embed" →
   "Nothing to extract" → graph rebuilt (2.6 s) → push. 1 m 55 s, **not** the plan's < 1 min —
   PLAN §7 corrected with the three reasons.
3. Knowledge round-trip: one section appended to `knowledge/faq.md` → `knowledge:sync` →
   `embed --plan` printed `pending=1` → one vector embedded → `search_knowledge` returned that
   exact section as its top hit. Reverted and re-synced; back to 5,825 chunks.
4. On the box: `/`, `/projects`, `/sessions/[id]`, `/tech`, `/atlas`, `/graph`, `/graph/36` and
   `/search` in all three modes all 200, with `VEC #n` provenance badges in the hybrid results;
   `docker logs star-web-1` has 0 sqlite-vec warnings. An unreachable `EMBED_URL` returns the
   keyword notice and 3 hits rather than throwing (run locally — see the summary for why not on
   the box). Note: the first request after `push:db` 502s while the container restarts.
5. `npm run eval`: hybrid recall@10 **0.88** vs keyword-doc **0.44**, MRR 0.83 vs 0.42; no question
   moved against `eval/results/2026-09-18.json`.
6. Copilot smoke on the box: **10 of 10** answered, every one with tool activity rows (1–4 tool
   calls each) and 55 links between them, 5–57 s per turn, **0** "Invalid Server Actions".
7. Six-section audit of all eight notes: **no gaps** — 8/8 have What & why · Predict · Try · Quiz ·
   Read · Walk me through it, every Quiz answer is in a `<details>` block (58 questions, 58
   answers), and every file path named in a walkthrough prompt exists.

**Decisions**

- Fused the **final** adapter (iter 1500), not the better-val `0001000` checkpoint, so the shipped
  model is the one Session 14's table measured.
- **No GGUF.** LM Studio runs MLX natively; `--export-gguf` is Llama-family only. The llama.cpp
  route is documented in both READMEs, not walked.
- **The tuned model is installed and not shipped.** `config/portfolio.json` still points the
  copilot at Wanda's `qwen3.8-27b`. The gate asked whether tool calls parse — they do — not whether
  the model is better, and it isn't.
- **Did not touch the `sync` graph-staleness gate** (below). Changing pipeline gating on the
  roadmap's last session is outside this session's boundaries.

**Found along the way**

- **The adapter learned to reach for tools and never learned to stop.** On 3 of 5 questions it
  called the same tool until `MAX_TOOL_ROUNDS` ran out; the route's final round then forces
  synthesis with an **empty tool list**, so the model's next textual tool call had no parser to
  catch it and `<tool_call>{…}</tool_call>` became the user-visible answer. Session 14's "tool
  fidelity 0% → 100%" is the same fact from the flattering side. The cause is in the data: every
  tool example in `make_dataset.py` is single-turn, so nothing ever showed the model a tool
  *result* followed by an answer.
- **The offline eval could not have caught it.** Four arms, 45 questions, six metrics, and the
  failure that made the model unshippable took five questions through the real copilot to find.
- **`lms load` wants the model *key*, not the path.** `lms ls --json` reports
  `path: star/star-copilot-4b` with `modelKey: star-copilot-4b`; `lms load star/star-copilot-4b`
  fails with "No model found that matches model key".
- **macOS bash 3.2 fails an empty array expansion under `set -u`** (`DEQUANT[@]: unbound
  variable`), which is why `export.sh` builds that flag as a string.
- **`graph:build` always runs inside `npm run sync`.** Every `ingest` writes `meta.last_ingest`,
  which is then newer than `meta.kg_built_at`, so `GRAPH_STALE=1` on every run and the skip branch
  is unreachable. Idempotent and 2.6 s, so it is a wart, not a bug — logged as an open item and in
  PLAN §7.
- **`.dockerignore` had not kept up with `lab/`.** Sessions 13 and 14 were never deployed, so this
  is the first deploy where `COPY . .` would have pulled the Python lab into the build context.

**Open items carried past the roadmap**

- 9 of 33 project briefs are stale — `/build-knowledge` then `npm run knowledge:push`.
- The `sync` graph-staleness gate above.
- The six experiments in `docs/lab/README.md` § *Open questions* — chief among them a **multi-turn
  tool dataset**, which is the concrete fix for the failure this session found.
- `/archive-roadmap` retires `.planning/embeddings-graph-lora/` into `.planning/archive/`.

### Post-roadmap: open-item cleanup (2026-09-20)

Not a numbered session — the roadmap stayed 15/15. Kam asked for the dashboard running locally to
test, then to work through the open-items list. Interactive run on Opus 5 (1M context).

**State confirmed before touching anything** (read-only): 1,128 sessions (1,061 on-disk `/wrapup`
files, every one still present, + 67 git-derived), **no disk↔DB drift**, 0 unenriched, 5,825 chunks
all embedded, 1,286 atlas points (= every card), 8,982 kg nodes / 21,515 edges, `kg_raw` complete at
`kg-v1`. Wanda answered 200; LM Studio was up on :1235 with nothing loaded. `npm run dev` lands on
**:3001** (OrbStack owns :3000) and every route returned 200 — note there is no `/sessions` index,
that list lives on `/`.

**Decisions Kam took** (these were what the list was blocked on): index Star — yes; SSE guard —
approved; `chunk_size=256` — approved; merge nudge — yes; lockfile helper — yes; fusion knobs —
measure, adopt only if clear; tech labels — identities only; "what is X" crowd-out — deferred;
hostnames — see below.

**What landed** (one commit; `tsc` and `lint` clean)

- **SSE Stop guard** (`src/app/api/copilot/chat/route.ts`): `closed` hoisted so `cancel()` can set
  it, and `enqueue` wrapped in try/catch.
- **`chunk_size=256`** in `createVecTable` (`src/lib/db.ts`) — code only; the `--rebuild` that
  applies it is still owed.
- **Four tech identities** (`src/lib/tech.ts`): vLLM, LiteLLM, Prisma, k3s.
- **Hostname stopgap**: `ban: ["transmeet.kamstar.net"]` in `config/kg-overrides.json`.
- **Merge nudge** (`scripts/sync-data.sh`): `embed_merges()` counts
  `kg_aliases WHERE how LIKE 'embed:%'` either side of `graph:build` and nudges when it moves.
- **`npm run lockfile:fix`** (`scripts/lockfile-fix.sh`) + the CLAUDE.md pointer.

**The pivot: hostnames are a whole piece of work, not an open item**

S8 logged `transmeet.kamstar.net` as a low-priority "nothing is needed to keep them". Kam's actual
requirement is the opposite and much wider: **no hostnames at all in queryable data**, on the same
principle that keeps Person entities out — internal infrastructure, his own domains and client
domains alike — plus an ingest guard so they can't come back. Scoped into
`.planning/hostname-redaction/PROMPT.md` with the survey that makes it tractable.

**The survey** (every text-bearing table, deliberately broad dotted-name regex): 752/1,128 sessions,
1,440/5,825 chunks, 281/1,128 `kg_raw` rows, 215/8,982 `kg_nodes`, 14/44 knowledge docs, 10/114
projects — 1,623 distinct candidate strings. Most frequent:
`wanda-gpu-2.lat.internal.ru.com` (174), `tm.expertsplus.ai` (165), `kampoc.gsq.internal` (116),
`transmeet.kamstar.net` (81).

**Findings for that work**

- **False positives are the whole problem.** A shape-based regex also matches `llama.cpp` (100),
  `window.confirm` (46), `audioContext.destination` (39), `chrome.storage.sync` (22),
  `schema.prisma` (22), `gx10-meet.service` (52, a systemd unit), `template.potx`, `env.production`.
  The rule has to be **suffix-driven**, with a dry-run report approved before any write.
- **A DB-only scrub is self-undoing.** `scripts/ingest.ts` re-reads every source `.md` and its upsert
  overwrites `summary`/`decisions`/`tech`/… on conflict, so the guard belongs in the ingest path
  (between `parseSession` at :242 and `upsertSession.run` at :321, which keeps `parse-session.ts`
  frozen). Then a plain re-ingest *is* the sweep.
- **`kg_raw` holds verbatim quotes**, so redacting stored rows breaks the quote invariant unless the
  source text is redacted identically; the alternative is a `PROMPT_VERSION` bump at ~2¼ h.
- **The enriched columns may contain hostnames too**, and they are not re-derivable from redacted
  source without an LM Studio pass.

**Paused behind it** (both approved, deliberately not started): indexing Star — its own 26 logs are
the densest source of internal hostnames in the corpus; and the fusion measurement — redaction moves
~25% of the chunks.

**Also still owed**, folded into that work because it re-embeds anyway: `embed -- --rebuild` for
`chunk_size=256`, and `npm run ingest` for the four new tech labels. **Nothing was deployed or
pushed** — the DB is untouched.

**Verification beyond the gate**

- vec0 0.1.9 accepts `chunk_size=256` in that DDL position, with a working KNN (scratch table).
- The SSE throw is real in Node 25 at the stream level — `enqueue` after `cancel()`, after `close()`,
  and the route's own `[DONE]`-then-`close()` shape all give `TypeError: Invalid state`. A normal
  stream still ends `[DONE]` (66 events). **Not reproduced end to end**: aborting a real request
  against `next dev` didn't throw on the *unpatched* route either, so dev's plumbing doesn't appear
  to call `cancel()` on a client disconnect. Recorded rather than claimed as a before/after.
- Tech labels fire on 69 / 58 / 26 / 23 sessions; `Testing` still 175, `Reverse Proxy` still 62,
  **0 stray Playwright chips**.
- `embed_merges()` reads 56 today and returns empty on a missing DB; `bash -n` clean.
- `npm run lockfile:fix` reported the current lockfile linux-complete.
- `matchesRef` is exact on `normName`, so the `ban` entry hits only the two nodes named exactly
  that — not `Decision:Decommission transmeet.kamstar.net` nor the two `Session:` titles.

**A scoping call worth knowing about.** The ban was deliberately narrowed to Kam's own domain and
*not* applied to `kampoc.gsq.internal`, `wanda-gpu-2.lat.internal.ru.com`, `git.internal.ru.com` or
`rise.pluto.internal`, because `wanda-gpu-2` and `devserver` are deliberate `seeds` and banning them
would delete real portfolio structure. Kam then said he wants all of them gone — which is what
turned this into its own piece of work rather than a one-line override.
