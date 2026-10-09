# Star — Portfolio Dashboard

A locally-hosted dashboard of everything worked on and delivered across `~/_Dev` and `~/_PRJ`.
It ingests the `/wrapup`-style session summaries from every project's `.planning/sessions/`
folder (and the `.planning/archive/<roadmap>/sessions/` folders `/archive-roadmap` retires them
to) into SQLite, enriches them with value-language summaries via a local LLM (LM Studio),
and presents it all as a searchable, drill-down dashboard: contribution graph, project cards,
technology map, and per-session detail.

## Stack

- **Next.js 16 (App Router) + React 19 + TypeScript + Tailwind 4** — PLUTO's mandated frontend line
- **SQLite (better-sqlite3) + FTS5** — derived, fully regenerable database at `data/star.db`
  (deliberate v1 deviation from PLUTO's PostgreSQL; the schema is plain SQL and ports directly
  to Postgres + Liquibase when the app is PLUTO-ized)
- **LM Studio** (OpenAI-compatible API) for enrichment — see `config/portfolio.json`
- **sqlite-vec** (`vec0` virtual tables inside `star.db`) + **Wanda's `qwen3-embedding-4b`** for
  semantic search. It is being built out under `.planning/embeddings-graph-lora/`, and each
  technique has a learning note in `docs/lab/`.

## Usage

```bash
npm install

# 1. Deterministic ingest: scan projects, parse session markdown, build DB + FTS index
npm run ingest

# 2. LLM enrichment (resumable — only processes rows not yet enriched)
#    Requires LM Studio's server running: lms server start --port 1235
npm run enrich                       # sessions + projects
npm run enrich -- --sessions-only    # or --projects-only
npm run enrich -- --limit 20         # smoke-test a few
npm run enrich -- --force            # redo everything (e.g. after a prompt change)

# 3. Embeddings: chunk sessions/projects/knowledge, embed via Wanda into vec_chunks
#    (resumable, hash-reconciled; needs the VPN and COPILOT_API_KEY in .env.local)
npm run embed                        # embed whatever is pending; "Nothing to embed." = no network call
npm run embed -- --plan              # reconcile + count only; last line is pending=<n> (no network)
npm run embed -- --dry-run           # change nothing; list what would be embedded
npm run embed -- --kind session --ref 635 --dry-run   # one parent's chunks
npm run embed -- --rebuild           # after changing EMBED_MODEL / EMBED_DIMS

# 4. The atlas: card vectors → exact kNN → UMAP (seeded) → k-means++ → LLM cluster labels (a few seconds)
npm run atlas                        # rewrites atlas_points + atlas_clusters; names changed clusters via Wanda
npm run atlas -- --cluster-space hd --clusters 16 --labels none   # experiments: use a scratch STAR_DB_PATH

# 5. The knowledge graph: LLM extraction into kg_raw (Wanda qwen3.8-27b, resumable; the first full run
#    takes hours), then the build: the deterministic layer plus entity resolution of kg_raw
npm run graph:extract                # every session without a kg_raw row for the current PROMPT_VERSION
npm run graph:extract -- --dry-run --session 212   # print the prompt for one session (no network)
npm run graph:extract -- --stats     # quote-drop rate, types, Technology labels, tokens (no network)
npm run graph:build                  # rebuild the kg_* tables: ~85 s the first time (embeds node strings via Wanda
                                     #   into data/kg-embed-cache.sqlite), then ~2.5 s offline
npm run graph:build -- --report-merges   # the merges and refusals nearest each threshold (knobs: docs/lab/07)

# 6. Hostname redaction: the rule, the report and the guard (pure + read-only unless told otherwise)
npm run redact:report                # the dry run over every text column and the on-disk sources
npm run redact:check                 # the guard: silent and 0 when clean, exit 1 on any surviving leak
npm run redact -- --changed-sessions # sessions whose text the rule would change (read BEFORE re-ingesting)
npm run redact -- --stale-enriched --apply   # NULL enriched_at where an enrich-owned column leaks
npm run redact -- --sweep --apply    # rewrite the rows re-ingesting cannot reach (source deleted from disk)
npm run lab:redact                   # the rule's test: false positives, each suffix mode, idempotence

# 7. Run the dashboard
npm run dev                          # http://localhost:3000

# Search from the terminal: the /search engine with each hit's BM25 rank, vector rank and RRF score
npm run search -- "how did I handle diarization"            # hybrid (default); --mode keyword|semantic
npm run search -- "LDAP login" --kind session --project nexusos --limit 10
npm run search -- --similar 212                             # nearest sessions to session 212 (DB only)

# Retrieval eval: eval/questions.jsonl through the old keyword search, BM25 chunks, vectors, hybrid, hybrid+graph
npm run eval                                                # hit@k, recall@k, MRR → eval/results/<date>.json
npm run eval -- --rrf-k 10 --no-save --compare eval/results/2026-09-18.json   # a knob, with paired deltas
npm run eval -- --systems hybrid,hybrid+graph --label graph # graph-expanded candidates vs plain hybrid (docs/lab/08)

# Learning lab (docs/lab/)
npm run lab:cosine                   # embed 6 sentences; cosine by hand vs sqlite-vec (needs the VPN)
npm run lab:chunks                   # chunk distribution, splits, storage maths (offline, read-only)
npm run lab:quant                    # float32 vs int8 vs binary (+ rescoring) on scratch copies of the index
npm run lab:mrl                      # Matryoshka truncation: recall, score drift and size at 1024/512/256/128
npm run lab:kg-norm                  # graph name keys, quote checks, the privacy screen, the extraction validator
npm run lab:kg-resolve               # entity resolution on made-up sessions with a fake embedder (pure)
npm run lab:kg-merges -- --sample 20 # read the last graph:build back: merges, a seeded sample, refusals

# The LoRA lab is Python, not npm: lab/lora/ is a separate uv project (CPython 3.12 + MLX) that
# src/ never imports. See lab/lora/README.md and docs/lab/09-lora.md.
cd lab/lora && uv sync
uv run make_dataset.py               # star.db → SFT dataset (~1,200 Wanda calls, ~50 min, resumable)
uv run mlx_lm.lora -c config/lora-qwen3-4b.yaml   # train the adapter (~2 h on an M4 Max)
uv run evaluate.py --adapter adapters/qwen3-4b    # four arms + LLM judge → results/results-<date>.md
./export.sh adapters/qwen3-4b star-copilot-4b     # fuse → ~/.lmstudio/models/star/ → lms load
```

