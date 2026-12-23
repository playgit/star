# Star — Portfolio Dashboard

Locally-hosted dashboard of everything worked on across `~/_Dev` and `~/_PRJ`. Ingests
`/wrapup`-style session summaries from each project's `.planning/sessions/` (and
`.planning/archive/<roadmap>/sessions/`, where `/archive-roadmap` retires them) into SQLite,
enriches them with value-language copy via a local LLM (LM Studio), serves a dark-first
Next.js UI. Read `README.md` for the full architecture and page map.

## Commands

```bash
npm run sync       # ★ THE BUTTON: ingest → enrich → knowledge:sync → embed → atlas → graph → push:db (see below)
npm run dev        # dashboard on http://localhost:3000
npm run lint       # eslint
npx tsc --noEmit   # typecheck

# the individual steps npm run sync chains, for when you want just one:
npm run ingest     # scan + parse + load DB (deterministic, safe to re-run). Live + archived logs; a moved log
                   #   keeps its row; a row whose file is gone is HELD, never deleted without --prune
npm run enrich     # LLM pass via LM Studio (resumable; --force / --limit N / --sessions-only)
npm run knowledge:sync   # load knowledge/**/*.md (briefs/overview/themes/FAQ) into the DB
npm run knowledge:stale  # which project briefs have fallen behind the sessions (--json)
npm run knowledge:push   # knowledge:sync && embed && push:db — the /build-knowledge finisher
npm run embed      # chunk + embed pending chunks via Wanda (resumable; --plan / --dry-run / --limit N /
                   #   --kind K [--ref ID] / --force / --rebuild / --local: LM Studio's stand-in fills the
                   #   chunks with no vector, tagged local:<key>, and the next Wanda run re-embeds them)
npm run atlas      # the /atlas map: card vectors → exact kNN → UMAP → k-means++ → LLM cluster names
                   #   (seeded; ~4 s + labels; --cluster-space hd / --clusters N / --seed N / --labels none /
                   #   --level chunks / --relabel). Rewrites atlas_* tables: experiment on a scratch STAR_DB_PATH
npm run graph:extract  # each session → entities + quoted relations → kg_raw via Wanda's qwen3.8-27b (resumable;
                   #   ~2¼ h cold; --limit N / --project slug / --since D / --session ID / --force / --dry-run /
                   #   --stats / --no-schema). Gated in `npm run sync` (Session 12): runs only when sessions are
                   #   pending and Wanda answers
npm run graph:build    # rebuild the kg_* tables (not kg_raw): the deterministic layer + kg_raw resolved into nodes,
                   #   aliases and evidenced edges (src/lib/kg/resolve.ts). ~85 s the first time (it embeds ~7.7k
                   #   node strings via Wanda into data/kg-embed-cache.sqlite), then ~2.5 s offline. Knobs:
                   #   --report-merges / --threshold-<type> X / --no-lexical-guard / --no-cooccur-guard /
                   #   --link-not-merge / --no-project-scope / --no-tech-map / --tech-map-members /
                   #   --embed-recipe R / --no-embed-merge / --no-llm. Rewrites kg_*: experiment on a scratch STAR_DB_PATH
npm run push:db    # ship freshly-enriched data/star.db to the devserver + reload

npm run deploy     # push code → devserver internal remote → rebuild container

npm run search -- "q"  # /search from the terminal: each hit's BM25 rank, vector rank, similarity, RRF score
                   #   (--mode hybrid|keyword|semantic, --kind, --project, --limit, --rrf-k; --similar ID)

npm run eval       # retrieval eval: eval/questions.jsonl through keyword-doc / keyword-chunk / semantic /
                   #   hybrid → hit@k, recall@k, MRR, paired intervals; writes eval/results/<date>[-label].json
                   #   (--rrf-k / --weights / --depth / --compare FILE / --no-save; offline once questions are cached)

npm run lab:cosine # learning lab (docs/lab/): cosine by hand vs sqlite-vec; the 10-second Wanda smoke test
npm run lab:chunks # learning lab: chunk counts, splits, storage maths (offline, read-only)
npm run lab:quant  # learning lab: float32 vs int8 vs binary (+ rescoring) on scratch vec0 copies (read-only)
npm run lab:mrl    # learning lab: Matryoshka truncation 1024/512/256/128 — recall, score drift, size
npm run lab:embed-parity # learning lab: LM Studio's Qwen3-Embedding GGUF vs the stored Wanda vectors — cos,
                   #   same top 10, speed (--sample N / --all / --model KEY / --write P for the eval). lms load first
npm run lab:kg-norm # graph name keys, verifyQuote, the privacy screen, validateExtraction (pure, no DB)
npm run lab:kg-resolve # the resolver on made-up sessions with a fake embedder (pure, no DB)
npm run lab:kg-merges  # read the last graph:build back: every merge, --sample 20, --outcome lexical, --node NAME
npm run lab:redact # the redaction rule: survey false positives, each private suffix + subdomain mode,
                   #   the email ordering cases, the IP cases, idempotence (pure, no DB)

npm run redact:report  # the dry run over every text column + the on-disk sources: each rule with before/after
                   #   prose, rows per column, the `unclassified` domains to triage. Ends with the machine
                   #   lines `leaks=<n>` / `unclassified=<n>` (DB only) that sync-data.sh parses
npm run redact:check   # THE GUARD. Silent and exit 0 when clean; exits 1 on any surviving leak in the DB —
                   #   a hostname, or a listed name in any guarded column or FTS5 index. push:db runs it too
npm run redact -- --changed-sessions   # sessions whose text the rule would change — READ IT BEFORE the sweep
npm run redact -- --stale-enriched [--apply]  # enrich-owned columns holding a leak; --apply NULLs enriched_at
npm run redact -- --sweep [--apply]    # the rows re-ingesting cannot reach (a project deleted from disk)
npm run redact -- --people-files <paths>  # listed names + name-shaped candidates in files on disk (ids, never
                   #   names); exit 1 on a listed hit. Run it over staged files and knowledge/ before a commit
npm run lab:redact-people  # the people rule on fictional names: grammar, handles, word guards (pure, no DB)
npm run people:survey  # the discovery survey that built the people list (--no-llm / --fetch-dict)

npm run restore:sessions -- --from <snapshot.sqlite> [--apply]  # put back session rows a snapshot (an /export
                   #   .sqlite, a .backup) holds and the DB lost, under their ids, with enrichment + kg_raw.
                   #   Only logs still on disk; dry run by default. Run it BEFORE an ingest sees the moved logs
npm run lab:session-moves  # which row a moved log takes over, which folders are projects (symlinks, aliases),
                   #   which files are logs (offline, no DB; real symlinks in a temp dir)
```

The LoRA lab is Python, not npm — `lab/lora/` is a separate `uv` project (CPython 3.12, MLX) that
`src/` never imports. See `lab/lora/README.md`:

