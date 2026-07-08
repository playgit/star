#!/usr/bin/env bash
# Deploy CODE changes to the devserver: push to the internal git remote the box
# pulls from, then rebuild the container there. (For DATA/enrichment updates use
# scripts/push-db.sh — the DB is not in git.)
#
# One-time laptop setup:
#   git remote add devserver git@git.internal.ru.com:kstar/star.git
#
# Usage: npm run deploy         (or: bash scripts/deploy.sh [git-remote])
set -euo pipefail

REMOTE="${1:-devserver}"
BRANCH="$(git rev-parse --abbrev-ref HEAD)"

echo "▸ Pushing $BRANCH → $REMOTE…"
git push "$REMOTE" "$BRANCH"

echo "▸ Rebuilding on devserver…"
ssh devserver 'cd ~/_Dev/star && git pull && docker compose up -d --build'

echo "✓ Deployed. Live at https://kampoc.gsq.internal:3050"
