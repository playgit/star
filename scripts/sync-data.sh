#!/usr/bin/env bash
# Ship the local session updates you've made, end to end:
#   ingest (scan new/changed *.md into SQLite)  →  enrich (LLM pass via LM Studio)
#   →  push:db (rsync the enriched star.db to the devserver + reload the container).
#
# This is the "push my local updates" button. It only chains the three existing
# scripts; the real work (and its gotchas) lives in ingest.ts / enrich.ts /
# push-db.sh. Guards up front so it fails loudly instead of silently no-op-ing.
#
# Usage: npm run sync           (or: bash scripts/sync-data.sh)
#
# NB: braces + ASCII markers are deliberate — macOS bash 3.2 under `set -u`
# merges a following multibyte char into ${VAR} and dies. See scripts/deploy.sh.
set -euo pipefail

cd "$(dirname "$0")/.."

LMS_URL="http://localhost:1235/v1/models"
LOCAL_DB="data/star.db"

# Count on-disk session files (canonical location: each project's
# .planning/sessions/). *.local.md are credentials and never ingested.
# NB: this is a "did my new files get picked up?" delta signal, not a 1:1 check —
# the DB row count is normally HIGHER because git-derived sessions have no .md.
# Watch the disk count change across ingest, not disk-vs-DB parity.
disk_count() {
  find /Users/kstar/_Dev /Users/kstar/_PRJ \
    -type f -path '*/.planning/sessions/*.md' ! -name '*.local.md' 2>/dev/null | wc -l | tr -d ' '
}
db_count() {
  [ -f "${LOCAL_DB}" ] && sqlite3 "${LOCAL_DB}" "SELECT COUNT(*) FROM sessions;" 2>/dev/null || echo 0
}

# --- Preflight: LM Studio must be up (enrich needs it) --------------------------
# OrbStack owns :1234 and answers 404s that look like a live LM Studio, so enrich
# talks to :1235. Fail here rather than let enrich burn time / error mid-run.
echo "> Preflight: checking LM Studio at ${LMS_URL} ..."
if ! curl -sf "${LMS_URL}" >/dev/null 2>&1; then
  echo "X LM Studio not reachable on :1235." >&2
  echo "  Start it with:  lms server start --port 1235" >&2
  echo "  (OrbStack owns :1234 and 404s look like a broken LM Studio.)" >&2
  exit 1
fi
echo "  OK."

# --- 1. Ingest ------------------------------------------------------------------
echo "> Sessions before ingest:  $(disk_count) *.md on disk | $(db_count) rows in DB (DB >= disk: git-derived have no file)"
echo "> [1/3] Ingesting session files ..."
npm run ingest
echo "> Sessions after ingest:   $(disk_count) *.md on disk | $(db_count) rows in DB"

# --- 2. Enrich ------------------------------------------------------------------
# enrich only touches rows with enriched_at IS NULL; it's a no-op (not broken)
# when nothing is new. Resumable.
echo "> [2/3] Enriching (LLM pass) ..."
npm run enrich

# --- 3. Push to devserver -------------------------------------------------------
echo "> [3/3] Pushing enriched DB to devserver ..."
npm run push:db

echo "OK Sync complete. Live at https://kampoc.gsq.internal:3050"
