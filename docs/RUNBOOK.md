# Star — Operations Run Book

How to deploy Star and keep its data fresh on the devserver. For architecture see
[`../README.md`](../README.md); for hard-won gotchas see [`../CLAUDE.md`](../CLAUDE.md).

## What runs where

| | Laptop (dev) | Devserver (`kampoc.gsq.internal`) |
|---|---|---|
| Role | ingest + LLM enrichment, builds the data | serves the front-end, **read-only** DB |
| Runs | `ingest`, `enrich`, `dev` | Docker container `star-web-1` |
| DB | read/write, WAL | read-only mount (`STAR_READONLY=1`) |

`ingest`/`enrich` **never** run on the box. The enriched `data/star.db` is the only data artifact
that ships there. Code ships via git; data ships via rsync — two independent channels.

## The three commands

| Command | What it does | When |
|---|---|---|
| `npm run deploy` | push `main` → internal git remote, then ssh-rebuild the container | you changed **code** (UI, scripts, Docker) |
| `npm run push:db` | snapshot + ship `data/star.db`, atomic-swap + restart container | you have **already** re-enriched locally and just want the box updated |
| `npm run sync` | `ingest` → `enrich` → `push:db`, with preflight guards | you wrote **new session summaries** and want them live end-to-end |

All three are one command and safe to re-run.

### `npm run deploy` — code
Four stages, all automatic:
1. **Preflight — clean tree**: aborts if you have uncommitted changes (deploy ships HEAD only).
2. **Preflight — lockfile**: validates `package-lock.json` inside `node:22-slim` (the build image).
   If it's not linux-complete — the classic macOS-lockfile failure, see Troubleshooting — it
   regenerates the lockfile in that image and auto-commits the fix. Needs local Docker running;
   if Docker is down it warns and continues (the remote build then becomes your check).
3. `git push devserver main`, then on the box `git pull && docker compose up -d --build`. The box's
   `docker-compose.yml` matches git (network-only, see below), so the pull no longer conflicts.
4. **Verify**: polls `https://localhost:3050` on the box until it returns HTTP 200 (up to ~10 s);
   fails loudly with the `docker logs` command to run if it doesn't.

Live at `https://kampoc.gsq.internal:3050`.

### `npm run push:db` — data only
Snapshots via `sqlite3 .backup` (never rsync a live DB), rewrites the snapshot to
`journal_mode=DELETE`, rsyncs to `star.db.new`, atomically `mv`s it into place, restarts `web`.
Few seconds of downtime.

### `npm run sync` — my local updates, end to end
The "push what I just wrote" button. Preflights LM Studio on :1235 and prints disk-vs-DB session
counts before/after ingest so you can see new files land, then runs ingest → enrich → push:db.
Aborts with a clear message if LM Studio isn't up.

## Prerequisites / first-time setup

- **Internal git remote** (once per laptop):
  `git remote add devserver git@git.internal.ru.com:kstar/star.git`
- **ssh access** to host alias `devserver` (rebuild + rsync use it).
- **LM Studio on port 1235** for enrichment: `lms server start --port 1235`.
  OrbStack owns :1234 and answers 404s that look like a live LM Studio — always use :1235.
- The box clones to `~/_Dev/star`; the container mounts `./data:/app/data:ro`.

## TLS gateway route — MANUAL, one-time per host

The container is **network-only** (no host port); a shared TLS gateway publishes
`https://kampoc.gsq.internal:3050`. Adding the route is an interactive step that must be run on the
box and is intentionally **not** automated (it rewrites compose files and restarts every app on the
gateway):

```bash
# on the devserver
python3 ~/setup-tls-gateway.py add     # the home-dir copy is canonical, not ~/_Dev/it-assets/
# select ONLY:  star-web-1  :3050
```

**Reconciliation (resolved 2026-07-09):** the gateway strips any `ports:` line from the box's
compose. The committed `docker-compose.yml` is now network-only to match, so `git pull` / `npm run
deploy` no longer fight the gateway. Do **not** re-add a `ports:` block.

## Troubleshooting

- **Remote build fails: `npm ci` → `Missing: <pkg> from lock file`** — the lockfile was last
  updated on macOS. npm only records optional deps for platforms it's resolving on, so a
  mac-written `package-lock.json` can omit linux-selected entries (seen 2026-07-21:
  `@emnapi/*` under the wasm32-wasi tailwind variant). The trap: `npm install` and
  `npm ci --dry-run` both pass on the Mac, so it looks fine locally. `npm run deploy` now
  preflights and self-heals this (regenerates the lockfile in `node:22-slim`, auto-commits) —
  so if you hit this error you almost certainly deployed with local Docker not running. Start
  Docker and re-run `npm run deploy`. Manual fix, if ever needed: copy `package.json` +
  `package-lock.json` to a temp dir, run
  `docker run --rm -v "$PWD":/app -w /app node:22-slim sh -c 'npm i -g npm@11 && npm install --package-lock-only'`
  there, copy the lockfile back, commit.
- **`SQLITE_CANTOPEN` on the box** — a WAL-mode DB on a `:ro` mount can't create its `-shm` sidecar.
  `push-db.sh` rewrites the snapshot to `journal_mode=DELETE`; never ship a WAL file. Do not revert.
- **LM Studio "works" but returns 404 / garbage** — you're hitting OrbStack on :1234. Use :1235.
  Local models are thinking models; `enrich.ts` already budgets tokens + parses fenced JSON.
- **`enrich` did nothing** — not broken. It only touches rows with `enriched_at IS NULL`. Either the
  DB is stale (new `*.md` on disk not yet ingested → run `ingest` first; `sync` does this for you)
  or everything is already enriched. Compare on-disk `*.md` (excluding `*.local.md`) with
  `SELECT COUNT(*) FROM sessions`.
- **`deploy.sh: unbound variable`** — fixed 2026-07-09. macOS bash 3.2 merged a Unicode char into a
  `$VAR` name under `set -u`; the scripts now use `${VAR}` + ASCII markers. If you add echo lines,
  keep that pattern.
- **Never ingest `*.local.md`** — they hold credentials (e.g. live JWTs). Both ingest and `sync`'s
  disk count exclude them; keep it that way.
