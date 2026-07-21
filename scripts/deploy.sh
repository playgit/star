#!/usr/bin/env bash
# Deploy CODE changes to the devserver: preflight the lockfile against the
# linux build image, push to the internal git remote the box pulls from, then
# rebuild the container there. (For DATA/enrichment updates use
# scripts/push-db.sh — the DB is not in git.)
#
# One-time laptop setup:
#   git remote add devserver git@git.internal.ru.com:kstar/star.git
#
# Usage: npm run deploy         (or: bash scripts/deploy.sh [git-remote])
set -euo pipefail

REMOTE="${1:-devserver}"
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
# Keep in sync with the base image in Dockerfile.
IMAGE="node:22-slim"

# NB: brace expansions + ASCII '...' are deliberate. macOS bash 3.2 under `set -u`
# merges a following multibyte char (e.g. a Unicode ellipsis) into the variable
# name and dies with "unbound variable"; ${VAR} terminates the name cleanly.

# --- Preflight 0: everything you meant to ship must be committed -----------
if [ -n "$(git status --porcelain)" ]; then
  echo "ERR Working tree is dirty - commit (or stash) first; deploy ships HEAD only." >&2
  git status --short >&2
  exit 1
fi

# --- Preflight 1: lockfile must be valid ON LINUX ---------------------------
# A package-lock.json updated on macOS can omit entries for linux-selected
# optional deps (e.g. @emnapi/* under the wasm32-wasi tailwind/sharp variants).
# macOS `npm install` / `npm ci --dry-run` both pass locally, so the breakage
# only surfaces as `npm ci` failing inside the image build on the box
# (2026-07-21). Validate in the same image the Dockerfile uses; self-heal by
# regenerating the lockfile there and committing it.
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  echo "> Preflight: validating package-lock.json in ${IMAGE}..."
  TMPDIR_LOCK="$(mktemp -d)"
  trap 'rm -rf "${TMPDIR_LOCK}"' EXIT
  cp package.json package-lock.json "${TMPDIR_LOCK}/"
  # Same npm as the Dockerfile deps stage (npm 10 in node:22-slim also
  # mishandles bundled optional deps, hence the upgrade there and here).
  if ! docker run --rm -v "${TMPDIR_LOCK}:/app" -w /app "${IMAGE}" \
      sh -c 'npm install -g npm@11 >/dev/null 2>&1 && npm ci --dry-run --no-audit --no-fund' \
      >/dev/null 2>&1; then
    echo "> Lockfile is not linux-complete; regenerating in ${IMAGE}..."
    docker run --rm -v "${TMPDIR_LOCK}:/app" -w /app "${IMAGE}" \
      sh -c 'npm install -g npm@11 >/dev/null 2>&1 && npm install --package-lock-only --no-audit --no-fund'
    cp "${TMPDIR_LOCK}/package-lock.json" package-lock.json
    git add package-lock.json
    git commit -m "chore: regenerate package-lock.json on linux (deploy preflight)"
    echo "> Committed regenerated lockfile."
  fi
else
  echo "WARN docker not running locally - skipping linux lockfile preflight." >&2
  echo "WARN if the remote build fails on 'npm ci ... Missing ... from lock file'," >&2
  echo "WARN start Docker and re-run: it will self-heal the lockfile." >&2
fi

echo "> Pushing ${BRANCH} to ${REMOTE}..."
git push "${REMOTE}" "${BRANCH}"

echo "> Rebuilding on devserver..."
ssh devserver 'cd ~/_Dev/star && git pull && docker compose up -d --build'

echo "> Verifying..."
ssh devserver 'for i in 1 2 3 4 5; do
  code="$(curl -sk -o /dev/null -w "%{http_code}" https://localhost:3050/)"
  [ "$code" = "200" ] && exit 0
  sleep 2
done; exit 1' \
  || { echo "ERR Container rebuilt but gateway did not return HTTP 200 - check: ssh devserver 'docker logs star-web-1 --tail 50'" >&2; exit 1; }

echo "OK Deployed. Live at https://kampoc.gsq.internal:3050"
