#!/usr/bin/env bash
# Star — the one-button data pipeline. Ship your local session updates end to end:
#
#   1 ingest          scan new/changed *.md into SQLite            (no LLM needed)
#   2 enrich          LLM pass via LM Studio      — SKIPPED when nothing is pending
#   3 knowledge:sync  load knowledge/**/*.md into the DB
#   4 push:db         rsync the enriched star.db to the devserver + reload
#
# Two entry points, one implementation: `npm run sync` from a terminal, or
# double-click ~/Desktop/Star.command (-> scripts/star-command.sh, which just
# wraps this). The real work (and its gotchas) lives in ingest.ts / enrich.ts /
# knowledge-sync.ts / push-db.sh; this only orchestrates and guards.
#
# LM Studio is treated as an expensive resource, because it is: the model is
# ~26B and sits in RAM until something evicts it. So we (a) only touch it when
# ingest actually produced work to enrich, and (b) offer to unload it after.
#
# Usage: npm run sync           (or: bash scripts/sync-data.sh)
#   STAR_UNLOAD=1   always unload afterwards, no prompt  (for cron/CI)
#   STAR_UNLOAD=0   never unload, no prompt
#
# NB: braces + ASCII markers are deliberate — macOS bash 3.2 under `set -u`
# merges a following multibyte char into ${VAR} and dies. See scripts/deploy.sh.
set -euo pipefail

cd "$(dirname "$0")/.."

LOCAL_DB="data/star.db"
CONFIG="config/portfolio.json"

# Single source of truth for both is config/portfolio.json — don't hardcode either
# here, or they drift the day a root moves or LM Studio changes port.
SCAN_ROOTS="$(node -p "require('./${CONFIG}').roots.map(r=>r.path).join(' ')")"
LMS_BASE="$(node -p "require('./${CONFIG}').lmstudio.baseUrl")"   # .../v1
LMS_ORIGIN="${LMS_BASE%/v1}"
MODEL="$(node -p "require('./${CONFIG}').lmstudio.model || ''")"

# Did WE cause LM Studio's RAM use? Drives the default of the teardown prompt.
SERVER_STARTED_BY_US=0
MODEL_LOADED_BY_US=0
ENRICH_RAN=0

# Count on-disk session files (canonical location: each project's
# .planning/sessions/). *.local.md are credentials and never ingested.
# NB: this is a "did my new files get picked up?" delta signal, not a 1:1 check —
# the DB row count is normally HIGHER because git-derived sessions have no .md.
# Watch the disk count change across ingest, not disk-vs-DB parity.
disk_count() {
  # shellcheck disable=SC2086  # SCAN_ROOTS is a deliberate word-split list of paths
  find ${SCAN_ROOTS} \
    -type f -path '*/.planning/sessions/*.md' ! -name '*.local.md' 2>/dev/null | wc -l | tr -d ' '
}
db_count() {
  [ -f "${LOCAL_DB}" ] && sqlite3 "${LOCAL_DB}" "SELECT COUNT(*) FROM sessions;" 2>/dev/null || echo 0
}
# enrich only touches rows with enriched_at IS NULL, for sessions AND projects.
# Zero here means enrich would be a no-op, so LM Studio is pure cost.
pending_count() {
  [ -f "${LOCAL_DB}" ] || { echo 0; return; }
  sqlite3 "${LOCAL_DB}" \
    "SELECT (SELECT COUNT(*) FROM sessions WHERE enriched_at IS NULL)
          + (SELECT COUNT(*) FROM projects WHERE enriched_at IS NULL);" 2>/dev/null || echo 0
}
lms_up() { curl -sf --max-time 3 "${LMS_ORIGIN}/v1/models" >/dev/null 2>&1; }

# --- 1. Ingest ------------------------------------------------------------------
echo "> Sessions before ingest:  $(disk_count) *.md on disk | $(db_count) rows in DB (DB >= disk: git-derived have no file)"
echo "> [1/4] Ingesting session files ..."
npm run --silent ingest
echo "> Sessions after ingest:   $(disk_count) *.md on disk | $(db_count) rows in DB"
echo

# --- 2. Enrich (only if ingest left something to enrich) ------------------------
PENDING="$(pending_count)"
if [ "${PENDING}" -eq 0 ]; then
  echo "> [2/4] Nothing to enrich - skipping LM Studio entirely."
  # `lms ps` prints "No models are currently loaded." when empty — on STDERR, and
  # containing the word "loaded" — so merge the streams and match the negative.
  if command -v lms >/dev/null 2>&1 && ! lms ps 2>&1 | grep -qi 'no models'; then
    echo "        (a model is still resident from an earlier run - 'lms unload -a' frees the RAM)"
  fi