```bash
cd lab/lora && uv sync                       # mlx, mlx-lm, httpx; 3.12 only (no MLX wheels on 3.14)
uv run make_dataset.py --limit 20 --out /tmp/ds20        # a sample to read by eye
uv run make_dataset.py                       # the full SFT build: ~1,200 Wanda calls, 45–60 min,
                                             #   resumable via data/gen-cache.jsonl; needs the dev
                                             #   server up with STAR_RETRIEVE_API=1 for RAFT distractors
uv run make_dataset.py --assemble-only --raft-p 0.5      # re-cut from the cache, offline, seconds
uv run retrieve.py "q" -k 5 [--rag fts]      # the app's hybrid search, or the offline BM25 fallback
uv run mlx_lm.lora -c config/lora-qwen3-4b.yaml          # the real run: 1500 iters, ~2 h on an M4 Max,
                                             #   peak 16.6 GB (lms unload -a first)
uv run evaluate.py --adapter adapters/qwen3-4b           # the four arms + judge, ~30 min; needs the dev
                                             #   server with STAR_RETRIEVE_API=1 for the RAG arms
uv run evaluate.py --rescore results/results-<date>.json # add a metric to a finished run, offline
./export.sh adapters/qwen3-4b star-copilot-4b            # mlx_lm.fuse → export/<name>/ (7.5 GB) →
                                             #   ~/.lmstudio/models/star/<name>/; then
                                             #   `lms load star-copilot-4b` (the model KEY, not
                                             #   `star/star-copilot-4b` — that path form fails)
```

**Swapping the copilot's model** needs no code change: `COPILOT_*` env beats the `copilot` block in
`config/portfolio.json` (`src/lib/copilot/config.ts`, cached per process — so it is a dev-server
restart, not a hot swap).

```bash
COPILOT_LLM_URL=http://localhost:1235/v1 COPILOT_MODEL=star-copilot-4b \
  COPILOT_DISABLE_THINKING=1 npm run dev
```

Session 15 measured the fused adapter that way and left it unshipped: inside the copilot's
multi-turn tool loop it repeats one tool call until `MAX_TOOL_ROUNDS` runs out, then prints a raw
`<tool_call>` block as its answer (3 of 5 questions), where the untuned Qwen3-4B answered all five.
The default stays Wanda's 27B. Full write-up: `docs/lab/09-lora.md` § Shipping it.
**Never point `COPILOT_MODEL` at the fused `star-copilot-4b` outside that lab measurement, and never
ship it:** it was trained (like everything in `lab/lora/data`, `adapters/` and `export/`) on data from
before name redaction, so the weights can reproduce people's names that the DB no longer holds.

`npm run sync` (`scripts/sync-data.sh`) is the only thing you normally run, and
`~/Desktop/Star.command` is a **symlink to `scripts/star-command.sh`** — a thin Finder wrapper
around that same script, so edit it in the repo, never on the Desktop. The pipeline is smarter
than the raw chain in seven ways worth knowing:

- **It only starts LM Studio when there is something to enrich.** ingest runs first, then it
  counts `enriched_at IS NULL` rows across sessions+projects; zero means the 26B model is never
  loaded at all. When it does load it, it checks real load state and `lms load`s *before*
  enrich's worker pool starts.
- **It offers to unload the model afterwards** (`[Y/n]`, 20s timeout), defaulting to unload
  when the run is what put it in RAM and to keep when it was already resident. `STAR_UNLOAD=1`
  / `STAR_UNLOAD=0` forces either way; the prompt is skipped entirely when stdin is not a TTY.
  It also prints a nudge when project briefs have fallen behind (`npm run knowledge:stale`) —
  regenerating them is a Claude job (`/build-knowledge`), so the script only ever reports.
- **It only calls Wanda when chunks are pending, and never lets Wanda block the push.** Step 4
  runs `embed --plan` (reconcile, no network) and reads its `unembedded=` / `local=` / `pending=<n>`
  lines; zero pending prints `[4/7] Nothing to embed` and skips. Otherwise it checks
  `<endpoint>/models` with the key (`curl -H @-`, so the key never reaches `ps`) and runs `embed`.
  Unreachable (HTTP 000) → **it falls back to LM Studio**:
  - `embed --local` fills only the chunks with no vector, through `embeddings.local` (the
    Qwen3-Embedding-4B Q8_0 GGUF), each tagged `local:<key>` in `chunks.embed_model`.
  - It loads the model with `-c 8192 --ttl 900` if it isn't loaded, and afterwards unloads it (and
    stops the server if step 4 started it) unless `STAR_UNLOAD=0`.
  - The next sync that reaches Wanda counts the tagged chunks as pending and re-embeds them (the
    heal), so the shipped index returns to one runtime.

  Any failure along the way only warns and leaves the chunks pending, with a closing nudge. A bad key
  (any other HTTP code) or a failed `--plan` also warns and pushes. Only a missing key stops the sync.
- **It re-maps the atlas only when a Wanda embed ran** (or when `atlas_points` is empty). Unchanged
  vectors would give the same map; changed clusters are renamed through the copilot's chat endpoint
  and unchanged ones keep their names. A failed atlas warns and the previous map ships. A local embed
  leaves the map alone, since Wanda names the clusters; the heal run re-maps it.
- **Step 5 extracts and builds the graph only when there's reason to.** Pending = sessions without
  a `kg_raw` row for `extract-graph.ts`'s current `PROMPT_VERSION` (read out of the script with a
  `node -e` regex, so the two never drift); zero prints `[5/7] Nothing to extract`. Otherwise it
  pings Wanda the same way step 4 does and runs `graph:extract`, or WARNs "Wanda unreachable -
  graph extraction skipped" and leaves `kg_raw` as it was. `graph:build` then runs only when the
  graph is stale (`meta.kg_built_at` older than `meta.last_ingest` or `meta.last_knowledge_sync`,
  or extraction just ran) — with `--no-embed-merge` when Wanda didn't answer, so a build never
  blocks on the network either.
- **It only pushes when the devserver answers.** The box is behind the same VPN as Wanda, so step 7
  first runs `ssh -o BatchMode=yes -o ConnectTimeout=8 devserver true`, which takes under a second
  either way. Off the VPN it skips the push with a WARN and a closing "NOT pushed" nudge, still tears
  LM Studio down, and exits 0. A push that fails once started exits 1 after the teardown, like a
  blocked one. Before 2026-09-29 an off-VPN push died under `set -e`, before the teardown, and left
  the enrich model in RAM.

## Architecture in one breath

