# Session: Post-roadmap open-item cleanup, and the hostname pivot

**Date:** 2026-09-20
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`

## Summary

Not a numbered session — the embeddings/graph/LoRA roadmap stayed complete at 15/15. Kam asked for
the dashboard running locally to check it over, then to work through the roadmap's "Open items /
blockers" list, which had accumulated nine items waiting on decisions only he could take. State was
confirmed read-only first (1,128 sessions with no disk↔DB drift, 0 unenriched, 5,825 chunks all
embedded, 1,286 atlas points, 8,982 kg nodes / 21,515 edges, `kg_raw` complete at `kg-v1`; Wanda
answering, LM Studio up on :1235 with nothing loaded; `npm run dev` on :3001 with every route 200).
Kam then took all nine decisions, and six small fixes landed in code: the copilot SSE Stop guard,
`chunk_size=256` on the vec0 table, four new tech identities, a `ban` stopgap for
`transmeet.kamstar.net`, an embedding-merge nudge in `npm run sync`, and a `npm run lockfile:fix`
helper. The important outcome, though, is a pivot: what Session 8 had logged as a low-priority "keep
or ban `transmeet.kamstar.net`" is actually a requirement that **no hostnames appear anywhere in
queryable data** — internal infrastructure, Kam's own domains and client domains alike. That was
surveyed across every text-bearing table and scoped out into its own piece of work,
`.planning/hostname-redaction/PROMPT.md`, with two already-approved items (indexing Star, the fusion
measurement) deliberately paused behind it. Nothing was embedded, rebuilt, pushed or deployed — the
DB is untouched.

## Changes

- `src/app/api/copilot/chat/route.ts` — SSE Stop guard. `closed` is hoisted out of
  `start(controller)` so `cancel()` can set it, and `controller.enqueue` is wrapped in a try/catch
  that also sets it. Fixes the pre-existing `TypeError: Invalid state: Controller is already closed`
  that the `finally`'s `data: [DONE]` (or a heartbeat in flight) threw after a client Stop. No event
  changes while the stream is open, so the frozen SSE protocol is untouched.
- `src/lib/db.ts` — `createVecTable` now passes `chunk_size=256` to vec0, with a comment explaining
  it is storage, not accuracy (vec0 preallocates whole blocks per partition; 1,024-slot blocks
  rounded 5,825 vectors up to 80 MB, 256-slot blocks fit ~60 MB, and the KNN is exact either way).
  Verified accepted by vec0 0.1.9 with a working KNN on a scratch table; `tableDims()`'s
  `/FLOAT\[(\d+)\]/i` is unaffected by the extra option.
- `src/lib/tech.ts` — four new `KEYWORD_TECH` identities: vLLM, LiteLLM, Prisma, k3s (`TECH_LABELS`
  69 → 73, since it derives from that list). The vLLM/LiteLLM rows carry a comment: the letter before
  "llm" removes the word boundary, so the existing `\bllm\b` row never caught them. Playwright,
  Traefik and Caddy were deliberately *not* promoted out of the `Testing` / `Reverse Proxy` rows.
- `config/kg-overrides.json` — `ban: ["transmeet.kamstar.net"]` as the hostname stopgap. `matchesRef`
  is exact on `normName`, so it drops only the two nodes named exactly that, not
  `Decision:Decommission transmeet.kamstar.net` nor the two `Session:` titles.
- `scripts/sync-data.sh` — merge nudge. New `embed_merges()` counts
  `kg_aliases WHERE how LIKE 'embed:%'` (the same stand-in `build-graph.ts` itself uses — there is no
  merge count in `meta`), sampled either side of `graph:build` into `MERGES_BEFORE`/`MERGES_AFTER`,
  and a closing advisory nudge points at `--report-merges` / `lab:kg-merges` when it moves. Reads 56
  today; returns empty on a missing DB; `bash -n` clean.
- `scripts/lockfile-fix.sh` — **new**. Validates `package-lock.json` with `npm ci --dry-run` inside
  `node:22-slim` (npm upgraded to 11 first, as the Dockerfile does) and regenerates it with
  `npm install --package-lock-only` when it isn't linux-complete, reporting the `@emnapi/*` count
  before → after. Leaves the result **unstaged on purpose** so it commits with the dependency that
  caused it. Fails fast with a VPN-style hint when Docker isn't running.
- `package.json` — `lockfile:fix` script.
- `CLAUDE.md` — the lockfile gotcha now names all three incidents (sqlite-vec, umap-js, d3-force) and
  points at `npm run lockfile:fix` after any `npm i`, instead of "regenerate it by hand".
- `.planning/embeddings-graph-lora/TRACKER.md` — the open-items list rewritten against Kam's nine
  decisions, with a new legend (`[~]` partly done, ⏸ paused behind another item, 🔴 redefined and now
  larger than written), plus a "Post-roadmap: open-item cleanup" log entry at the end.
- `.planning/hostname-redaction/PROMPT.md` — **new**. The kickoff prompt for the hostname work: the
  requirement, the survey table, the false-positive evidence, the six decisions needed before any
  code, the existing code seams to reuse, the pipeline order a redaction forces, and the two paused
  roadmap items.

## Decisions & Rationale

Kam's nine calls, which is what the open-items list had been blocked on:

- **Index Star itself → yes, but paused.** Star's own 26 session logs are the densest source of
  internal hostnames in the corpus, so indexing before the redaction guard exists would import
  exactly what the redaction removes. `skipEntries` still lists `star`.
- **SSE Stop guard → approved.** It changes no event while the stream is open, which is what made it
  landable against a frozen route.
- **`chunk_size=256` → approved.** Free storage with an identical (exact) KNN.
- **Merge nudge → yes, automated half only.** Judging a merge means reading it, so the script only
  ever reports that the count moved; it never decides.
- **Lockfile helper → yes**, as a separate on-demand script rather than changing `deploy.sh`'s
  preflight, so the regenerated lockfile can travel in the same commit as the `npm i` that broke it.
- **Fusion knobs (`--rrf-k 10` / `--weights 1,3`) → measure, adopt only if clear**, with the rule
  fixed in advance: recall@5's paired interval must exclude 0 *and* recall@10 and MRR must not
  regress, for both `hybrid` and `hybrid+graph`. A documented "we measured, it's noise" closes the
  item too. Paused: redaction moves ~25% of the chunks.
- **Tech labels → identities only.** vLLM/LiteLLM/Prisma/k3s are named technologies; Playwright,
  Traefik and Caddy stay inside their category rows, because `extractTech` collects *every* matching
  row, so promoting them without editing `Testing`/`Reverse Proxy` would double-chip ~97 and ~41
  sessions, and editing those rows would silently remove a chip from pages already read. Verified:
  `Testing` still 175, `Reverse Proxy` still 62, 0 stray chips. This is a **recorded exception to
  PLAN.md's freeze** on `src/lib/tech.ts` (add-exports-only), taken knowingly.
- **"What is X?" crowd-out → deferred**, explicitly and on the record rather than forgotten.
- **Hostnames → the pivot.** The ban was first narrowed to Kam's own domain and deliberately *not*
  applied to `kampoc.gsq.internal`, `wanda-gpu-2.lat.internal.ru.com`, `git.internal.ru.com` or
  `rise.pluto.internal`, because `wanda-gpu-2` and `devserver` are deliberate `seeds` and banning
  them would delete real portfolio structure. Kam then said he wants all of them gone — which is what
  turned a one-line override into its own piece of work.

Findings that shape that work:

- **False positives are the whole problem.** A shape-based dotted-name regex also matches
  `llama.cpp` (100), `window.confirm` (46), `audioContext.destination` (39), `chrome.storage.sync`
  (22), `schema.prisma` (22), `gx10-meet.service` (52, a systemd unit), `template.potx`,
  `env.production`. So the rule must be **suffix-driven**, with a dry-run report approved before any
  write.
- **A DB-only scrub is self-undoing.** `scripts/ingest.ts` re-reads every source `.md` and its upsert
  overwrites `summary`/`decisions`/`tech`/… on conflict, so the guard belongs in the ingest path
  (between `parseSession` at :242 and `upsertSession.run` at :321, which keeps `parse-session.ts`
  frozen). Then a plain re-ingest *is* the sweep.
- **`kg_raw` holds verbatim quotes**, so redacting stored rows breaks the quote invariant unless the
  source text is redacted identically; the alternative is a `PROMPT_VERSION` bump at ~2¼ h.
- **The enriched columns may hold hostnames too**, and they are not re-derivable from a redacted
  source without an LM Studio pass.

Verification beyond the gate (`npx tsc --noEmit` and `npm run lint` both clean): the SSE throw is
real in Node 25 at the stream level — `enqueue` after `cancel()`, after `close()`, and the route's own
`[DONE]`-then-`close()` shape all give `TypeError: Invalid state` — and a normal stream still ends
`[DONE]` (66 events: 1 tool_call, 1 tool_result, 62 tokens, 1 done). **Not reproduced end to end**:
aborting a real request against `next dev` didn't throw on the *unpatched* route either, so dev's
plumbing doesn't appear to call the stream's `cancel()` on a client disconnect. Recorded rather than
claimed as a before/after.

## Remaining Work

Next, and it gates the rest:

1. **Hostname redaction** — paste `.planning/hostname-redaction/PROMPT.md` into a fresh session. It
   starts in plan mode, settles six decisions with Kam, and may need `/roadmap` scaffolding.

Owed data passes, deliberately folded into that work because it re-embeds anyway:

2. `npm run embed -- --rebuild` to apply `chunk_size=256` (offline — same model and width, so every
   vector is kept; `IF NOT EXISTS` means the live table keeps 1,024-slot blocks until then), then
   `push:db`. CLAUDE.md's vec0-preallocation gotcha (1,024 blocks, 80 MB, ~110 MB file) is still
   correct *today* and should be updated to the measured 256-block numbers once the rebuild lands.
3. `npm run ingest` to rewrite `tech` on every row for the four new labels (the upsert sets
   `tech=@tech` on conflict, so one deterministic offline pass does it), then embed/atlas/graph/push.

Paused behind redaction, both approved:

4. **Index Star itself** — drop `star` from `skipEntries`, `npm run sync`, then a `knowledge/` brief
   for the new project (`/build-knowledge` → `knowledge:push`), since `knowledge:stale` will nudge.
5. **The fusion measurement** — `npm run eval -- --rrf-k 10 --compare …` and the `--weights 1,3` arm,
   for both `hybrid` and `hybrid+graph` (Session 12 never ran the `hybrid+graph` re-test it promised).

Still open, no owner:

6. **"What is X?" crowd-out** (deferred by decision) and the **human half of merge review** (open by
   nature). `/archive-roadmap` can retire `.planning/embeddings-graph-lora/` whenever Kam wants,
   though its open-items list is the live record of 1–6 above.

## Resumption Context

Key files to review when picking this up:
- `.planning/hostname-redaction/PROMPT.md` — the next piece of work, self-contained
- `.planning/embeddings-graph-lora/TRACKER.md` — "Open items / blockers" is the live state, with the
  new legend, plus the post-roadmap log at the end
- `scripts/ingest.ts` (the `parseSession` :242 → `upsertSession.run` :321 seam) and
  `src/lib/kg/norm.ts` (`hasPersonalData` :174) — the two redaction seams
- `src/lib/db.ts` (`createVecTable`), `src/lib/tech.ts` (`KEYWORD_TECH`) — the changes with data
  passes still owed
- `scripts/lockfile-fix.sh`, `scripts/sync-data.sh` (`embed_merges()` and the merge nudge)

Suggested opening prompt for next session:
> "Read `.planning/hostname-redaction/PROMPT.md` and the last session log
> `.planning/sessions/2026-09-20-post-roadmap-cleanup.md`. Star must hold no hostnames in queryable
> data. Start in plan mode: propose the suffix deny-list and the redact-vs-rename policy from the
> survey already in that prompt, settle the six decisions with me, and don't touch any data until I
> approve the dry-run. If it's more than one session, scaffold it with /roadmap."
