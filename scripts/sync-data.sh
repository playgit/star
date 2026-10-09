#!/usr/bin/env bash
# Star — the one-button data pipeline. Ship your local session updates end to end:
#
#   1 ingest          scan new/changed *.md into SQLite            (no LLM needed)
#   2 enrich          LLM pass via LM Studio      — SKIPPED when nothing is pending
#   3 knowledge:sync  load knowledge/**/*.md into the DB
#   4 embed           chunk + embed via Wanda (LM Studio when Wanda is out of reach) — SKIPPED when nothing is pending
#     atlas           re-map the portfolio (UMAP + k-means + labels) — only after a Wanda embed ran
#   5 graph           extract entities + build kg_* tables — SKIPPED when nothing is pending/stale
#   6 redact:check    the privacy guard — a private hostname here STOPS the push
#   7 push:db         rsync the enriched star.db to the devserver + reload — SKIPPED when it is out of reach
#
# Two entry points, one implementation: `npm run sync` from a terminal, or
# double-click ~/Desktop/Star.command (-> scripts/star-command.sh, which just
# wraps this). The real work (and its gotchas) lives in ingest.ts / enrich.ts /
# knowledge-sync.ts / embed.ts / extract-graph.ts / build-graph.ts / push-db.sh;
# this only orchestrates and guards.
#
# LM Studio is treated as an expensive resource, because it is: the model is
# ~26B and sits in RAM until something evicts it. So we (a) only touch it when
# ingest actually produced work to enrich, and (b) offer to unload it after.
#
# Wanda (embeddings, and step 5's graph extraction) is only reachable on the VPN,
# so both steps degrade instead of failing: `embed --plan` (no network) says how
# many chunks are pending, and step 5 counts sessions without a current kg_raw row
# the same way. When Wanda doesn't answer, step 4 embeds the chunks that have no
# vector through LM Studio's copy of the same model (`embeddings.local`, measured
# against Wanda in docs/lab/05) and tags them local:<key>; the next sync that
# reaches Wanda re-embeds exactly those. Step 5 leaves its work pending, and the
# new text is graph-less until the next sync. The devserver sits behind the same
# VPN, so step 7 asks before pushing and, off it, skips the push and says so.
#
# Step 6 is the one gate that is NOT allowed to degrade. Every write path redacts
# (.planning/hostname-redaction PLAN §2), so a leak in the DB means a seam was
# bypassed or the rule met a shape it doesn't know — and the DB is the artifact
# that leaves the laptop. It reports, skips the push, and exits 1.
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

# Single source of truth is config/portfolio.json — don't hardcode it here, or it
# drifts the day LM Studio changes port. (The scan roots are ingest's business alone.)
LMS_BASE="$(node -p "require('./${CONFIG}').lmstudio.baseUrl")"   # .../v1
LMS_ORIGIN="${LMS_BASE%/v1}"
MODEL="$(node -p "require('./${CONFIG}').lmstudio.model || ''")"
# Step 4's stand-in for Wanda: the LM Studio key of the same embedding model (empty = no fallback).
LOCAL_EMBED_MODEL="$(node -p "require('./${CONFIG}').embeddings?.local?.model || ''")"

# Did WE cause LM Studio's RAM use? Drives the default of the teardown prompt.
SERVER_STARTED_BY_US=0
MODEL_LOADED_BY_US=0
ENRICH_RAN=0
# Step 4's outcome: EMBED_RAN=1 once embed.ts has run (later steps that build on
# fresh vectors hang off it); EMBED_BEHIND says why chunks were left without vectors.
EMBED_RAN=0
EMBED_BEHIND=""
# The local fallback: EMBED_LOCAL_RAN=1 once `embed --local` has run; EMBED_LOCAL_NOTE counts the
# chunks whose vectors LM Studio made, for the closing nudge.
EMBED_LOCAL_RAN=0
EMBED_LOCAL_NOTE=0
# Step 5: set when graph:build's embedding-merge count moved, so the closing nudge can say so.
MERGES_CHANGED=""
# Step 6: set when the redaction guard refused the push, so the run still tears LM Studio
# down and then exits non-zero at the very end.
PUSH_BLOCKED=0
# Step 7: SKIPPED = the devserver was out of reach (off the VPN, a normal state: exit 0 with a
# nudge); FAILED = push:db itself failed (exit 1, after the teardown).
PUSH_SKIPPED=0
PUSH_FAILED=0
# Step 1: session rows ingest kept although their file is gone (its hold-all guard); 0 = none.
PRUNE_HELD=0

