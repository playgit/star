#!/usr/bin/env bash
# Push a freshly-enriched star.db to the devserver and reload the dashboard.
#
# The deployed dashboard is read-only against the DB, so "pushing enrichments"
# is just shipping a new star.db and restarting the container. We snapshot via
# `sqlite3 .backup` to get a consistent, WAL-free single file (never rsync a
# live DB), upload to a staging name, then atomically swap + restart on the box.
#
# Before anything leaves the laptop, the snapshot itself goes through the redaction guard
# (`npm run redact:check`), so every path that ships a DB is guarded — `npm run sync`'s step 6
# already was, but `push:db` by hand and `knowledge:push` were not. It checks hostnames, listed
# names (every guarded column, and a MATCH probe per name on every FTS5 table), and so it needs the
# gitignored people list: without it nothing is snapshotted or sent (.planning/name-redaction §2).
#
# Usage: npm run push:db        (or: bash scripts/push-db.sh [ssh-host])
# Env:   STAR_DB_PATH           the DB to ship (default data/star.db)
set -euo pipefail

DEVBOX="${1:-devserver}"
REMOTE_DIR="_Dev/star"
LOCAL_DB="${STAR_DB_PATH:-data/star.db}"

cd "$(dirname "$0")/.."

[ -f "$LOCAL_DB" ] || { echo "✗ $LOCAL_DB not found — run 'npm run ingest && npm run enrich' first." >&2; exit 1; }
PEOPLE_LIST="config/redact-people.local.json"
[ -f "$PEOPLE_LIST" ] || {
  echo "✗ $PEOPLE_LIST is missing — the approved people list the guard checks names against." >&2
  echo "  It is gitignored and local to this laptop, so git cannot restore it. Nothing was pushed." >&2
  echo "  See the message npm run redact:check prints, or .planning/name-redaction/PLAN.md §2." >&2
  exit 1
}

# mktemp creates the stub; the snapshot sits beside it as <stub>.db. Remove both, and any
# sidecar the checks leave beside the snapshot, or every failed push leaves files in $TMPDIR.
STUB="$(mktemp -t star-push)"
SNAP="${STUB}.db"
trap 'rm -f "$STUB" "$SNAP" "$SNAP-shm" "$SNAP-wal" "$SNAP-journal"' EXIT

echo "▸ Snapshotting $LOCAL_DB (consistent copy)…"
sqlite3 "$LOCAL_DB" ".backup '$SNAP'"
# The dashboard opens the DB read-only on a :ro mount; a WAL-mode file would
# need to create a -shm sidecar and fail with SQLITE_CANTOPEN. Rewrite the
# snapshot to rollback-journal mode so it opens read-only with no sidecars.
sqlite3 "$SNAP" "PRAGMA journal_mode=DELETE;" >/dev/null

# The guard runs on the snapshot, not on $LOCAL_DB: it is the bytes about to ship that must be
# clean, and a sync writing to the live DB meanwhile cannot change the verdict.
echo "▸ Checking the snapshot for private data (redact:check)…"
if ! STAR_DB_PATH="$SNAP" npm run --silent redact:check; then
  echo "✗ redact:check failed on the snapshot (hostnames, listed names or FTS) — nothing was pushed." >&2
  echo "  Read them with: STAR_DB_PATH=$LOCAL_DB npm run redact:report" >&2
  echo "  A plain npm run ingest redacts every row with a source; npm run redact -- --sweep the rest." >&2
  exit 1
fi

echo "▸ Uploading to $DEVBOX:$REMOTE_DIR/data/star.db.new…"
ssh "$DEVBOX" "mkdir -p $REMOTE_DIR/data"
rsync -az "$SNAP" "$DEVBOX:$REMOTE_DIR/data/star.db.new"

echo "▸ Swapping in + restarting container…"
ssh "$DEVBOX" "cd $REMOTE_DIR && mv -f data/star.db.new data/star.db && docker compose restart web"

echo "✓ Enrichment pushed. Live at https://kampoc.gsq.internal:3050"