`scripts/ingest.ts` (scan/parse) → `data/star.db` (SQLite + contentless FTS5, gitignored,
fully regenerable) → `scripts/enrich.ts` (LM Studio, writes headline/bullets per session,
tagline/overview/category per project) → `scripts/embed.ts` (chunks via `src/lib/chunking.ts`,
hash-reconciles the `chunks` table, embeds pending chunks into `vec_chunks` via Wanda) →
server components query via `src/lib/queries.ts`. Search is `src/lib/search.ts`: BM25 over
`chunks_fts` (terms ORed) plus a KNN over `vec_chunks` (one per `kind` partition), fused with RRF
(`RRF_K = 10`, `DEFAULT_WEIGHTS` = bm25 1 : vec 3), grouped to parents by their best chunk. Every hit
carries provenance (ranks, similarity, RRF score, section). It falls back to keyword search with a
`notice` instead of ever throwing.
`npm run eval` (`scripts/eval-retrieval.ts`, note `docs/lab/05`) is what tunes it, and its defaults are
imported from `search.ts`, so a plain `npm run eval` always measures what ships. Session 5 kept k = 60,
1:1 weights, depth 60 and 2,560-d float32 vectors on the numbers (PLAN §3); **hostname-redaction Session
3 moved fusion to k = 10 / 1:3** once the corpus had settled — hybrid recall@5 +0.13 [+0.05, +0.22] and
hybrid+graph +0.09 [+0.01, +0.17], no regression in recall@10 or MRR, under a rule fixed before the
measurement. Each knob *alone* failed that rule, so they are adopted as a pair; `--rrf-k 60 --weights 1,1`
reproduces every result file written before 2026-09-20. Depth stayed 60.
The atlas is `scripts/atlas.ts` (exact kNN over the card vectors → `umap-js` → k-means++ in
`src/lib/atlas/kmeans.ts` → LLM names) writing `atlas_points` / `atlas_clusters`; `/atlas` reads them via
`src/lib/atlas/queries.ts` and draws a canvas island (`src/components/atlas/AtlasMap.tsx`) whose colours
`src/lib/atlas/palette.ts` decides server-side (note `docs/lab/03`).
The knowledge graph lives in `kg_*` tables (`src/lib/kg/`, note `docs/lab/06`). `scripts/build-graph.ts`
builds the nodes and edges the DB and config already know. `scripts/extract-graph.ts` asks Wanda's
`qwen3.8-27b` for each session's entities and quoted relations, checks them with `validateExtraction`
(`src/lib/kg/norm.ts`) and stores the result in `kg_raw`. `resolveGraph` (`src/lib/kg/resolve.ts`, pure, note
`docs/lab/07`) turns those rows into nodes, aliases (each with the `how` it joined), edges and `kg_mentions`
inside the same `graph:build` transaction.
The copilot's `search_sessions` / `search_knowledge` call `search()` in hybrid mode
(`src/lib/copilot/tools.ts`, where `runTool` is async). `similarItems` (the detail pages'
`SimilarBlock`, the copilot's `find_similar`) is a card-to-card KNN read from the DB, with no
embedding call. Its graph tools — `graph_neighbours`, `graph_path`, `entity_timeline` — read
`src/lib/kg/queries.ts` (the same in-process, DB-mtime-cached adjacency `/graph` uses); an
unresolved name returns `candidates`, never a guess. `src/lib/kg/graphrag.ts`'s
`buildGraphContext` (note `docs/lab/08`) is GraphRAG-lite: a 1-hop entity expansion from a
handful of session ids, no LLM call. `search_sessions` always attaches it as `graph_context`;
`COPILOT_GRAPHRAG=1` (off by default) additionally prefetches it from a round-0 hybrid search and
folds it into the system prompt — off by default because the eval shows the same naive,
equal-weight fusion this is built on *hurts* ranked retrieval (`hybrid+graph` in
`scripts/eval-retrieval.ts`), so spending a search on every turn isn't free.
**Hostname redaction** (`src/lib/redact.ts`, note `docs/lab/10`) sits in the write path, not in a cleanup
script: `redactText` (emails → hosts → IPs) runs at four seams — three in `scripts/ingest.ts` (between
`parseSession` and `extractTech`; the `--git-sessions` commit subjects and paths; the result of
`describeFromMarkdown`) and one in `scripts/knowledge-sync.ts` — so **a plain `npm run ingest` IS the sweep**
and the `.md` sources keep their real hostnames. `findLeaks` is the same scan read as a guard
(`npm run redact:check`), wired into `sync-data.sh` as a hard gate immediately before `push:db`, and run
again by `push-db.sh` on the snapshot it is about to ship.
**Name redaction** (`src/lib/redact-people.ts`, roadmap `.planning/name-redaction/`) is `redactText`'s
fourth stage (emails → hosts → IPs → **people**): each listed person becomes their approved role ("a
tester", then "the tester"), falling back to "a colleague", with a slug in identifiers. Its list is the
gitignored `config/redact-people.local.json`, loaded by every writer through `scripts/lib/redactor.ts`,
so the seams are the four above plus enrich's outputs, atlas's label prompt and labels, extract-graph's
prompt fields and `norm.ts`'s privacy screen. The list's `keep` spellings (Kam's, plus any first name
Kam has cleared) are never redacted; role strings are `ban`ned in
`config/kg-overrides.json` so "a colleague" never becomes one graph node. The session
parser is
`src/lib/parse-session.ts`; tech extraction is `src/lib/tech.ts`; scan roots / fork list / sibling
groups / LLM endpoint live in `config/portfolio.json`.

**Shared LLM plumbing** (`src/lib/llm/`, used by scripts and the Next server alike):
- `client.ts` is the one OpenAI-compatible client: `postJson`, `withRetry`, `pool`, `chatOnce`,
  `chatComplete` (the same call, returning `usage` and `finish_reason` and taking extra body fields such
  as `response_format`), `embedBatch`. These are enrich's retry semantics, factored out.
- `config.ts` resolves embeddings via `getEmbedConfig`: `EMBED_URL` / `EMBED_MODEL` /
  `EMBED_API_KEY` / `EMBED_DIMS` / `EMBED_BATCH` / `EMBED_CONCURRENCY` env, then the
  `embeddings` block in `config/portfolio.json`, then the copilot's URL and key. It also
  provides the batch-chat endpoint (`getChatEndpoint`).
- `embed.ts` has `embedDocuments` (index time) and `embedQuery` (instruct-prefixed, LRU-cached,
  8 s timeout, throws `EmbedUnavailableError`).

Vectors go in sqlite-vec's `vec_chunks` (vec0) inside star.db, next to `chunks` and
`chunks_fts`. The roadmap is `.planning/embeddings-graph-lora/`; the learning notes are in
`docs/lab/`, indexed by `docs/lab/README.md` — whose "The arc" section is the cross-technique
comparison (what each layer cost, what it bought, and the three results where the honest answer is
"no measurable difference").

**Copilot knowledge base**: `knowledge/**/*.md` (checked in, human-editable — project briefs,
portfolio overview, theme docs, FAQ) is written by Claude via the `/build-knowledge` skill
(NOT by enrich.ts — whole-history synthesis is deliberately a laptop/Claude job) and synced
into the `knowledge` table by `npm run knowledge:sync`. It ships to the devserver inside
star.db via `push:db` — knowledge refreshes never need a Docker rebuild, so the finisher after
`/build-knowledge` is `npm run knowledge:push` (sync + embed + push:db), not `deploy`. The copilot reads it
through `get_project_brief` (`src/lib/copilot/knowledge.ts`) and `search_knowledge` (hybrid over
the knowledge chunks, returning each doc's matched section, not the whole doc), and a
compact project catalog (`src/lib/copilot/catalog.ts`) is injected into the system prompt so
the model resolves names without a tool round.

## Constraints & gotchas (hard-won — do not rediscover)

- **LM Studio must run on port 1235** (`lms server start --port 1235`). OrbStack owns :1234
  on this machine and answers with 404s that look like a broken LM Studio.
- **`/v1/models` lists *downloaded* models, not loaded ones** — it answers 200 with a full
  list while nothing is resident, so it is useless as a readiness check. A cold model
  JIT-loads on the first completion and every request in flight during that load comes back
  as a **500 HTML error page** (hence "first run fails, second run is fine"). `scripts/enrich.ts`
  handles this with a serial `warmUp()` before the worker pool plus backoff retries on 5xx
  (`chatOnce`); real load state comes from `/api/v0/models` (`state: loaded | not-loaded`).
  Keep both — the pool must never be the thing that triggers the load.
- **Local models are thinking models** (gemma-4-26b-a4b-qat etc.): they spend tokens on
  `reasoning_content` before any content. JSON tasks need `max_tokens ≥ 2000`;
  `/no_think` and `enable_thinking:false` do NOT work; `response_format: json_schema`
  makes the QAT Gemma degenerate into repetition. `scripts/enrich.ts` already handles this
  (fenced-JSON parse + retry at 2× budget) — keep that pattern.
- **Contentless FTS5 tables** reject `DELETE FROM`; use
  `INSERT INTO <t>(<t>) VALUES('delete-all')` (see `rebuildFts` in `src/lib/db.ts`).
- **Contentless FTS5 tables return NULL from `snippet()` and `highlight()`**, because they store no
  text. The `snippet(sessions_fts, …)` in `searchSessions` has always been NULL. Search snippets are
  built in JS (`highlightSnippet` in `src/lib/search.ts`) from `chunks.text` with the markdown
  stripped. Don't make `chunks_fts` an external-content table to get `snippet()` back: FTS5 answers a
  full scan of such a table from the content table, so the `COUNT(*) FROM chunks_fts` drift check in
  `scripts/embed.ts` would silently compare `chunks` with itself.
- **Never ingest `*.local.md`** session files — they are credentials. The nexusos README
  leads with a live admin JWT; the description extractor in `scripts/ingest.ts` filters
  credential/blob/HTML lines and any change there must keep those filters.
- **Enriched columns are owned by enrich, not ingest** — ingest upserts must never
  overwrite `headline/value_bullets/tagline/overview/category/enriched_at`.
- **`ingest` before `enrich`, always** — new session files enter the DB only via `ingest`, and
  `enrich` only touches rows with `enriched_at IS NULL`. So `enrich` silently does nothing when the
  DB is stale (new `.md` on disk, not yet ingested) or already fully enriched — it is NOT broken.
  Ingest's summary line is the disk count: `session logs read: L live + A archived`, from the same
  walk it ingests with. DB rows = those + git-derived rows (no file) + any rows it HELD. `npm run sync`
  enforces the order and prints both on every run, which is why it is the preferred entry point
  over running the steps by hand. (A raw `find` overcounts: it can't see skipEntries or aliases.)
- **Archived roadmaps stay in, and a moved log keeps its row** (`scripts/lib/session-files.ts`). Before
  2026-10-09, ingest read only `.planning/sessions/` and pruned every row whose file was gone, so each
  `/archive-roadmap` (`git mv` to `.planning/archive/<roadmap>/sessions/`, same name, same bytes) deleted
  its sessions. The cascade took `kg_raw` and the embed reconcile took the chunks: 305 sessions were lost,
  203 came back from the 30 Sept `/export` via `restore:sessions`, and 102 were re-enriched. Now:
  - Ingest reads `.planning/archive/*/sessions/*.md` too (only `sessions/` dirs: never DIGEST/PLAN/TRACKER/
    prompts), so archived logs also count for `hasWrapupSessions` and never flip a project to git mode.
  - `planMoves` re-points a moved row before the upserts, keeping its id, enrichment, chunks and kg_raw. It
    matches on a fingerprint of the stored ingest-owned columns, not on (title, date), and falls back to
    "the old file is gone and the name is unique". Anything ambiguous is reported, never guessed. It covers
    name reuse (a new log written at an archived log's old path).
  - **The hold-all guard**: a row whose file is gone is deleted only by `npm run ingest -- --prune`.
    Otherwise it is kept, listed per project with a reason, and counted in `meta.prune_held`, which
    `sync-data.sh` turns into a WARN plus a closing nudge. A held row still counts everywhere. Don't
    route around it: put the file back, or `--prune` if it went on purpose.
  - Symlinked projects are followed (the `~/_Dev/gx10-*` repos live in `~/gx10/` since 5 Oct, and were
    silently unscanned until this fix). A link that resolves to another project is an alias and is
    skipped (`open-translate` → `sovereign-translate`). A broken link's rows are held. A missing scan
    root stops ingest before it writes anything.
  - The roadmap folder name now lands in `sessions.file_path`, a guarded column. A roadmap named after a
    person would block the push: rename the folder.
  - **Never run `/build-knowledge` while sessions are missing.** It reads only the DB and would rewrite a
    project's brief from the shortened history. Restore first.
- **Redaction is in the write path, so `npm run ingest` is the sweep — except for rows with no
  source.** Ingest walks the disk, so a project deleted from `~/_Dev` (matomo, matomo-tags), a
  sticky git-derived session with no `.md`, and a row the prune guard HELD are never revisited and keep
  whatever text they last had.
  `npm run redact -- --sweep [--apply]` is the instrument for exactly those: it rewrites ingest-owned
  text columns in place, never the enrich-owned ones (`--stale-enriched --apply` NULLs `enriched_at`
  so the model redoes those properly) and never `chunks` / `kg_*`, where editing text without
  recomputing `text_hash` would leave a vector describing a string that no longer exists.
- **`redact -- --changed-sessions` is a PRE-sweep measurement.** It lists the sessions whose text the
  rule *would* change; run it after `npm run ingest` has already redacted them and it correctly
  returns nothing. Capture it before the sweep (or from a `.backup` snapshot via `STAR_DB_PATH`) when
  you need it to drive `graph:extract --sessions`.
- **A `kg_raw` quote must stay verbatim, so redacting text invalidates it.** A quote that held a
  hostname is no longer a substring of the stored session, and it must not be patched — rewriting a
  stored quote manufactures evidence. Re-extract those sessions instead:
  `npm run graph:extract -- --force --sessions "<ids>"`. Bumping `PROMPT_VERSION` would work too and
  costs 2¼ h re-extracting the sessions whose text never changed.
- **`embed` comes last: ingest → enrich → knowledge:sync → embed.** `embed` chunks what is *in
  the DB*, so a new `.md` needs `ingest` first. Run it before `enrich` and a new session's card is
  embedded from its summary's opening, then re-embedded once enrich writes the headline: one wasted
  request each, never wrong. Chunks are hash-reconciled (`${kind}:${ref_id}:${section}:${seq}` +
  sha256 of the text), so an unchanged corpus costs zero requests, and "Nothing to embed." is
  the normal answer, not a bug.
- **The `--plan` gate contract**: `npm run embed -- --plan` reconciles the `chunks` table (it
  writes; no network) and prints `endpoint=<url>`, `unembedded=<n>` (no vector), `local=<n>` (a
  `local:` vector awaiting Wanda) and, last, `pending=<n>` (what a Wanda run takes: both).
  `sync-data.sh` parses them by prefix, so keep their format. `--dry-run` is the one that writes
  nothing; it labels the local chunks a Wanda run would take back `heal`.
- **`EMBED_SECTIONS` changes the index, not a query.** It narrows which *session* sections get
  chunked (`card,summary,decisions,next,changes`; projects and knowledge are unaffected), and the
  reconcile deletes chunks and vectors for the dropped ones. Unset it and they re-embed (~2 min for
  the full corpus). A typo is refused. For a look without touching the DB, use `lab:chunks`.
- **The eval is the yardstick, so keep it honest.** `eval/questions.jsonl` (validated by Kam
  2026-09-18) lists each question's expected items. They were found by SQL over the raw text, never by
  the systems under test, so don't "fix" an expectation by running search. After editing a question,
  re-run `npm run eval`: each results file records the set's sha, and `--compare` warns when two
  differ. Question vectors are cached in `eval/.cache/embeddings.json` (gitignored), keyed by model
  and the exact instruct text, so a new or edited question needs Wanda once. `search()`'s
  `queryVector` (replay a cached embedding) and `weights` (per-list RRF) exist for the eval; their
  defaults change nothing.
- **Build a what-if index on a scratch copy, never on `data/star.db`.** Run
  `sqlite3 data/star.db ".backup $S/x.db"`, then either `STAR_DB_PATH=$S/x.db EMBED_SECTIONS=… npm run embed`
  or `STAR_DB_PATH=$S/x.db EMBED_DIMS=… npm run embed -- --rebuild`. Both are offline: they only drop
  or truncate vectors. Then run `STAR_DB_PATH=$S/x.db npm run eval -- --no-save --compare
  eval/results/<file>.json`. The eval cuts cached question vectors to the index's width.
- **`embed --rebuild`** is required after changing `EMBED_MODEL` / `EMBED_DIMS`: embed refuses to
  mix vectors, comparing `meta.embed_model` and the width in `vec_chunks`' DDL with the config.
  Same model at a narrower width → vectors are kept (Matryoshka-truncated). Model change or
  widening → the table is recreated and everything re-embeds. An *empty* `vec_chunks` at the wrong
  width is simply recreated.
- **The local embedder is a measured stand-in, never a second index.**
  - LM Studio can't serve an MLX embedding model. Its MLX engine declares `"domains": ["llm"]`, and
    the Domain Type override is GGUF-only, so `mlx-community/Qwen3-Embedding-4B-mxfp8` loads as a
    chat model.
  - `embeddings.local` is the official `Qwen/Qwen3-Embedding-4B-GGUF` Q8_0 (LM Studio key
    `text-embedding-qwen3-embedding-4b`). Its header carries `qwen3.pooling_type = 3` (last) and
    `add_eos_token = true`, Wanda's recipe, so it needs no flags.
  - Measured 2026-09-29 (`docs/lab/05`, "A second runtime"): median cos 0.9997 against the stored
    Wanda vectors. An all-local index passes the eval gate only at the edge: hybrid recall@5 −0.01
    [−0.02, +0.00].
  - So it may only fill gaps in the index of the model its `standsInFor` names. `embed.ts` refuses
    anything else, and refuses `--local` with `--rebuild` or `--force`. Every vector it makes is
    tagged `local:` and healed by the next Wanda run.
  - Re-run `npm run lab:embed-parity`, and the `--all --write` + eval pair, before changing the
    GGUF or its quantisation, or trusting a new LM Studio llama.cpp runtime.
  - The container never uses it: it can't reach the laptop, and it embeds every query with Wanda.
- **vec0 metadata can't be NULL** ("Expected integer for INTEGER metadata column project_id,
  received NULL"). Knowledge docs about no single project (overview, themes, FAQ) are stored with
  `project_id = 0` in `vec_chunks`; `chunks.project_id` keeps the NULL. No project has id 0, so a
  KNN filtered by a real project id never matches them.
- Data quirk: the lone 2025-02-25 session (it-assets) is a suspected typo for 2026-02-25;
  kept as found, and the overview contribution graph caps at 53 weeks because of it.
- **Star indexes itself.** `skipEntries` in `config/portfolio.json` (`[".obsidian", "starnest2", "starnest"]`)
  doesn't list it, so this repo is a project row (`star`) and its session logs (live and archived) are
  ingested, embedded and graphed like any other's. Anything written into a Star session log reaches the DB, and it and every commit message
  reach the public `origin`. That is why the name-redaction roadmap (`.planning/name-redaction/`) keeps
  names out of both.
- **Never name an individual other than Kam** in anything checked in or written into the DB's sources:
  session logs, commit messages, `knowledge/**`, docs, lab fixtures (use made-up names). Refer to people
  by role, falling back to "a colleague". `/wrapup` (planning ≥ 1.7.0) and `/build-knowledge` say the
  same; the people rule is the backstop, not the control. A first name Kam clears (2026-11-23: one, after
  an archived roadmap's folder carried it into the guarded `sessions.file_path`) moves from `people` to
  `keep` in the local list, then re-ingest and `graph:extract --force` the sessions whose text changed
  (diff against a `.backup` snapshot: `--changed-sessions` can't see a name coming back). Stage explicit paths and run
  `npm run redact -- --people-files $(git diff --cached --name-only)` before committing.
- **The people list is local and its absence is a hard error.** `config/redact-people.local.json` is
  gitignored on purpose (a committed list would publish the names), so git cannot restore it. Every
  writer (ingest, knowledge:sync, enrich, atlas, graph:extract), `redact:check` and `push-db.sh` refuse to
  run without it, before opening the DB, with `PeopleListMissingError`'s restore steps; the rule can
  never silently no-op. Its survey inputs live in gitignored `data/people-survey/`, and the candidate
  detector's dictionary is `data/given-names.txt` (US SSA names, public domain, fetched by
  `npm run people:survey -- --fetch-dict`). Without the dictionary the detector warns that its dictionary
  net is off rather than passing silently.
- **`people_leaks` blocks, `people_unclassified` only warns.** `redact:report` ends with
  `leaks=` / `unclassified=` / `people_leaks=` / `people_unclassified=`, which `sync-data.sh` step 1 parses.
  A *listed* name surviving in the DB means a seam was bypassed, and the guard refuses the push. A new
  person's name is `unclassified` until it is approved into the list: it is NOT redacted and the sync
  still pushes, so triage it (list them with a role + slug, or add the word to `notPerson`).
- **`push-db.sh` runs the guard on its own snapshot**, so every path that ships a DB is guarded,
  `knowledge:push` and a hand-run `push:db` included. A blocked push sends nothing; fix the leak, don't
  route around the script.
- **Star's git history was rewritten on 2026-09-25** (name-redaction S5, `git filter-repo`, scope
  `knowledge/**` only). The first 22 commits kept their SHAs and the 44 after them changed, so **a
  SHA quoted in a session log, tracker or plan from before that date may point at nothing**. The old
  → new map is in gitignored `data/people-survey/s5/commit-map.txt`. A second, smaller rewrite on
  2026-12-23 cleaned six commits that `origin` had not seen yet (`71f2dd4` to `358504c`); their map
  is `data/people-survey/2026-12-23-commit-map.txt`. `origin` (public GitHub) was deleted and
  recreated, and the internal remote was force-pushed. Any clone made before then must re-clone
  rather than pull. Never `git stash` here (`refs/stash` blocks filter-repo and keeps old objects
  alive). The old objects still exist where no one here can reach: the internal GitHub Enterprise
  until an admin runs gc, and GH Archive for commit messages (none held a name).
- **A new name is fixed by listing it, then re-running the write path**, never by editing a row:
  add it to `config/redact-people.local.json` (a role + slug, or `notPerson`), then `npm run sync`
  (ingest is the sweep). `npm run redact -- --changed-sessions` lists the sessions to re-extract with
  `graph:extract -- --force --sessions`, but only before the ingest, as with hostnames. Then VACUUM
  as above. Read each list change the way gate 2 read the wording, before and after
  (`npm run redact -- --report --wording data/people-survey/<file>.md`).
- `better-sqlite3` is a native module: it needs `serverExternalPackages` in
  `next.config.ts`, and it does not load under Bun (run DB one-liners with `node -e`).
- **sqlite-vec loads per connection.** `getDb()` calls `loadVec()` on every open, read-only
  included. Any other connection (a scratch DB, a lab script) must call `loadVec(conn)` itself,
  or `vec0` and `vec_*` fail with "no such module". A failed load only warns
  (`[db] sqlite-vec not loaded … — semantic search disabled`), and `vecAvailable()` /
  `hasVecIndex()` then report false so pages degrade.
- **vec0 wants BigInt integers.** better-sqlite3 binds every JS number as REAL, and vec0 rejects
  REAL for `chunk_id` ("Only integers are allows for primary key values") and for INTEGER
  metadata ("Expected integer … received FLOAT"). Bind those as `BigInt(x)`. Values in a KNN
  `WHERE` and `k = ?` accept plain numbers.
- **Never `VACUUM` or `.dump` star.db with the `sqlite3` CLI**: it has no vec0 module.
  `.backup` and `PRAGMA journal_mode` are page-level and fine with vec0 tables present (verified
  2026-09-18), and they are all `push-db.sh` does. Keep it that way.
- **VACUUM after any redaction that removed text, and only through better-sqlite3 with sqlite-vec
  loaded:** `node -e "const D=require('better-sqlite3'),db=new D('data/star.db');require('sqlite-vec').load(db);db.exec('VACUUM')"`.
  Deleted and rewritten rows leave their old text in free pages (`secure_delete` is off), and `.backup`
  copies free pages to the box, so `redact:check` can pass while the file's bytes still hold a name.
  `PRAGMA freelist_count` should read 0 afterwards.
- vec0 preallocates storage in 1,024-vector chunks per partition (about 10 MB at 2,560 dims),
  so a partition's first vector grows the file by 10 MB. With the full index that is 8 blocks
  (session 6, project 1, knowledge 1) = 80 MB, and `data/star.db` is ~110 MB (it was 12 MB),
  so `push:db` now ships ~110 MB.
- **`tsx` scripts don't load `.env.local`**; only `next dev` does. A script that needs a key
  calls `loadLocalEnv()` from `scripts/lib/env.ts` first (real env wins). Never import it from
  `src/`. They also run as CommonJS (no `"type": "module"`), so there is no top-level `await`: wrap
  the flow in `main().catch(…)` like `scripts/embed.ts`.
- **The atlas is rebuilt from scratch, never updated.** UMAP isn't incremental, so a sync that adds
  sessions can move, rotate or regroup every region; the seed only makes the *same* DB give the same
  map. Cluster ids are by size (0 = largest). A cluster whose members are ≥ 90% unchanged (Jaccard on
  chunk ids) keeps its LLM name, which is what makes a no-change re-run free.
- **Categorical colour is `--series-1..8`, eight on purpose.** The dataviz skill caps categorical hues
  at 8 and, on a scatter, only 3 stay apart in every pairing. The atlas shows 8–16 clusters with 8 hues
  by map colouring: only clusters that touch need a pair that passes the validator's gates
  (`CLASH` / `FLOOR` in `src/lib/atlas/palette.ts`, computed from the hexes — recompute them if a
  `--series-N` changes). Focus modes use one colour against `--cell-0`; search hits are ringed in
  `--ink`, because `--accent` is also `--series-1`'s blue.
- **Graph extraction runs on Wanda, never on LM Studio, and `PROMPT_VERSION` is its key.**
  - The worklist is the sessions without a `kg_raw` row for the current `PROMPT_VERSION` (`"kg-v1"`
    in `scripts/extract-graph.ts`). So bumping it re-extracts *every* session, which takes about
    2¼ hours at concurrency 8. Bump it whenever the prompt or schema changes, and never edit either
    without a bump, or the rows stop being comparable.
  - The request is `qwen3.8-27b` with `response_format: json_schema` (strict), thinking off,
    `max_tokens` 2000 (re-asked once at 4000 when a reply doesn't parse), and a 180 s timeout under
    the gateway's 200 s.
  - The script refuses more than 25 sessions against a local URL: LM Studio is for prompt iteration
    only. Use `--no-schema` there, since the QAT Gemma degenerates under `json_schema`. That mode spells
    the JSON shape out in the prompt (`SHAPE`): without it the model names the relation `type`, not
    `rel`.
  - `kg_raw.json` holds the *validated* reply: kept entities and relations (each with its quote's
    `field`, and `was` when a type-pair mismatch downgraded it to RELATES_TO), the dropped relations
    with the reason, and stats. `dropped_relations` counts quote failures only.
    `npm run graph:extract -- --stats` gives the batch's drop rates offline.
  - Privacy drops (emails, `user@host`, credential-shaped tokens, names containing a `gitAuthors`
    local-part, `ban`) are counted, never stored. So `kg_raw` has no email. The `@`s it does hold (45
    rows) are npm scopes, decorators, CSS at-rules, versions, a bot handle and a sample `@bob` from a
    bug report. Most sit in quotes, but a few are in entity names (`@dnd-kit`, "Use @tailwindcss/vite
    plugin"), so `cleanDisplayName` (`resolve.ts`) strips them from every node name, a session title included.
- **Entity resolution (`graph:build`) merges carefully, and its settings are tied together.**
  - An embedding merge needs the type's cosine (`DEFAULT_THRESHOLDS`, env `KG_THRESHOLD_<TYPE>`), the
    lexical guard and the co-occurrence guard (no session may name two members of a cluster). The
    thresholds were tuned for the `full` recipe (`"{type}: {name} — {description}"`); `name+type` at the
    same values makes 305 merges instead of 55.
  - Judged precision is ~86% for the method alone. The rest was read by hand: every wrong merge found
    in Session 9 is a `split` pair in `config/kg-overrides.json`. After a big sync, re-read
    `npm run graph:build -- --report-merges` and add `split` pairs (or `merge` / `retype` / `ban`,
    which resolution also applies to stored `kg_raw` rows). A single-string `split` entry also skips the
    compact and plural folds (`ExternalSystem:dev server` stays apart from the `devserver` seed).
  - The tech-map only aliases a name that *spells* a label ("PostgreSQL 16" → PostgreSQL). A category's
    members stay their own nodes (Playwright is not Testing), linked by `RELATES_TO` edges with source
    `tech`. So the `tech USES` self-check counts `source='tech' AND rel='USES'`.
  - `data/kg-embed-cache.sqlite` is laptop-only (gitignored under `data/`). It is what makes the build
    reproducible: re-embedding moves vectors by up to 6e-4 (1 − cos), enough to flip a pair within a
    thousandth of a threshold. Deleting it costs one ~85 s rebuild, and the result may differ slightly.
  - The build also writes `kg-resolution.json` beside the DB (the report and every near-threshold pair).
    `npm run lab:kg-merges` reads it.
- **`/export` is unlisted on purpose** (no `NAV` entry, `robots: noindex`): Kam reaches it by URL. It serves
  only what the DB holds, so it is exactly as redacted as the dashboard. The `.sqlite` download is never the
  live file: `getDb().backup()` to `os.tmpdir()`, `VACUUM` with sqlite-vec loaded (free pages keep
  pre-redaction text), `journal_mode=DELETE`, stream, delete. Keep that order. Restoring = copy it over
  `data/star.db` on the laptop, then `npm run push:db`; there is no in-app import (the box's DB is `:ro`).
- **`/api/retrieve` is dev-only and gated.** `src/app/api/retrieve/route.ts` returns the app's real
  hybrid search as JSON (each hit's matched *chunk text*, not a snippet) so the LoRA lab can build RAFT
  contexts from the same retrieval the copilot uses. It **404s unless `STAR_RETRIEVE_API=1`**, is
  deliberately absent from `docker-compose.yml`, and the container must never serve it. Run it as
  `STAR_RETRIEVE_API=1 npm run dev`.
- **OrbStack owns :3000 too**, not just :1234. `npm run dev` therefore lands on :3001 and a hard-coded
  `localhost:3000` gets OrbStack's 404 — the same false symptom as the LM Studio port. `retrieve.py`
  probes 3000–3003 (or `STAR_APP_URL`) instead of trusting the default.
- **The in-app tour is vendored, not written here.** `src/showcase/runtime/` and
  `src/showcase/ShowcaseTour.tsx` come from `showcase runtime vendor` (the `showcase` plugin in
  cc-star-skills) and are never edited: vendor again. Star's own part is
  `src/showcase/showcase-adapter.ts`. `<ShowcaseTour />` is mounted once in `layout.tsx` and loads the
  runtime only for `?showcase=<id>` or a tour already under way, so no other page pays for it.
  - The tour's source is `showcase/tours/star-pitch.json`. The browser fetches the copy in
    `public/showcase/tours/` and the clips in `public/showcase/voice/` (`voice.dir`), so **run
    `showcase runtime vendor` after editing a tour**; `film --in-app` refuses a stale copy.
  - The entry point is the "Take the tour" `<Link>` in the Overview hero (`/?showcase=star-pitch`;
    `&showcaseStep=search` starts at a step). The search step is a plain GET form, so the tour crosses
    one full page load and resumes from the tab's sessionStorage.
  - The copilot stays out of a tour: the adapter marks `<html data-showcase-tour>` and `globals.css`
    hides `[data-copilot]` (the launcher and the drawer).
  - The payoff beat spotlights one session by its title (BM25 #8 for "meeting transcripts" on
    2026-10-11). On live data that holds only while the session stays among the 30 keyword hits. If
    the tour sticks there, re-point `anchors.results`, rehearse, and vendor again.
  - Both films (`showcase film star-pitch`, with or without `--in-app`) play the frozen
    `showcase/.cache/snapshot.db` with `COPILOT_ENABLED=0`. `.dockerignore` keeps `showcase/` (and that
    155 MB snapshot) out of the build context; `public/showcase/` and `src/showcase/` are what ship.
- **`lab/` is not part of the app.** Nothing in `src/` imports it, it is a separate `uv`/CPython-3.12
  project (MLX has no 3.14 wheels), and its `data/`, `adapters/` and `export/` are gitignored and
  regenerable — `export/` holds *fused* models at 7.5 GB each, so never stage it. They were also
  built before name redaction, so they can hold people's names: a known, **unshipped** exception
  (name-redaction PLAN §3). Never publish, upload or share them, and regenerate them from the redacted
  DB before any of it ships. `results/*.md`
  and `*.json` are the exception: they are checked in, because they are the measurement. Its Wanda client (`lab/lora/llm.py`) is a deliberate Python twin of
  `src/lib/llm/client.ts`, not a shared module — keep the retry/pool semantics in step by hand.
- **The LoRA dataset's holdout is `eval/questions.jsonl`.** Every `expect.sessions` id (75, from 45
  questions) is excluded from every split, from projects' "recent headlines", from RAFT distractor
  contexts and from the tool examples; `make_dataset.py` asserts it over every line's `meta.refs`
  before writing. Don't relax that — a tuned model that has seen the eval's answers measures nothing.
  `PROMPT_VERSION` in `make_dataset.py` is the generation cache key, exactly as in `extract-graph.ts`:
  bump it whenever the generation prompt or schema changes.

## Deployment (devserver)

Deployed as Docker on the devserver (`kampoc.gsq.internal:3050`), **front-end + read-only DB
only** — `ingest`/`enrich` never run there. The enriched `data/star.db` is the sole artifact
shipped from the laptop. Two clean channels, both one command:

- **Code → git**: `npm run deploy` pushes to the internal remote
  `git@git.internal.ru.com:kstar/star.git` (laptop remote `devserver`; every box app uses this
  host), then ssh-rebuilds `~/_Dev/star` with `docker compose up -d --build`.
- **Data → rsync** (not git — `data/` is gitignored): `npm run push:db` snapshots
  (`sqlite3 .backup`), converts to `journal_mode=DELETE`, rsyncs, atomic-swaps, restarts the
  container. Rarely run by hand — `npm run sync` ends with it.

Gotchas (hard-won — do not rediscover):
- **Lockfiles written on macOS break the linux `npm ci`** (2026-07-21): npm omits lockfile
  entries for optional deps it didn't select on the resolving platform, so a mac-updated
  `package-lock.json` can be missing linux-only entries (`@emnapi/*` under wasm32-wasi
  variants) — and `npm install` / `npm ci --dry-run` still pass on the Mac, hiding it.
  `scripts/deploy.sh` preflights this in `node:22-slim` and self-heals (regenerate +
  auto-commit) when local Docker is running; keep that preflight. The Dockerfile also
  upgrades to npm 11 before `npm ci` (npm 10 in node:22-slim mishandles bundled optional
  deps) — keep that too, and keep `IMAGE` in deploy.sh in sync with the Dockerfile base.
  Any `npm i` on the Mac can trigger it: on 2026-09-18 `npm i sqlite-vec` dropped the
  `@emnapi/*` entries, and `npm i -D umap-js` and `npm i d3-force` each did it again.
  **After any `npm i`, run `npm run lockfile:fix`** (`scripts/lockfile-fix.sh` — the same
  validate-and-regenerate the deploy preflight does, in the same image, but on demand and
  leaving the result unstaged so it commits with the dependency that caused it).
- **Read-only serve**: the container sets `STAR_READONLY=1`, so `getDb()` opens
  `{ readonly: true, fileMustExist: true }` — no WAL/schema-init. `push-db.sh` MUST rewrite the
  snapshot to `journal_mode=DELETE`: a WAL-mode file on a `:ro` mount throws `SQLITE_CANTOPEN`
  (it can't create the `-shm` sidecar). Local dev only "works" as WAL because sidecars exist on disk.
- **`output: "standalone"`** in `next.config.ts` is required for the image (traces the native
  `better-sqlite3` binary in). Build inside Docker on linux — never copy the mac `.node`.
- **sqlite-vec in the image.** The tracer can't see sqlite-vec's binary: the loader builds the
  path `sqlite-vec-<os>-<arch>/vec0.*` as a string at runtime. Three things in the repo cover it:
  - `next.config.ts` lists `sqlite-vec` in `serverExternalPackages`;
  - `outputFileTracingIncludes["/**/*"] = ["./node_modules/sqlite-vec-*/**"]` copies the platform
    package into the bundle;
  - the Dockerfile's build stage smoke-tests `vec_version()` and `test -f`s that package.

  Without the include the server still starts, but semantic search silently switches off, and
  the warning in `docker logs` is the only sign. At runtime Next loads the ESM entry
  (`index.mjs`). The traced package has no `index.cjs`, so an ad-hoc `require('sqlite-vec')`
  inside the runner image fails, and that is expected.
- **Container embeddings**: compose sets only `EMBED_MODEL=qwen3-embedding-4b`, with URL and key
  falling back to the copilot's `COPILOT_*`. It must be the same model that indexed star.db.
- **Server Actions need `allowedOrigins`** (2026-09-10): the gateway forwards
  `x-forwarded-host: kampoc.gsq.internal` (no port) while the browser's `Origin` is
  `kampoc.gsq.internal:3050`. Next compares them as a CSRF guard and aborts with
  "Invalid Server Actions request" — **container-only, dev has no proxy so it always passes
  there**. `experimental.serverActions.allowedOrigins` in `next.config.ts` lists both
  spellings; keep both if the gateway or port ever changes. Route handlers are unaffected,
  which is why the copilot's SSE endpoint never hit this.
- **TLS route is a MANUAL step**: `python3 ~/setup-tls-gateway.py add` on the box (the home-dir
  copy is canonical, not the stale `~/_Dev/it-assets/` one). Select ONLY `star-web-1 :3050`. It
  rewrites the box's `docker-compose.yml` to strip the host-port line — reconcile before the next
  `git pull` so they don't fight.
- Image excludes `scripts/`, `config/`, `lab/` and `eval/` (`.dockerignore`); the runtime never imports them.

## Conventions

- Dark-only design; tokens in `src/app/globals.css` (dataviz reference palette — sequential
  blue ramp `--cell-0..4` for graph cells, categorical `--series-1..8` for marks). Text wears ink
  tokens, never series colors.
- All pages are server components with `export const dynamic = "force-dynamic"`; hover
  tooltips are CSS-only (`.tip` + `data-tip`) and forms are plain GET forms. Client JS is
  confined to islands dropped into those server pages — the copilot (`src/components/copilot/`)
  `InfiniteSessions`, the in-app tour (`src/showcase/ShowcaseTour.tsx`, which renders nothing) and the atlas map (`src/components/atlas/AtlasMap.tsx`, which reads its colour
  tokens once at mount and applies its view with `ctx.setTransform`, never a CSS transform). When an island needs more server-rendered rows, have it call a
  server action that returns **rendered JSX** (see `src/app/latest-actions.ts`) rather than
  JSON: the row component stays a server component and its markdown never crosses to the client.
- **`.tip` must never carry a `transform`.** A transform makes the element a stacking context,
  which seals the tooltip's `z-index` inside it so later siblings paint over it — this is why
  contribution-graph cells put `hover:scale-125` on an inner span. Raising the z-index does not
  fix it (tried twice); the scrollport's `paddingTop`/`paddingInline` are what keep the tip
  from being clipped by `overflow-x`'s implied `overflow-y`. The tip is centred and `nowrap`, so
  a badge at the right end of a row adds `.tip-end` (`<Badge end>` in `cards.tsx`), which opens
  it leftwards; a centred tip there runs off the page.
- **Every long-form DB text field is markdown** (session summary/decisions/remaining work,
  change descriptions, project overview/description) — render it through `<Markdown>` or
  `<MarkdownInline>` from `src/components/markdown.tsx`, never as a bare string. Styling is the
  shared `.prose` block in `globals.css` (`.prose-sm` for the copilot, `.prose-inline` for
  truncated one-liners and anywhere inside a card-wide `<Link>`, where a nested `<a>` is invalid).
- PLUTO alignment (`/Users/kstar/_Pluto/pluto-framework`): frontend already matches the
  mandated stack; SQLite is a deliberate v1 deviation from Postgres 17 + Liquibase.
  Session summaries go to `.planning/sessions/` via `/wrapup`.