# The DB's session rows. What ingest read from disk (live logs + the ones /archive-roadmap
# retired, *.local.md never) is its own summary line: it walks the disk, so it is exact,
# where a `find` here could never mirror its rules (symlinked projects, aliases, skipEntries).
# DB rows = those logs + git-derived rows (no file) + any rows held below.
db_count() {
  [ -f "${LOCAL_DB}" ] && sqlite3 "${LOCAL_DB}" "SELECT COUNT(*) FROM sessions;" 2>/dev/null || echo 0
}
# Rows ingest kept although their file is gone. It deletes one only with --prune, so a vanished
# log is a decision, never a silent loss (the old prune turned every archived roadmap into one).
# A plain SELECT: meta_value would push the count through datetime().
prune_held() {
  [ -f "${LOCAL_DB}" ] || { echo 0; return; }
  sqlite3 "${LOCAL_DB}" "SELECT value FROM meta WHERE key = 'prune_held';" 2>/dev/null || echo 0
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
# Bring LM Studio's server up if it isn't answering. Returns 1 (reason on stderr) rather than
# exiting: step 2 can't go on without it, but step 4's fallback can.
# Must be :1235 — OrbStack owns :1234 and answers with 404s that look like a broken LM Studio.
ensure_lms_server() {
  if lms_up; then return 0; fi
  echo "> LM Studio not answering at ${LMS_ORIGIN} - starting it ..."
  command -v lms >/dev/null 2>&1 \
    || { echo "X 'lms' CLI not on PATH. Start it by hand: lms server start --port 1235" >&2; return 1; }
  lms server start --port "${LMS_ORIGIN##*:}" \
    || { echo "X could not start LM Studio (try: lms server start --port 1235)" >&2; return 1; }
  SERVER_STARTED_BY_US=1
  for _ in $(seq 1 20); do lms_up && break; sleep 1; done
  lms_up || { echo "X LM Studio still not answering at ${LMS_ORIGIN}" >&2; return 1; }
}
# "<state> <type>" of one model, e.g. "loaded embeddings" or "not-loaded llm"; empty when LM Studio
# doesn't list it. /v1/models lists *downloaded* models, so only /api/v0/models knows what is
# resident (and whether a model is a chat or an embedding model).
lms_model() {
  curl -sf --max-time 5 "${LMS_ORIGIN}/api/v0/models" \
    | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const m=JSON.parse(s).data.find(m=>m.id===process.argv[1]);console.log(m?m.state+' '+m.type:'')}catch{console.log('')}})" \
      "$1" 2>/dev/null || true
}
# The embeddings key, resolved the way embed.ts resolves it: real env first, then
# .env.local (util.parseEnv is the parser process.loadEnvFile uses), EMBED_API_KEY
# before COPILOT_API_KEY. It only ever lands in a variable, never on screen.
embed_key() {
  node -e '
    const fs = require("fs"), util = require("util");
    let file = {};
    try { file = util.parseEnv(fs.readFileSync(".env.local", "utf8")); } catch {}
    const pick = (k) => process.env[k] ?? file[k];
    let cfg; try { cfg = require("./config/portfolio.json").embeddings?.apiKey; } catch {}
    process.stdout.write(pick("EMBED_API_KEY") ?? pick("COPILOT_API_KEY") ?? cfg ?? "");
  '
}
# One machine line of embed.ts --plan, e.g. `plan_line "$OUT" unembedded` (empty if absent).
plan_line() { printf '%s\n' "$1" | sed -n "s/^$2=//p" | tail -1; }
# Pending chunks, from embed.ts --plan's last `pending=<n>` line (empty if absent).
plan_pending() { plan_line "$1" pending; }