### Learning lab

Star doubles as a hands-on course in the techniques it uses. `docs/lab/` has one note per
technique — what it is, how it is built *in this repo*, predictions to make before you run
anything, experiments to run, a quiz with folded answers, primary sources, and a paste-ready
walkthrough prompt for a fresh Claude session:

| note | technique |
|---|---|
| [01](docs/lab/01-embeddings-and-chunking.md) | embeddings, cosine, the instruct prefix, Matryoshka, sqlite-vec; chunking and hash reconcile |
| [02](docs/lab/02-hybrid-search-and-rrf.md) | BM25 + KNN, reciprocal-rank fusion, provenance, graceful degradation, similar items |
| [03](docs/lab/03-atlas.md) | dimensionality reduction, UMAP, k-means++, LLM cluster names, map colouring |
| [05](docs/lab/05-eval-and-quantization.md) | hit@k, recall@k, MRR, paired bootstrap intervals; int8, binary and Matryoshka vectors |
| [06](docs/lab/06-knowledge-graphs.md) | graph schema, deterministic edges, LLM extraction with structured output, quote verification |
| [07](docs/lab/07-entity-resolution.md) | canonical keys, union-find, blocking, embedding merges and their guards, judging precision |
| [08](docs/lab/08-graphrag.md) | 1-hop entity expansion, evidence-backed graph tools, and why naive fusion hurts ranking |
| [09](docs/lab/09-lora.md) | LoRA, paraphrase augmentation, RAFT, the holdout, the four-arm eval, fusing and shipping |
| [10](docs/lab/10-redaction.md) | suppression vs redaction vs pseudonymisation, deny-lists, write-path seams, the invalidation cascade |
| [11](docs/lab/11-name-redaction.md) | a survey-built deny-list for names, the detector as a warning, grammar-aware roles, free-page residue, history rewrites |

