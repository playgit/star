# Star — Portfolio Dashboard

A locally-hosted dashboard of everything worked on and delivered across `~/_Dev` and `~/_PRJ`.
It ingests the `/wrapup`-style session summaries from every project's `.planning/sessions/`
folder into SQLite, enriches them with value-language summaries via a local LLM (LM Studio),
and presents it all as a searchable, drill-down dashboard: contribution graph, project cards,
technology map, and per-session detail.

## Stack

- **Next.js 16 (App Router) + React 19 + TypeScript + Tailwind 4** — PLUTO's mandated frontend line
- **SQLite (better-sqlite3) + FTS5** — derived, fully regenerable database at `data/star.db`
  (deliberate v1 deviation from PLUTO's PostgreSQL; the schema is plain SQL and ports directly
  to Postgres + Liquibase when the app is PLUTO-ized)
- **LM Studio** (OpenAI-compatible API) for enrichment — see `config/portfolio.json`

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

# 3. Run the dashboard
npm run dev                          # http://localhost:3000
```

Re-run `ingest` any time — it upserts by file path, prunes sessions whose files vanished, and
never touches LLM-enriched columns. New sessions then get picked up by the next `enrich` run.

## Configuration — `config/portfolio.json`

- `roots` — the directory trees to scan
- `forks` — vendored upstream clones, excluded from tech stats and marked on cards
- `groups` — sibling/duplicate projects linked as "related" (e.g. summit ≈ pluto-summit-staging)
- `lmstudio` — base URL (port 1234 is occupied by OrbStack on this machine, hence 1235),
  chat model, and embedding model. Override per-run with `LMSTUDIO_URL` / `LMSTUDIO_MODEL`.

## How it works

1. **`scripts/ingest.ts`** walks each root, and for every project directory:
   - mines `README.md`/`CLAUDE.md` for name + description (skipping credential-ish noise),
     and manifest files (`package.json`, `pyproject.toml`, `go.mod`, Dockerfiles) for headline tech
   - parses every `.planning/sessions/YYYY-MM-DD-*.md` with `src/lib/parse-session.ts`
     (title, date, branch, commit, Summary/Changes/Decisions/Remaining Work sections,
     `path — description` change bullets), skipping `*.local.md`
   - extracts normalized technology labels (`src/lib/tech.ts`) from text + changed file extensions
   - upserts into SQLite and rebuilds the FTS5 indexes
2. **`scripts/enrich.ts`** calls LM Studio (4-way concurrent, resumable) to write:
   - per-session `headline` + `value_bullets` — portfolio-voice, no file paths
   - per-project `tagline`, `overview`, `category`
3. **The app** reads the DB directly via server components (`src/lib/queries.ts`).

## Pages

- `/` — stat tiles, GitHub-style contribution graph (click a day), most active projects, latest work
- `/projects` — searchable/filterable grid (category, tech, forks toggle)
- `/projects/[slug]` — overview, tech, per-project activity graph, all sessions
- `/sessions/[id]` — delivered-value bullets, summary, changes table, decisions
- `/day/[date]` — everything done on one day
- `/search` — FTS5 full-text search with `<mark>` snippets, per-project filter
- `/tech` — technology usage ranked by session mentions

## Data notes

- 526 sessions across 36 projects with session logs (83 project folders total), 2025-02-25 → 2026-07-03.
- The single 2025-02-25 session (it-assets) is suspected to be a mistyped 2026-02-25; the overview
  graph shows the last 53 weeks so it doesn't stretch the axis. The data is kept as found.
- 3 `*.local.md` credential files under nexusos sessions are deliberately not ingested.
