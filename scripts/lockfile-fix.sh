#!/usr/bin/env bash
# Star — make package-lock.json linux-complete again, on demand.
#
# Why this exists: npm omits lockfile entries for optional deps it didn't select on the
# resolving platform, so any `npm i` on the Mac can silently drop the linux-only entries
# (`@emnapi/*` under the wasm32-wasi variants). Both `npm install` and `npm ci --dry-run`
# still pass on macOS, so the breakage only ever surfaces as `npm ci` failing inside the
# image build on the box. It has bitten this repo three times: sqlite-vec (S1), umap-js
# (S6) and d3-force (S11).
#
# `npm run deploy` already self-heals this in its preflight — but it does so at deploy
# time and commits the fix on its own. Run this right after any `npm i` instead, so the
# regenerated lockfile lands in the same commit as the dependency that changed.
#
#   npm run lockfile:fix
#
# Validation and regeneration both happen in the same image the Dockerfile builds from,
# with the same npm 11 upgrade (npm 10 in node:22-slim mishandles bundled optional deps).
set -euo pipefail

cd "$(dirname "$0")/.."

IMAGE="node:22-slim"   # keep in sync with the Dockerfile base and scripts/deploy.sh

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "Docker isn't running, and the whole point is to resolve on linux." >&2
  echo "Start Docker (OrbStack) and re-run: npm run lockfile:fix" >&2
  exit 1
fi

TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT
cp package.json package-lock.json "${TMP}/"

echo "> Validating package-lock.json in ${IMAGE}..."
if docker run --rm -v "${TMP}:/app" -w /app "${IMAGE}" \
    sh -c 'npm install -g npm@11 >/dev/null 2>&1 && npm ci --dry-run --no-audit --no-fund' \
    >/dev/null 2>&1; then
  echo "OK Lockfile is linux-complete - nothing to do."
  exit 0
fi

echo "> Not linux-complete; regenerating in ${IMAGE}..."
docker run --rm -v "${TMP}:/app" -w /app "${IMAGE}" \
  sh -c 'npm install -g npm@11 >/dev/null 2>&1 && npm install --package-lock-only --no-audit --no-fund'
cp "${TMP}/package-lock.json" package-lock.json

BEFORE="$(git show HEAD:package-lock.json 2>/dev/null | grep -c '@emnapi/' || true)"
AFTER="$(grep -c '@emnapi/' package-lock.json || true)"
echo
echo "OK Regenerated package-lock.json (@emnapi entries: ${BEFORE} -> ${AFTER})."
echo "   It is left UNSTAGED on purpose: commit it together with the dependency change"
echo "   that caused it, so the two never travel apart."
echo "     git add package-lock.json"
