# Session: Deploy Star to the devserver (front-end + read-only DB)

**Date:** 2026-07-08
**Branch:** main

## Summary

Deployed Star to the devserver (`kampoc.gsq.internal`) as a Docker container serving **only the
front-end + a read-only copy of the database**, so it can be viewed by others on the internal
network. Ingest and LLM enrichment stay on the laptop; the enriched `data/star.db` is the only
artifact that ships to the server. Established two independent one-command channels — code via git
(`npm run deploy`) and data via rsync (`npm run push:db`) — matching the devserver's existing
Docker-compose + shared `tls-gateway` conventions. The container is live and serving HTTP 200 on
`:3050` (home, `/projects`, FTS5 `/search`, `/tech` all verified); the user completed the manual
TLS-gateway route for `https://kampoc.gsq.internal:3050`. Also fixed stale gateway-script
references in the separate `poc-server` repo, and registered Star with the reaper backup inventory
(annotated `archive` since the DB is regenerable). Two incidental bugs were found and fixed: a
pre-existing lockfile drift that broke `npm ci`, and a WAL-vs-read-only-mount `SQLITE_CANTOPEN`.

## Changes

- `next.config.ts` — added `output: "standalone"` for a self-contained Docker image that traces the native better-sqlite3 binary.
- `src/lib/db.ts` — open the DB `{ readonly: true, fileMustExist: true }` when `STAR_READONLY=1` (skips mkdir/WAL/initSchema); laptop behaviour unchanged.
- `Dockerfile` — multi-stage node:22-slim (deps→build→runner), compiles better-sqlite3 for linux in-container, standalone runner, `STAR_READONLY=1` + `STAR_DB_PATH=/app/data/star.db`.
- `docker-compose.yml` — single `web` service `star-web-1`, `3050:3000`, `./data:/app/data:ro`, `restart: unless-stopped`.
- `.dockerignore` — excludes `node_modules`, `.next`, `data/`, `scripts/`, `config/`, docs, vcs.
- `scripts/push-db.sh` (`npm run push:db`) — `sqlite3 .backup` → `PRAGMA journal_mode=DELETE` → rsync → atomic swap → `docker compose restart web`.
- `scripts/deploy.sh` (`npm run deploy`) — `git push` internal remote → ssh `git pull && docker compose up -d --build`.
- `package.json` — added `push:db` and `deploy` scripts.
- `package-lock.json` — clean regen to add missing `@emnapi/*` wasm optional deps so linux `npm ci` succeeds (no runtime dep versions changed).
- `CLAUDE.md` / `README.md` — documented the deployment model, the two channels, and the read-only/WAL and gateway gotchas.
- (separate `poc-server` repo, committed there) `CLAUDE.md` + `README.md` — corrected references from the stale `~/_Dev/it-assets/setup-tls-gateway.py` to the canonical `~/setup-tls-gateway.py`.

## Decisions & Rationale

- **DB ships by rsync, not git** → `data/` is gitignored, 4.7 MB, and fully regenerable; committing a binary that changes every enrich would bloat history. Code goes via git, data via `push:db`.
- **Read-only DB open + `journal_mode=DELETE` on the shipped snapshot** → a WAL-mode file on a `:ro` mount throws `SQLITE_CANTOPEN` (can't create `-shm`). Read-only serve means no sidecars and atomic file-swaps on each push.
- **Internal git remote** `git@git.internal.ru.com:kstar/star.git` (not github origin) → every other devserver app pulls from that host; keeps delivery consistent.
- **Gateway `add` left manual** → it is an interactive multi-select that rewrites compose files and restarts services across ALL apps on the shared gateway; too risky to automate blind.
- **Reaper stub `criticality: archive`** → the DB is regenerable and code is in git, so nothing here needs backing up.

## Remaining Work

- **Reconcile committed `docker-compose.yml` with the box after the gateway route.** `~/setup-tls-gateway.py add` strips the `3050:3000` host-port line from the box's compose; a future `git pull`/`npm run deploy` would re-introduce it and could fight the gateway. Decide the end-state (host-port vs network-only, like it-assets) and align the committed file.
- Optional: push the `poc-server` doc commit to its GitHub `origin` and/or rsync to the box (left to the user's normal flow); optionally refresh the stale `~/_Dev/it-assets/setup-tls-gateway.py` mirror from the home canonical copy.

## Resumption Context

Key files to review when picking this up:
- `docker-compose.yml`, `Dockerfile` — the container definition (watch the host-port reconciliation).
- `scripts/push-db.sh`, `scripts/deploy.sh` — the two delivery channels.
- `src/lib/db.ts` — the `STAR_READONLY` branch.
- `CLAUDE.md` → **Deployment (devserver)** — the gotchas.

Suggested opening prompt for next session:
> "The gateway route for Star is live on the devserver. Reconcile the committed docker-compose.yml with what setup-tls-gateway.py left on the box (host-port line), so future `npm run deploy` / git pull doesn't fight the gateway — match the it-assets network-only pattern if that's cleaner."