# --- 1. Ingest ------------------------------------------------------------------
echo "> Sessions before ingest: $(db_count) rows in DB"
echo "> [1/7] Ingesting session files ..."
npm run --silent ingest
echo "> Sessions after ingest:  $(db_count) rows in DB (the logs ingest read are on its summary line)"
PRUNE_HELD="$(prune_held)"
PRUNE_HELD="${PRUNE_HELD:-0}"
if [ "${PRUNE_HELD}" != "0" ]; then
  echo "> WARN ${PRUNE_HELD} session row(s) kept although their file is gone - listed above. They still count." >&2
  echo "       Moved where ingest doesn't read? Put it back. Deleted on purpose? npm run ingest -- --prune" >&2
fi

# Advisory only — the hard gate is step 6. This is the early warning, so a new client
# domain surfaces next to the ingest that introduced it rather than 20 minutes later.
# --report ends with machine lines `leaks=<n>` / `unclassified=<n>` (hostnames) then
# `people_leaks=<n>` / `people_unclassified=<n>` (DB only); keep them in step. A listed name
# blocks at step 6; an unclassified candidate only warns here (.planning/name-redaction PLAN §3).
if REDACT_OUT="$(npm run --silent redact -- --report --no-files --samples 0 2>&1)"; then
  REDACT_LEAKS="$(printf '%s\n' "${REDACT_OUT}" | sed -n 's/^leaks=//p' | tail -1)"
  REDACT_UNKNOWN="$(printf '%s\n' "${REDACT_OUT}" | sed -n 's/^unclassified=//p' | tail -1)"
  PEOPLE_LEAKS="$(printf '%s\n' "${REDACT_OUT}" | sed -n 's/^people_leaks=//p' | tail -1)"
  PEOPLE_UNKNOWN="$(printf '%s\n' "${REDACT_OUT}" | sed -n 's/^people_unclassified=//p' | tail -1)"
  REDACT_LEAKS="${REDACT_LEAKS:-0}"
  REDACT_UNKNOWN="${REDACT_UNKNOWN:-0}"
  PEOPLE_LEAKS="${PEOPLE_LEAKS:-0}"
  PEOPLE_UNKNOWN="${PEOPLE_UNKNOWN:-0}"
  if [ "${REDACT_LEAKS}" -ne 0 ]; then
    echo "> WARN redaction: ${REDACT_LEAKS} private hostname(s)/email(s)/IP(s) in the DB - step 6 will refuse the push." >&2
    echo "       Read them with: npm run redact:report" >&2
  fi
  if [ "${REDACT_UNKNOWN}" -ne 0 ]; then
    echo "> ${REDACT_UNKNOWN} unclassified domain(s) - untouched, but worth a look: npm run redact:report" >&2
  fi
  if [ "${PEOPLE_LEAKS}" -ne 0 ]; then
    echo "> WARN redaction: ${PEOPLE_LEAKS} listed name(s) in the DB - step 6 will refuse the push." >&2
    echo "       Every seam redacts, so a seam was bypassed. See: npm run redact:report" >&2
  fi
  if [ "${PEOPLE_UNKNOWN}" -ne 0 ]; then
    echo "> WARN ${PEOPLE_UNKNOWN} unclassified name-shaped candidate(s) - NOT redacted, and this sync still pushes." >&2
    echo "       A new person's name is unclassified until it is in config/redact-people.local.json." >&2
    echo "       Triage them (ids and counts on stdout, the words in the file):" >&2
    echo "         npm run redact -- --report --no-files --wording data/people-survey/wording-report.md" >&2
    echo "       then list a real person (role + slug), or add the word to notPerson." >&2
  fi
else
  echo "> WARN redact --report failed - the step 6 guard still runs:" >&2
  printf '%s\n' "${REDACT_OUT}" | tail -3 >&2
fi
echo

# --- 2. Enrich (only if ingest left something to enrich) ------------------------
PENDING="$(pending_count)"
if [ "${PENDING}" -eq 0 ]; then
  echo "> [2/7] Nothing to enrich - skipping LM Studio entirely."
  # `lms ps` prints "No models are currently loaded." when empty — on STDERR, and
  # containing the word "loaded" — so merge the streams and match the negative.
  if command -v lms >/dev/null 2>&1 && ! lms ps 2>&1 | grep -qi 'no models'; then
    echo "        (a model is still resident from an earlier run - 'lms unload -a' frees the RAM)"
  fi