else
  echo "> [2/4] ${PENDING} row(s) need enriching - bringing LM Studio up ..."

  # Must be :1235 — OrbStack owns :1234 and answers with 404s that look like a
  # broken LM Studio.
  if ! lms_up; then
    echo "> LM Studio not answering at ${LMS_ORIGIN} - starting it ..."
    command -v lms >/dev/null 2>&1 \
      || { echo "X 'lms' CLI not on PATH. Start it by hand: lms server start --port 1235" >&2; exit 1; }
    lms server start --port "${LMS_ORIGIN##*:}" \
      || { echo "X could not start LM Studio (try: lms server start --port 1235)" >&2; exit 1; }
    SERVER_STARTED_BY_US=1
    for _ in $(seq 1 20); do lms_up && break; sleep 1; done
    lms_up || { echo "X LM Studio still not answering at ${LMS_ORIGIN}" >&2; exit 1; }
  fi
  echo "  OK - LM Studio up at ${LMS_ORIGIN}"

  # /v1/models lists *downloaded* models, so it says nothing about what is resident.
  # Ask /api/v0/models for the load state: firing enrich at a cold model makes every
  # in-flight request come back as a 500 HTML error page while it JIT-loads.
  if [ -n "${MODEL}" ]; then
    STATE="$(curl -sf --max-time 5 "${LMS_ORIGIN}/api/v0/models" \
      | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const m=JSON.parse(s).data.find(m=>m.id===process.argv[1]);console.log(m?m.state:'')}catch{console.log('')}})" \
        "${MODEL}" 2>/dev/null)"
    if [ "${STATE}" = "loaded" ]; then
      echo "  OK - ${MODEL} already loaded"
    else
      echo "> Loading ${MODEL} (first run of the day takes a minute) ..."
      if lms load "${MODEL}" -y; then
        MODEL_LOADED_BY_US=1
      else
        # Not fatal: enrich.ts warms the model up serially before its worker pool.
        echo "  WARN lms load failed - enrich will warm it up itself." >&2
        MODEL_LOADED_BY_US=1
      fi
    fi
  fi

  echo "> Enriching (LLM pass) ..."
  npm run --silent enrich
  ENRICH_RAN=1
fi
echo

# --- 3. Knowledge base ----------------------------------------------------------
# Cheap and idempotent; without it an edited knowledge/**/*.md never reaches the
# shipped DB. The docs themselves are written by Claude via /build-knowledge.
echo "> [3/4] Syncing knowledge docs ..."
npm run --silent knowledge:sync
echo

# --- 4. Push to devserver -------------------------------------------------------
echo "> [4/4] Pushing DB to devserver ..."
npm run --silent push:db
echo
echo "OK Sync complete. Live at https://kampoc.gsq.internal:3050"

# --- Nudge: are the briefs behind the data? -------------------------------------
# Advisory only — regenerating them is a Claude job, not a scriptable one.
STALE="$(npm run --silent knowledge:stale 2>/dev/null || true)"
case "${STALE}" in
  *"need rebuilding"*) echo; echo "!  ${STALE}"; echo "   Run /build-knowledge in Claude, then: npm run knowledge:push" ;;
esac

# --- LM Studio teardown ---------------------------------------------------------
# Whose RAM is it? Unprompted, this is only our business when THIS run put the
# model there. An explicit STAR_UNLOAD always applies, though — someone who set
# it means it regardless of who loaded what.
WE_TOUCHED_LMS=0
if [ "${ENRICH_RAN}" -eq 1 ] && { [ "${MODEL_LOADED_BY_US}" -eq 1 ] || [ "${SERVER_STARTED_BY_US}" -eq 1 ]; }; then
  WE_TOUCHED_LMS=1
fi
if [ "${WE_TOUCHED_LMS}" -eq 1 ] || [ -n "${STAR_UNLOAD:-}" ]; then
  # Leave the machine as we found it: unload what THIS run put in RAM, keep what
  # was already resident (something else is presumably using it). Same rule
  # whether we get to ask or not — a 15GB model left idle by an unattended run is
  # exactly the problem this exists to avoid.
  if [ "${MODEL_LOADED_BY_US}" -eq 1 ]; then PROMPT="[Y/n]"; DEFAULT="y"; else PROMPT="[y/N]"; DEFAULT="n"; fi

  if [ "${STAR_UNLOAD:-}" = "1" ]; then ANSWER="y"
  elif [ "${STAR_UNLOAD:-}" = "0" ]; then ANSWER="n"
  elif [ -t 0 ]; then
    echo
    # -t so a double-clicked window never blocks forever waiting on a human.
    read -r -t 20 -p "Unload ${MODEL:-the model} and free the RAM? ${PROMPT} (20s -> ${DEFAULT}) " ANSWER || true
    echo
    ANSWER="${ANSWER:-${DEFAULT}}"
  else
    ANSWER="${DEFAULT}"   # non-interactive: take the default silently
  fi

  case "${ANSWER}" in
    [Yy]*)
      echo "> Unloading models ..."
      lms unload -a || echo "  WARN lms unload failed - free it by hand with 'lms unload -a'." >&2
      if [ "${SERVER_STARTED_BY_US}" -eq 1 ]; then
        lms server stop >/dev/null 2>&1 && echo "> LM Studio server stopped (we started it)." || true
      fi
      echo "OK LM Studio RAM released."
      ;;
    *) [ "${WE_TOUCHED_LMS}" -eq 1 ] && echo "> Leaving ${MODEL:-the model} loaded. Free it later with: lms unload -a" ;;
  esac
fi
