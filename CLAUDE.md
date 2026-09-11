# Star — Portfolio Dashboard

Locally-hosted dashboard of everything worked on across `~/_Dev` and `~/_PRJ`. Ingests
`/wrapup`-style session summaries from each project's `.planning/sessions/` into SQLite,
enriches them with value-language copy via a local LLM (LM Studio), serves a dark-first
Next.js UI. Read `README.md` for the full architecture and page map.

## Commands

```bash
npm run sync       # ★ THE BUTTON: ingest → enrich → knowledge:sync → push:db (see below)
npm run dev        # dashboard on http://localhost:3000
npm run lint       # eslint
npx tsc --noEmit   # typecheck

# the individual steps npm run sync chains, for when you want just one:
npm run ingest     # scan + parse + load DB (deterministic, safe to re-run)
npm run enrich     # LLM pass via LM Studio (resumable; --force / --limit N / --sessions-only)
npm run knowledge:sync   # load knowledge/**/*.md (briefs/overview/themes/FAQ) into the DB
npm run knowledge:stale  # which project briefs have fallen behind the sessions (--json)
npm run knowledge:push   # knowledge:sync && push:db — the /build-knowledge finisher
npm run push:db    # ship freshly-enriched data/star.db to the devserver + reload

npm run deploy     # push code → devserver internal remote → rebuild container
```

`npm run sync` (`scripts/sync-data.sh`) is the only thing you normally run, and
`~/Desktop/Star.command` is a **symlink to `scripts/star-command.sh`** — a thin Finder wrapper
around that same script, so edit it in the repo, never on the Desktop. The pipeline is smarter
than the raw chain in two ways worth knowing:

- **It only starts LM Studio when there is something to enrich.** ingest runs first, then it
  counts `enriched_at IS NULL` rows across sessions+projects; zero means the 26B model is never
  loaded at all. When it does load it, it checks real load state and `lms load`s *before*
  enrich's worker pool starts.
- **It offers to unload the model afterwards** (`[Y/n]`, 20s timeout), defaulting to unload
  when the run is what put it in RAM and to keep when it was already resident. `STAR_UNLOAD=1`
  / `STAR_UNLOAD=0` forces either way; the prompt is skipped entirely when stdin is not a TTY.
  It also prints a nudge when project briefs have fallen behind (`npm run knowledge:stale`) —
  regenerating them is a Claude job (`/build-knowledge`), so the script only ever reports.

## Architecture in one breath

`scripts/ingest.ts` (scan/parse) → `data/star.db` (SQLite + contentless FTS5, gitignored,
fully regenerable) → `scripts/enrich.ts` (LM Studio, writes headline/bullets per session,
tagline/overview/category per project) → server components query via `src/lib/queries.ts`.
The session parser is `src/lib/parse-session.ts`; tech extraction is `src/lib/tech.ts`;
scan roots / fork list / sibling groups / LLM endpoint live in `config/portfolio.json`.

**Copilot knowledge base**: `knowledge/**/*.md` (checked in, human-editable — project briefs,
portfolio overview, theme docs, FAQ) is written by Claude via the `/build-knowledge` skill
(NOT by enrich.ts — whole-history synthesis is deliberately a laptop/Claude job) and synced
into the `knowledge` table by `npm run knowledge:sync`. It ships to the devserver inside
star.db via `push:db` — knowledge refreshes never need a Docker rebuild, so the finisher after
`/build-knowledge` is `npm run knowledge:push` (sync + push:db), not `deploy`. The copilot reads it
through `get_project_brief` / `search_knowledge` (`src/lib/copilot/knowledge.ts`), and a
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
- **Never ingest `*.local.md`** session files — they are credentials. The nexusos README
  leads with a live admin JWT; the description extractor in `scripts/ingest.ts` filters
  credential/blob/HTML lines and any change there must keep those filters.
- **Enriched columns are owned by enrich, not ingest** — ingest upserts must never
  overwrite `headline/value_bullets/tagline/overview/category/enriched_at`.
- **`ingest` before `enrich`, always** — new session files enter the DB only via `ingest`, and
  `enrich` only touches rows with `enriched_at IS NULL`. So `enrich` silently does nothing when the
  DB is stale (new `.md` on disk, not yet ingested) or already fully enriched — it is NOT broken.
  Check disk↔DB drift by comparing the on-disk session-file count (`*.md`, excluding `*.local.md`)
  against `SELECT COUNT(*) FROM sessions`. `npm run sync` enforces the order and reports that
  drift on every run, which is why it is the preferred entry point over running the steps by hand.
- Data quirk: the lone 2025-02-25 session (it-assets) is a suspected typo for 2026-02-25;
  kept as found, and the overview contribution graph caps at 53 weeks because of it.
- `better-sqlite3` is a native module: it needs `serverExternalPackages` in
  `next.config.ts`, and it does not load under Bun (run DB one-liners with `node -e`).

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
- **Read-only serve**: the container sets `STAR_READONLY=1`, so `getDb()` opens
  `{ readonly: true, fileMustExist: true }` — no WAL/schema-init. `push-db.sh` MUST rewrite the
  snapshot to `journal_mode=DELETE`: a WAL-mode file on a `:ro` mount throws `SQLITE_CANTOPEN`
  (it can't create the `-shm` sidecar). Local dev only "works" as WAL because sidecars exist on disk.
- **`output: "standalone"`** in `next.config.ts` is required for the image (traces the native
  `better-sqlite3` binary in). Build inside Docker on linux — never copy the mac `.node`.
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
- Image excludes `scripts/` + `config/` (`.dockerignore`); the runtime never imports them.

## Conventions

- Dark-only design; tokens in `src/app/globals.css` (dataviz reference palette — sequential
  blue ramp `--cell-0..4` for graph cells). Text wears ink tokens, never series colors.
- All pages are server components with `export const dynamic = "force-dynamic"`; hover
  tooltips are CSS-only (`.tip` + `data-tip`) and forms are plain GET forms. Client JS is
  confined to islands dropped into those server pages — the copilot (`src/components/copilot/`)
  and `InfiniteSessions`. When an island needs more server-rendered rows, have it call a
  server action that returns **rendered JSX** (see `src/app/latest-actions.ts`) rather than
  JSON: the row component stays a server component and its markdown never crosses to the client.
- **`.tip` must never carry a `transform`.** A transform makes the element a stacking context,
  which seals the tooltip's `z-index` inside it so later siblings paint over it — this is why
  contribution-graph cells put `hover:scale-125` on an inner span. Raising the z-index does not
  fix it (tried twice); the scrollport's `paddingTop`/`paddingInline` are what keep the tip
  from being clipped by `overflow-x`'s implied `overflow-y`.
- **Every long-form DB text field is markdown** (session summary/decisions/remaining work,
  change descriptions, project overview/description) — render it through `<Markdown>` or
  `<MarkdownInline>` from `src/components/markdown.tsx`, never as a bare string. Styling is the
  shared `.prose` block in `globals.css` (`.prose-sm` for the copilot, `.prose-inline` for
  truncated one-liners and anywhere inside a card-wide `<Link>`, where a nested `<a>` is invalid).
- PLUTO alignment (`/Users/kstar/_Pluto/pluto-framework`): frontend already matches the
  mandated stack; SQLite is a deliberate v1 deviation from Postgres 17 + Liquibase.
  Session summaries go to `.planning/sessions/` via `/wrapup`.