else
  echo "> [2/7] ${PENDING} row(s) need enriching - bringing LM Studio up ..."
  ensure_lms_server || exit 1
  echo "  OK - LM Studio up at ${LMS_ORIGIN}"

  # Ask for the load state first: firing enrich at a cold model makes every in-flight
  # request come back as a 500 HTML error page while it JIT-loads.
  if [ -n "${MODEL}" ]; then
    STATE="$(lms_model "${MODEL}")"
    if [ "${STATE%% *}" = "loaded" ]; then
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
echo "> [3/7] Syncing knowledge docs ..."
npm run --silent knowledge:sync
echo

# --- 4. Embed (only if chunks are pending; Wanda, or LM Studio when Wanda is out of reach)
# `embed --plan` reconciles the chunks table against sessions/projects/knowledge
# (bookkeeping, no network) and ends with machine lines: `unembedded=<n>` (no vector at
# all), `local=<n>` (a vector LM Studio made, waiting for Wanda) and, last, `pending=<n>`:
# what a Wanda run takes, both kinds. Zero means every chunk already has its Wanda
# vector, so Wanda is never contacted. It runs after enrich and knowledge:sync on
# purpose: their rewrites change chunk text, and one reconcile then covers them all.

# The fallback when Wanda is out of reach: the same model through LM Studio. It only fills
# chunks with no vector, each tagged local:<key>, and nothing in it is fatal: any failure
# leaves them pending, as they were before the fallback existed. It leaves LM Studio as it
# found it - the model unloaded, and the server stopped, if this step brought them up.
embed_locally() {
  if [ "${UNEMBEDDED}" -eq 0 ]; then
    echo "  ${LOCAL_VECS} chunk(s) keep their LM Studio vectors until Wanda answers."
    EMBED_LOCAL_NOTE="${LOCAL_VECS}"
    return 0
  fi
  if [ -z "${LOCAL_EMBED_MODEL}" ]; then
    echo "  No embeddings.local in ${CONFIG} to fall back on - ${UNEMBEDDED} chunk(s) left unembedded; pushing anyway." >&2
    EMBED_BEHIND="${UNEMBEDDED} chunk(s) left unembedded (Wanda unreachable)"
    return 0
  fi
  echo "> Embedding the ${UNEMBEDDED} chunk(s) that have no vector with LM Studio instead (${LOCAL_EMBED_MODEL}) ..."
  local server_before="${SERVER_STARTED_BY_US}" state="" loaded_here=0 after=""
  if ! ensure_lms_server; then
    EMBED_BEHIND="${UNEMBEDDED} chunk(s) left unembedded (Wanda unreachable, LM Studio not up)"
    return 0
  fi
  state="$(lms_model "${LOCAL_EMBED_MODEL}")"
  if [ -z "${state}" ]; then
    echo "  WARN LM Studio has no ${LOCAL_EMBED_MODEL} (lms ls lists the keys)." >&2
  elif [ "${state#* }" != "embeddings" ]; then
    echo "  WARN LM Studio lists ${LOCAL_EMBED_MODEL} as '${state#* }', not as an embedding model. For a GGUF:" >&2
    echo "       My Models -> gear -> Domain Type -> Text Embedding (an MLX build can't be switched)." >&2
  else
    if [ "${state%% *}" != "loaded" ]; then
      # Load it here, never through the first request (the pool must not be what triggers a
      # load). --ttl frees it even if this run dies before the unload below.
      echo "> Loading ${LOCAL_EMBED_MODEL} ..."
      if lms load "${LOCAL_EMBED_MODEL}" -c 8192 --ttl 900 -y; then loaded_here=1; fi
    fi
    if npm run --silent embed -- --local; then
      EMBED_LOCAL_RAN=1
    else
      echo "  WARN embed --local failed (above)." >&2
    fi
    if [ "${loaded_here}" -eq 1 ] && [ "${STAR_UNLOAD:-}" != "0" ]; then
      lms unload "${LOCAL_EMBED_MODEL}" >/dev/null 2>&1 || echo "  WARN lms unload ${LOCAL_EMBED_MODEL} failed." >&2
    fi
  fi
  if [ "${server_before}" -eq 0 ] && [ "${SERVER_STARTED_BY_US}" -eq 1 ] && [ "${STAR_UNLOAD:-}" != "0" ]; then
    lms server stop >/dev/null 2>&1 || true
    SERVER_STARTED_BY_US=0
    echo "> LM Studio server stopped (this step started it)."
  fi
  # Failed batches, or a model that was never there, leave chunks without a vector.
  after="$(npm run --silent embed -- --plan 2>/dev/null || true)"
  UNEMBEDDED="$(plan_line "${after}" unembedded)"
  UNEMBEDDED="${UNEMBEDDED:-0}"
  EMBED_LOCAL_NOTE="$(plan_line "${after}" local)"
  EMBED_LOCAL_NOTE="${EMBED_LOCAL_NOTE:-0}"
  if [ "${UNEMBEDDED}" -ne 0 ]; then
    EMBED_BEHIND="${UNEMBEDDED} chunk(s) left unembedded (Wanda unreachable, and the LM Studio fallback didn't cover them)"
  fi
  return 0
}

