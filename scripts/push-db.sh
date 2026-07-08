#!/usr/bin/env bash
# Push a freshly-enriched star.db to the devserver and reload the dashboard.
#
# The deployed dashboard is read-only against the DB, so "pushing enrichments"
# is just shipping a new star.db and restarting the container. We snapshot via
# `sqlite3 .backup` to get a consistent, WAL-free single file (never rsync a
# live DB), upload to a staging name, then atomically swap + restart on the box.
#
# Usage: npm run push:db        (or: bash scripts/push-db.sh [ssh-host])
set -euo pipefail

DEVBOX="${1:-devserver}"
REMOTE_DIR="_Dev/star"
LOCAL_DB="data/star.db"

cd "$(dirname "$0")/.."

[ -f "$LOCAL_DB" ] || { echo "✗ $LOCAL_DB not found — run 'npm run ingest && npm run enrich' first." >&2; exit 1; }

SNAP="$(mktemp -t star-push).db"
trap 'rm -f "$SNAP"' EXIT

echo "▸ Snapshotting $LOCAL_DB (consistent copy)…"
sqlite3 "$LOCAL_DB" ".backup '$SNAP'"
# The dashboard opens the DB read-only on a :ro mount; a WAL-mode file would
# need to create a -shm sidecar and fail with SQLITE_CANTOPEN. Rewrite the
# snapshot to rollback-journal mode so it opens read-only with no sidecars.
sqlite3 "$SNAP" "PRAGMA journal_mode=DELETE;" >/dev/null

echo "▸ Uploading to $DEVBOX:$REMOTE_DIR/data/star.db.new…"
ssh "$DEVBOX" "mkdir -p $REMOTE_DIR/data"
rsync -az "$SNAP" "$DEVBOX:$REMOTE_DIR/data/star.db.new"

echo "▸ Swapping in + restarting container…"
ssh "$DEVBOX" "cd $REMOTE_DIR && mv -f data/star.db.new data/star.db && docker compose restart web"

echo "✓ Enrichment pushed. Live at https://kampoc.gsq.internal:3050"