[`docs/lab/README.md`](docs/lab/README.md) is the index: the lab commands, how to study, a full
glossary, and **The arc** — every technique compared side by side with what it cost and what the
measurements say it bought (chunking alone was the biggest retrieval win; hybrid search is a
robustness win rather than a ranking win; graph context makes ranked retrieval *worse*;
fine-tuning bought format and no knowledge). It ends with a whole-course walkthrough prompt.

Re-run `ingest` any time — it upserts by file path and never touches LLM-enriched columns. It reads
live logs (`.planning/sessions/`) and archived ones (`.planning/archive/<roadmap>/sessions/`, where
`/archive-roadmap` moves them), follows symlinked projects, and when a log moves its row moves with it
(same id, enrichment, chunks and graph). A row whose file has vanished is **held**, not deleted: ingest
lists it and `npm run sync` warns, until `npm run ingest -- --prune` confirms it went on purpose.
**New session files enter the DB only via `ingest`, and only then can `enrich` see them — so after
adding sessions the order is always `ingest` → `enrich`.**

`enrich` only processes rows with `enriched_at IS NULL`, so it is a silent no-op when everything is
already enriched *or* when new `.md` files on disk haven't been ingested yet. An `enrich` that
"does nothing" is almost always the latter — run `ingest` first. To check whether the DB is in
sync with disk, compare the logs ingest read (its summary line) to the DB rows:

```bash
npm run ingest            # "session logs read: L live + A archived; … (N new, M moved); P pruned[, H HELD]"
# DB rows = L + A + git-derived rows (no file) + held rows
node -e "console.log(require('better-sqlite3')('data/star.db',{readonly:true}).prepare('select source, count(*) c from sessions group by source').all())"
```

Lost sessions (a DB built while logs were missing) come back from any snapshot that still holds
them — an `/export` `.sqlite` or a `.backup`: `npm run restore:sessions -- --from <file>` (dry run),
then `--apply`, then `npm run sync`.

## Configuration — `config/portfolio.json`

- `roots` — the directory trees to scan
- `forks` — vendored upstream clones, excluded from tech stats and marked on cards
- `groups` — sibling/duplicate projects linked as "related" (e.g. summit ≈ pluto-summit-staging)
- `lmstudio` — base URL (port 1234 is occupied by OrbStack on this machine, hence 1235),
  chat model, and embedding model. Override per-run with `LMSTUDIO_URL` / `LMSTUDIO_MODEL`.
- `embeddings`: the endpoint, model (`qwen3-embedding-4b`), stored width (`dims`), batch size,
  concurrency and timeout for the vector index. Override with `EMBED_URL` / `EMBED_MODEL` /
  `EMBED_API_KEY` / `EMBED_DIMS`. The key defaults to `COPILOT_API_KEY`, and tsx scripts read it
  from `.env.local` via `scripts/lib/env.ts`.

## How it works

1. **`scripts/ingest.ts`** walks each root, and for every project directory (symlinked ones included, aliases of
   another project skipped — `scripts/lib/session-files.ts`):
   - mines `README.md`/`CLAUDE.md` for name + description (skipping credential-ish noise),
     and manifest files (`package.json`, `pyproject.toml`, `go.mod`, Dockerfiles) for headline tech
   - parses every `.planning/sessions/YYYY-MM-DD-*.md` and `.planning/archive/*/sessions/*.md` with
     `src/lib/parse-session.ts`
     (title, date, branch, commit, Summary/Changes/Decisions/Remaining Work sections,
     `path — description` change bullets), skipping `*.local.md`
   - **redacts private hostnames, emails and IP literals** (`src/lib/redact.ts`) — between
     `parseSession` and tech extraction, on the `--git-sessions` commit subjects and paths, and on
     `describeFromMarkdown`'s result, so nothing downstream ever sees the real names
   - extracts normalized technology labels (`src/lib/tech.ts`) from text + changed file extensions
   - upserts into SQLite and rebuilds the FTS5 indexes