PENDING_EMBED=0
UNEMBEDDED=0
LOCAL_VECS=0
if PLAN_OUT="$(npm run --silent embed -- --plan 2>&1)"; then
  PENDING_EMBED="$(plan_pending "${PLAN_OUT}")"
  PENDING_EMBED="${PENDING_EMBED:-0}"
  UNEMBEDDED="$(plan_line "${PLAN_OUT}" unembedded)"
  UNEMBEDDED="${UNEMBEDDED:-0}"
  LOCAL_VECS="$(plan_line "${PLAN_OUT}" local)"
  LOCAL_VECS="${LOCAL_VECS:-0}"
  EMBED_BASE="$(plan_line "${PLAN_OUT}" endpoint)"
  if [ "${PENDING_EMBED}" -eq 0 ]; then
    echo "> [4/7] Nothing to embed - skipping Wanda."
  else
    HEALING=""
    if [ "${LOCAL_VECS}" -ne 0 ]; then HEALING=" (${LOCAL_VECS} of them LM Studio vectors, back to Wanda)"; fi
    echo "> [4/7] ${PENDING_EMBED} chunk(s) need embedding${HEALING} - checking Wanda ..."
    EMBED_KEY="$(embed_key)"
    if [ -z "${EMBED_KEY}" ]; then
      echo "X No key for the embeddings endpoint: set COPILOT_API_KEY (or EMBED_API_KEY) in .env.local." >&2
      exit 1
    fi
    # The header goes in on stdin (-H @-) so the key never shows up in `ps`.
    HTTP_CODE="$(printf 'Authorization: Bearer %s\n' "${EMBED_KEY}" \
      | curl -s -o /dev/null -w '%{http_code}' --max-time 8 -H @- "${EMBED_BASE}/models" || true)"
    if [ "${HTTP_CODE}" = "200" ]; then
      echo "  OK - Wanda answering at ${EMBED_BASE}"
      if npm run --silent embed; then
        EMBED_RAN=1
      else
        echo "  WARN embed failed (above) - pushing what is indexed so far." >&2
      fi
      # Batches that failed stay pending; count what is left for the closing nudge.
      PENDING_EMBED="$(plan_pending "$(npm run --silent embed -- --plan 2>/dev/null || true)")"
      PENDING_EMBED="${PENDING_EMBED:-0}"
      [ "${PENDING_EMBED}" -eq 0 ] || EMBED_BEHIND="${PENDING_EMBED} chunk(s) still pending after the run"
    elif [ "${HTTP_CODE}" = "000" ]; then
      echo "  WARN Wanda not reachable at ${EMBED_BASE} (VPN?)." >&2
      embed_locally
    else
      echo "  WARN Wanda answered HTTP ${HTTP_CODE} at ${EMBED_BASE}/models (bad key?) - ${PENDING_EMBED} chunk(s) left unembedded; pushing anyway." >&2
      EMBED_BEHIND="${PENDING_EMBED} chunk(s) left unembedded (Wanda answered HTTP ${HTTP_CODE})"
    fi
  fi
else
  # A refusal (model/dims mismatch, sqlite-vec missing) must not block the push:
  # the vectors already in the DB are untouched and still match each other.
  echo "> [4/7] WARN embed --plan failed - skipping embeddings; pushing anyway:" >&2
  printf '%s\n' "${PLAN_OUT}" | sed 's/^/        /' >&2
  EMBED_BEHIND="embed --plan failed (see the warning above)"
fi

