# Session: Fix enrich failing on a cold LM Studio

**Date:** 2026-08-14
**Branch:** main

## Summary

Diagnosed and fixed the "first run of `Star.command` fails ~35 enrichments, second run
is fine" problem. Root cause: **`/v1/models` lists *downloaded* models, not loaded ones** —
it answers 200 with the full catalogue while nothing is resident in memory, so the
launcher's `curl -sf /v1/models` preflight passed against a completely cold LM Studio.
`enrich.ts` then started its 4-worker pool, all four requests triggered/collided with a
JIT load of the 26B model, and LM Studio answered each with an Express HTML error page
(the `LM Studio 500: <!DOCTYPE html>…<pre>I` spam). On the second run the model was
already resident, no load happened, and everything passed — which is exactly why it
looked like a timing/wait bug.

Fixed at both layers: `enrich.ts` now warms the model up serially before the pool starts
and retries transient 5xx/network errors, and `Star.command` checks real load state and
`lms load`s the model when it isn't resident. Verified from a genuinely cold model
(`lms unload` first): warm-up absorbed the load in 13s and the 35 previously-failed
sessions enriched with **0 failures**.

## Changes

- `scripts/enrich.ts`
  - `warmUp()` (new) — reads real load state from `/api/v0/models`; if the model isn't
    `loaded`, sends one throwaway completion **serially before the worker pool starts**, so
    a cold JIT load happens exactly once. 10-minute deadline (`ENRICH_WARMUP_MS`),
    exponential backoff, progress lines, hard failure if the model never comes up.
    Called from the entrypoint IIFE between `pickModel()` and `enrichSessions()`.
  - `modelStates()` (new) — maps model id → `loaded | not-loaded` via `/api/v0/models`
    (derives the origin by stripping `/v1` off `BASE_URL`); returns an empty map on older
    LM Studio builds without that surface, so callers degrade to JIT-load behaviour.
  - `chatOnce()` — now a retry wrapper (3 attempts, `ENRICH_RETRIES`, backoff 2s→15s) around
    the extracted `postChat()`. 4xx responses are tagged `fatal` and never retried (bad model
    id / malformed body); 5xx and network throws are retried.
  - `postChat()` (extracted from the old `chatOnce`) — unchanged request shape.
  - `tidyError()` (new) — unwraps `<pre>` and strips tags from LM Studio's HTML error bodies
    so failures log as one readable line instead of a page of markup.
  - `pickModel()` — when no model is pinned in config, prefers one that is already `loaded`
    over the first chat model in the list, avoiding a needless cold load.
- `CLAUDE.md` — new gotcha bullet under "Constraints & gotchas" documenting the
  `/v1/models` readiness trap, the 500-HTML-page symptom, and the warm-up + retry contract.
- `~/Desktop/Star.command` (**outside the repo, not in this commit**) — preflight now reads
  `config/portfolio.json` → `lmstudio.model`, queries `/api/v0/models` for its state, prints
  `✓ <model> already loaded` or runs `lms load "$MODEL" -y` (which blocks with progress).
  A failed `lms load` only warns, since enrich warms up on its own now.
- `data/star.db` (gitignored) — 35 sessions enriched during verification (2 + 33). **Not yet
  pushed to the devserver.**

## Decisions & Rationale

- **Fixed in both `enrich.ts` and `Star.command`, not just the launcher** → the launcher is
  only one entry point; `npm run enrich` run by hand hit the same wall. enrich is now
  self-healing regardless of how it's invoked, and the launcher fix is UX (visible
  `lms load` progress instead of a silent 13s+ stall).
- **Serial warm-up rather than just retries** → retries alone would work but waste a full
  backoff cycle on every worker for every cold start. One serial priming request means the
  pool only ever sees a hot model.
- **`/api/v0/models` for state, `/v1/models` kept for discovery** → the OpenAI-compatible
  surface has no load-state concept; the LM Studio-native one does. Wrapped in try/catch so
  a missing `/api/v0` degrades gracefully instead of breaking enrich.
- **4xx marked `fatal`** → retrying a bad model id or malformed body just multiplies the
  wait before the same failure; only transient (5xx / network) errors are worth backing off.
- **Warm-up prompt is a throwaway 8-token completion** → cheapest possible way to force the
  load through the same code path the pool will use.

## Remaining Work

- `npm run push:db` — the 35 freshly enriched sessions are only in the local
  `data/star.db`; the devserver is still serving the pre-fix data. (Or just re-run
  `Star.command`, which ends with push:db.)
- Nothing else outstanding; verified clean with `npx tsc --noEmit`, `npx eslint scripts/enrich.ts`,
  and `bash -n ~/Desktop/Star.command`.
- Optional future polish: `Star.command` lives on the Desktop and is unversioned — worth
  moving into the repo (e.g. `scripts/star-command.sh`) with a Desktop symlink so its fixes
  are tracked alongside the code they depend on.

## Resumption Context

Key files to review when picking this up:
- `scripts/enrich.ts` — `warmUp()`, `modelStates()`, `chatOnce()`/`postChat()` retry split
- `CLAUDE.md` — the LM Studio gotchas block (port 1235, thinking models, the new readiness bullet)
- `~/Desktop/Star.command` — preflight block between the `:1235` check and `1/3 ingest`
- `config/portfolio.json` — `lmstudio.model` is `google/gemma-4-26b-a4b-qat`

Suggested opening prompt for next session:
> "In the star repo: enrich now warms up the LM Studio model serially before its worker pool
> and retries 5xx (see the 2026-08-14 session summary). The local data/star.db has 35 newly
> enriched sessions that haven't been pushed — run `npm run push:db` and confirm the
> devserver at https://kampoc.gsq.internal:3050 is serving them."