2. **`scripts/enrich.ts`** calls LM Studio (4-way concurrent, resumable) to write:
   - per-session `headline` + `value_bullets` — portfolio-voice, no file paths
   - per-project `tagline`, `overview`, `category`
3. **`scripts/embed.ts`** chunks every session (card, summary, decisions, next, changes), project
   (card) and knowledge doc (one chunk per `##` section) with `src/lib/chunking.ts`, reconciles the
   `chunks` table by key and text hash, and embeds only what is new or changed into sqlite-vec's
   `vec_chunks` (Wanda's `qwen3-embedding-4b`, 2,560 dims).
4. **`scripts/atlas.ts`** maps the card vectors (one per session, project and knowledge doc) onto a
   plane: exact nearest neighbours, UMAP (`umap-js`, seeded), k-means++ on the map, and a name per
   cluster from the copilot's chat model. It writes `atlas_points` and `atlas_clusters`.
5. **The knowledge graph.** `scripts/extract-graph.ts` asks Wanda's `qwen3.8-27b` for each
   session's entities and quoted relations (structured output, resumable, keyed by
   `PROMPT_VERSION`) and stores the checked result in `kg_raw`. `scripts/build-graph.ts` builds the
   nodes and edges the DB and config already know deterministically, then resolves `kg_raw` into
   the same graph (`src/lib/kg/resolve.ts`: canonical keys, embedding merges with a lexical and a
   co-occurrence guard) — nodes, aliases, evidence-backed edges and mentions, all inside `kg_*`
   tables in `star.db`.
6. **Redaction and the guard.** Internal hostnames, Kam's own domains and client domains are
   pseudonymised into the RFC 2606 reserved `.example` TLD on the way *into* the DB
   (`kampoc.gsq.internal` → `devserver.internal.example`, `tm.expertsplus.ai` →
   `tm.client-a.example`), so distinct hosts stay distinct and every URL stays well-formed. The
   `.planning/sessions/*.md` sources keep their real names and are never rewritten; the DB is the
   artifact that ships, so re-ingesting *is* the sweep. `npm run redact:check` is the same scan read
   as a guard, and `npm run sync` runs it immediately before `push:db` — a leak skips the push. Full
   write-up: `docs/lab/10-redaction.md`. **People's names** (everyone's but Kam's) go through the same
   seams as a fourth stage: each listed person becomes a role ("a tester", then "the tester"), from a
   gitignored list that a five-net survey proposed and Kam approved. A listed name blocks the push
   (`push-db.sh` checks its own snapshot too), and an unknown name-shaped word only warns. Write-up:
   `docs/lab/11-name-redaction.md`.