# --- 4b. Atlas (only when fresh Wanda vectors landed, or there is no map yet) ----
# The map is rebuilt from the card vectors (a few seconds, seeded). Unchanged
# vectors would give the same map, so it waits for step 4 to embed something. It
# asks the copilot's chat endpoint (Wanda, which embed just reached) to name the
# clusters that changed; unchanged ones keep their names. A failure only warns:
# the previous map ships. A local embed doesn't count: with Wanda out of reach every
# changed cluster would get a stand-in name, and the heal run re-maps anyway.
ATLAS_POINTS="$(sqlite3 "${LOCAL_DB}" "SELECT COUNT(*) FROM atlas_points;" 2>/dev/null || echo 0)"
if [ "${EMBED_RAN}" -eq 1 ] || [ "${ATLAS_POINTS:-0}" -eq 0 ]; then
  echo "> [4/7] Re-mapping the atlas ..."
  if ! npm run --silent atlas; then
    echo "  WARN atlas failed (above) - pushing the previous map." >&2
  fi
elif [ "${EMBED_LOCAL_RAN}" -eq 1 ]; then
  echo "> [4/7] Atlas left as it is: Wanda names its clusters. The sync that re-embeds the local chunks re-maps it."
fi
echo

# --- 5. Graph (extract when pending AND Wanda answers; build when stale) --------
# pending = sessions without a kg_raw row for extract-graph.ts's current PROMPT_VERSION. That
# constant lives only in the script (bumping it re-extracts everything), so it is read out of the
# source with the same node -e idiom embed_key() uses, rather than kept a second time here.
KG_PROMPT_VERSION="$(node -e "
  const fs = require('fs');
  const m = fs.readFileSync('scripts/extract-graph.ts', 'utf8').match(/const PROMPT_VERSION = \"([^\"]+)\"/);
  process.stdout.write(m ? m[1] : '');
")"
KG_URL="${KG_LLM_URL:-https://wanda-gpu-2.lat.internal.ru.com/v1}"
graph_pending() {
  [ -f "${LOCAL_DB}" ] || { echo 0; return; }
  sqlite3 "${LOCAL_DB}" \
    "SELECT COUNT(*) FROM sessions s WHERE NOT EXISTS
       (SELECT 1 FROM kg_raw r WHERE r.session_id = s.id AND r.prompt_version = '${KG_PROMPT_VERSION}');" 2>/dev/null || echo 0
}
meta_value() {
  # datetime(value) normalizes build-graph.ts's ISO-with-T/Z timestamps and ingest.ts/
  # knowledge-sync.ts's SQLite datetime('now') ones (space separator, no ms) to the same
  # "YYYY-MM-DD HH:MM:SS" shape — plain string comparison below would otherwise treat every
  # same-day space-separated stamp as "earlier" than a T-separated one, because ' ' < 'T'.
  [ -f "${LOCAL_DB}" ] || { echo ""; return; }
  sqlite3 "${LOCAL_DB}" "SELECT datetime(value) FROM meta WHERE key = '$1';" 2>/dev/null || echo ""
}
# How many aliases joined their node by embedding similarity. There is no merge count in meta, so
# this is the stable stand-in build-graph.ts itself uses; it is the one resolution step no rule
# decides, so a change in it is the signal to go and read the merges.
embed_merges() {
  [ -f "${LOCAL_DB}" ] || { echo ""; return; }
  sqlite3 "${LOCAL_DB}" "SELECT COUNT(*) FROM kg_aliases WHERE how LIKE 'embed:%';" 2>/dev/null || echo ""
}

# extract-graph.ts's key: COPILOT_API_KEY only (no EMBED_API_KEY fallback), real env before
# .env.local — same resolution embed_key() uses, minus the embeddings-only alias.
kg_key() {
  node -e '
    const fs = require("fs"), util = require("util");
    let file = {};
    try { file = util.parseEnv(fs.readFileSync(".env.local", "utf8")); } catch {}
    process.stdout.write(process.env.COPILOT_API_KEY ?? file.COPILOT_API_KEY ?? "");
  '
}

GRAPH_PENDING="$(graph_pending)"
KG_BUILT_AT="$(meta_value kg_built_at)"
LAST_INGEST="$(meta_value last_ingest)"
LAST_KNOWLEDGE_SYNC="$(meta_value last_knowledge_sync)"
# Stale before extraction even runs: sessions ingested, or knowledge synced, since the last build
# (or there has never been one). Extraction below can also make it stale, by adding kg_raw rows.
GRAPH_STALE=0
if [ -z "${KG_BUILT_AT}" ]; then GRAPH_STALE=1
elif [ -n "${LAST_INGEST}" ] && [ "${KG_BUILT_AT}" \< "${LAST_INGEST}" ]; then GRAPH_STALE=1
elif [ -n "${LAST_KNOWLEDGE_SYNC}" ] && [ "${KG_BUILT_AT}" \< "${LAST_KNOWLEDGE_SYNC}" ]; then GRAPH_STALE=1
fi

WANDA_UP=0
if [ "${GRAPH_PENDING}" -gt 0 ] || [ "${GRAPH_STALE}" -eq 1 ]; then
  KG_KEY="$(kg_key)"
  if [ -n "${KG_KEY}" ]; then
    HTTP_CODE="$(printf 'Authorization: Bearer %s\n' "${KG_KEY}" \
      | curl -s -o /dev/null -w '%{http_code}' --max-time 8 -H @- "${KG_URL}/models" || true)"
    if [ "${HTTP_CODE}" = "200" ]; then WANDA_UP=1; fi
  fi
fi

EXTRACT_RAN=0
if [ "${GRAPH_PENDING}" -eq 0 ]; then
  echo "> [5/7] Nothing to extract - skipping graph extraction."
elif [ "${WANDA_UP}" -eq 1 ]; then
  echo "> [5/7] ${GRAPH_PENDING} session(s) need extracting - running graph:extract ..."
  if npm run --silent graph:extract; then
    EXTRACT_RAN=1
  else
    echo "  WARN graph:extract failed (above) - kg_raw stays as it was." >&2
  fi
else
  echo "  WARN Wanda unreachable - graph extraction skipped (${GRAPH_PENDING} session(s) pending)." >&2
fi

if [ "${GRAPH_STALE}" -eq 1 ] || [ "${EXTRACT_RAN}" -eq 1 ]; then
  echo "> Building the graph ..."
  MERGES_BEFORE="$(embed_merges)"
  if [ "${WANDA_UP}" -eq 1 ]; then
    if ! npm run --silent graph:build; then
      echo "  WARN graph:build failed (above) - the previous graph ships." >&2
    fi
  else
    echo "  WARN embedding endpoint unreachable - building without embedding merges (--no-embed-merge)." >&2
    if ! npm run --silent graph:build -- --no-embed-merge; then
      echo "  WARN graph:build failed (above) - the previous graph ships." >&2
    fi
  fi
  MERGES_AFTER="$(embed_merges)"
  if [ -n "${MERGES_BEFORE}" ] && [ -n "${MERGES_AFTER}" ] && [ "${MERGES_BEFORE}" != "${MERGES_AFTER}" ]; then
    MERGES_CHANGED="${MERGES_BEFORE} -> ${MERGES_AFTER}"
  fi
else
  echo "> Graph is up to date - skipping graph:build."
fi
echo

# --- 6. The redaction guard ------------------------------------------------------
# The last place a private hostname can be stopped: after this the DB is on the box.
# Unlike steps 4 and 5 this one never degrades - it is silent and 0 when clean.
echo "> [6/7] Checking the DB for private hostnames and listed names ..."
if npm run --silent redact:check; then
  echo "  OK - no private hostnames, emails, IP literals or listed names in ${LOCAL_DB} (FTS included)"
else
  PUSH_BLOCKED=1
  echo "X [6/7] PUSH SKIPPED - the DB holds data the redaction rule says must not ship." >&2
  echo "        Nothing was sent to the devserver; the box still serves the last clean DB." >&2
  echo "        Every write path redacts, so this means a seam was bypassed or the rule met a" >&2
  echo "        shape it does not know. Read it, then re-run:" >&2
  echo "          npm run redact:report      # what it is and which rule should have caught it" >&2
  echo "          npm run ingest             # re-ingesting IS the sweep - usually enough" >&2
  echo "        A genuinely new domain wants a table entry in src/lib/redact.ts." >&2
  echo "        A listed name only in an FTS table: npm run redact -- --sweep --apply (rebuilds them)." >&2
fi
echo

# --- 7. Push to devserver --------------------------------------------------------
# The devserver sits behind the same VPN as Wanda. Off it, push:db can only fail, and a
# bare failure here under set -e used to end the run before the nudges and the LM Studio
# teardown. So ask first: a BatchMode ssh that runs `true` (push-db.sh's default host)
# answers in a second on the VPN and fails in under one off it.
devbox_up() { ssh -o BatchMode=yes -o ConnectTimeout=8 devserver true >/dev/null 2>&1; }
if [ "${PUSH_BLOCKED}" -ne 0 ]; then
  echo "> [7/7] Skipped - see the guard above."
elif ! devbox_up; then
  PUSH_SKIPPED=1
  echo "> [7/7] WARN the devserver isn't reachable (VPN?) - NOT pushed; the laptop's DB is up to date." >&2
else
  echo "> [7/7] Pushing DB to devserver ..."
  if npm run --silent push:db; then
    echo
    echo "OK Sync complete. Live at https://kampoc.gsq.internal:3050"
  else
    PUSH_FAILED=1
    echo "X [7/7] push:db failed (above) - the box still serves the previous DB." >&2
  fi
fi

# --- Nudge: chunks left without vectors? ----------------------------------------
if [ -n "${EMBED_BEHIND}" ]; then
  echo
  echo "!  Embeddings are behind: ${EMBED_BEHIND}."
  echo "   Semantic search on the box won't see that text yet. Fix the cause above (usually: get on"
  echo "   the VPN), then re-run: npm run sync"
fi

# --- Nudge: vectors LM Studio made? ---------------------------------------------
if [ "${EMBED_LOCAL_NOTE}" != "0" ]; then
  echo
  echo "!  ${EMBED_LOCAL_NOTE} chunk(s) carry vectors LM Studio made while Wanda was out of reach."
  echo "   They are searchable; the next sync that reaches Wanda re-embeds them and re-maps the atlas."
fi

# --- Nudge: not pushed? -----------------------------------------------------------
if [ "${PUSH_SKIPPED}" -eq 1 ]; then
  echo
  echo "!  NOT pushed: the devserver was out of reach. Back on the VPN, run: npm run sync"
fi

# --- Nudge: session rows whose file is gone? -------------------------------------
if [ "${PRUNE_HELD}" != "0" ]; then
  echo
  echo "!  ${PRUNE_HELD} session row(s) were kept although their file is gone (ingest listed them)."
  echo "   Nothing was deleted, and they still count. Deleted on purpose? npm run ingest -- --prune,"
  echo "   then npm run sync. Moved? Put the file back, or where ingest reads (see CLAUDE.md)."
fi

# --- Nudge: did entity resolution merge differently? ----------------------------
# Advisory only — judging a merge means reading it, which is a person's job. The resolver alone
# is ~86% precise here, and what it gets wrong are siblings ("Create Node modal" / "Edit Node
# modal") that only reading catches.
if [ -n "${MERGES_CHANGED}" ]; then
  echo
  echo "!  Embedding merges changed (${MERGES_CHANGED})."
  echo "   Those are entity resolution's own judgement calls. Read them, and add any wrong pair to"
  echo "   \"split\" in config/kg-overrides.json:"
  echo "     npm run graph:build -- --report-merges     (or: npm run lab:kg-merges)"
fi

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
    # `|| true`: under `set -e` a false `[ ]` at the end of a branch would exit 1, and now that
    # the exit code means "the guard blocked the push", a teardown must not fake one.
    *) { [ "${WE_TOUCHED_LMS}" -eq 1 ] && echo "> Leaving ${MODEL:-the model} loaded. Free it later with: lms unload -a"; } || true ;;
  esac
fi

# --- Exit code -------------------------------------------------------------------
# Deferred to here on purpose: a blocked push is still a run that should leave the
# machine as it found it, so the teardown above always gets to happen first.
if [ "${PUSH_BLOCKED}" -ne 0 ]; then
  echo
  echo "X Sync incomplete: the redaction guard blocked the push (step 6)." >&2
  exit 1
fi
if [ "${PUSH_FAILED}" -ne 0 ]; then
  echo
  echo "X Sync incomplete: push:db failed (step 7)." >&2
  exit 1
fi
