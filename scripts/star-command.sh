#!/bin/bash
# Star dashboard — the double-click button. Wraps `npm run sync` (the whole
# pipeline lives in scripts/sync-data.sh) with the bits Finder needs:
# a login-ish PATH, a window title, and a hold at the end so the Terminal
# window doesn't vanish before you've read it.
#
# ~/Desktop/Star.command is a symlink to this file, so fixes are tracked in git
# alongside the code they depend on.
#
# NB: REPO is hardcoded, not derived from "$0" — $0 is the Desktop *symlink*
# path, so "$(dirname "$0")/.." would resolve to $HOME.
# NB: no `set -e` — a failing pipeline must still reach the "press any key"
# hold, or the window closes on the error you needed to read.
set -uo pipefail

REPO="$HOME/_PRJ/star"
# Finder-launched shells don't inherit the login PATH: node/npm (homebrew) and
# the `lms` CLI both have to be spelled out.
export PATH="/opt/homebrew/bin:$HOME/.lmstudio/bin:/usr/local/bin:$PATH"

printf '\033]0;Star — Sync\007'

cd "$REPO" || {
  echo "✗ $REPO not found"
  read -r -n1 -p "Press any key to close…"
  exit 1
}

echo "▶ Star — Sync   ($(date '+%a %d %b %H:%M'))"
echo "  repo: $REPO"
echo

npm run --silent sync
STATUS=$?

echo
if [ "$STATUS" -eq 0 ]; then
  echo "✅ Done — https://kampoc.gsq.internal:3050"
else
  echo "✗ Failed (exit $STATUS) — see the output above."
fi
echo
read -r -n1 -p "Press any key to close…"
exit "$STATUS"