7. **The app** reads the DB directly via server components (`src/lib/queries.ts`). Search goes
   through `src/lib/search.ts`, which runs BM25 over `chunks_fts` and a KNN over `vec_chunks`, fuses
   them with reciprocal-rank fusion and groups the chunks back to their sessions, projects and
   knowledge docs. When semantic search is unavailable it falls back to keyword search with a notice.
   The copilot's `search_sessions` and `search_knowledge` tools run the same hybrid search, and
   "similar sessions/projects" (on the detail pages and the copilot's `find_similar`) are a KNN
   over the stored card vectors, with no embedding call. Its `graph_neighbours` / `graph_path` /
   `entity_timeline` tools read the knowledge graph (`src/lib/kg/queries.ts`), and
   `search_sessions` attaches a free 1-hop graph context to its hits
   (`src/lib/kg/graphrag.ts` — GraphRAG-lite, `docs/lab/08-graphrag.md`).

## Pages

- `/` — stat tiles, GitHub-style contribution graph (click a day), most active projects, latest work
- `/projects` — searchable/filterable grid (category, tech, forks toggle)
- `/projects/[slug]` — overview, tech, per-project activity graph, similar projects, all sessions
- `/sessions/[id]` — delivered-value bullets, summary, changes table, decisions, similar sessions
- `/day/[date]` — everything done on one day
- `/search` — hybrid (keyword + semantic, RRF), semantic or keyword search over sessions, projects
  and knowledge docs; kind and project filters; provenance badges on each hit (`BM25 #3`,
  `VEC #1 (0.81)`, `RRF 0.0325`, `§ decisions`) — see `docs/lab/02-hybrid-search-and-rrf.md`
- `/atlas` — every session, project and knowledge doc on one 2D map by meaning, in named clusters;
  colour by cluster, category, month or project, and ring the hits of a search (a canvas island,
  `src/components/atlas/AtlasMap.tsx`) — see `docs/lab/03-atlas.md`
- `/graph` — the knowledge graph: entities and typed, evidenced relations across every project,
  filterable by type and project, with server-rendered hover cards (a canvas island,
  `src/components/graph/GraphView.tsx`) — see `docs/lab/06-knowledge-graphs.md`
- `/graph/[id]` — one entity: its ego graph, its typed neighbours, and the sessions and quotes
  that evidence each edge
- `/tech` — technology usage ranked by session mentions
- `/export` — *unlisted* (no nav link, reach it by URL): download everything as a readable `.zip`
  (a Markdown file per session log, project and knowledge doc, plus every row as JSON) or as the full
  `.sqlite` (`src/lib/export.ts`, `src/app/api/export/{zip,db}/route.ts`)

## Deployment

Star is deployed to the devserver (`kampoc.gsq.internal`) as a Docker container serving **only the
front-end + a read-only copy of the database**, so it can be viewed by others on the internal
network. Ingest and LLM enrichment stay on the laptop — the enriched `data/star.db` is the only
thing that ever ships to the server. There are two independent, one-command channels:

```bash
npm run deploy     # CODE: git push to the internal remote → rebuild the container on the box
npm run push:db    # DATA: ship a fresh data/star.db + reload  (run after ingest + enrich)
```

Everyday flow to publish new work: `npm run sync`, which runs ingest → enrich → knowledge:sync →
embed → atlas → push:db and skips enrich/embed when nothing is pending (and the atlas when nothing
was embedded). With embeddings the shipped file is
~110 MB (it was ~12 MB), about 80 MB of which is vectors.

The container (`docker-compose.yml`, a `next build --output standalone` image) opens the DB
read-only (`STAR_READONLY=1`) and never writes it, so `push:db` can atomically swap the file and
restart in a couple of seconds. Because `data/` is gitignored and fully regenerable, it travels by
rsync, not git. Code lives in git (internal remote `git@git.internal.ru.com:kstar/star.git`).
TLS/routing is handled once via the shared `~/setup-tls-gateway.py` on the box
(`https://kampoc.gsq.internal:3050`). See `CLAUDE.md` → **Deployment (devserver)** for the
read-only/WAL gotcha and the gateway step.

## Data notes

- 526 sessions across 36 projects with session logs (83 project folders total), 2025-02-25 → 2026-07-03.
- The single 2025-02-25 session (it-assets) is suspected to be a mistyped 2026-02-25; the overview
  graph shows the last 53 weeks so it doesn't stretch the axis. The data is kept as found.
- 3 `*.local.md` credential files under nexusos sessions are deliberately not ingested.
- Hostnames in the DB are **pseudonyms**, not the real names: anything ending `.example` is a
  stand-in (`devserver.internal.example`, `wanda-gpu-2.internal.example`, `client-a.example` …).
  Bare labels (`kampoc`, `wanda-gpu-2`, `evo`) are a recorded exception and survive as written.
  The rule and its tables are `src/lib/redact.ts`.
