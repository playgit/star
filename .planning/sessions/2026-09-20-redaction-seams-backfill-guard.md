# Session: Hostname redaction — the seams, the backfill and the guard

**Date:** 2026-09-20
**Branch:** main
**Roadmap:** `.planning/hostname-redaction`

## Summary

Session 2 of 3. Wired `src/lib/redact.ts` (Session 1's approved engine) into every write path,
brought the whole corpus in line, and made a leak unable to ship. Four seams — three in
`scripts/ingest.ts` (between `parseSession` and `extractTech`, the `--git-sessions` commit subjects
and paths, and the result of `describeFromMarkdown`) and one in `scripts/knowledge-sync.ts` — plus
`hasPersonalData` in `src/lib/kg/norm.ts` as defence in depth and a fix for the `dropped[]` leak,
where a rejected relation's quote was stored verbatim in `kg_raw.json`. `npm run redact:check` is
now step 6 of `scripts/sync-data.sh`, a hard gate immediately before `push:db`; it reports, skips
the push, and makes `npm run sync` exit 1 — after the LM Studio teardown, so a blocked run still
leaves the machine as it found it. A WARN-only `--report` summary runs right after ingest.

The backfill ran end to end: ingest swept 166 sessions (1,496 → 960 leaks), `--sweep --apply` and
`knowledge:sync` cleared 9 more values, 2 stale enrichments were invalidated and redone on
LM Studio, `embed --rebuild` re-embedded the 329 changed chunks and folded in the owed vec0
`chunk_size=256` rebuild (index 80 → 63 MB), the atlas was re-mapped, and 166 sessions were
re-extracted on Wanda in 22.0 min (0 failed, 1.1 % quote-drop rate) before `graph:build` resolved
them from a deleted embedding cache. `redact:check` now exits 0 and `redact:report` shows
`leaks=0 unclassified=0`. The guard was tested in both directions: a clean `npm run sync` passed
step 6 and pushed; an injected `kampoc.gsq.internal` on a scratch copy was caught (2 leaks — the
headline and the chunk it had already propagated into), the push was skipped and the run exited 1.

Two gaps in PLAN.md's model surfaced and were fixed rather than worked around. `npm run ingest` is
only the sweep for rows that still have a source file: `matomo` and `matomo-tags` were deleted from
`~/_Dev`, so `projects.name` kept `matomo.org` where no re-ingest could reach it — one row that
would have held the guard shut permanently. That is what the new `redact -- --sweep [--apply]` mode
is for. And PLAN §5's backfill recipe pipes `--changed-sessions` into `graph:extract` *after* the
ingest, by which point the rule would change nothing and the list is correctly empty; the 166 ids
were recovered from a pre-sweep `.backup` snapshot via `STAR_DB_PATH`.

## Changes

- `src/lib/redact.ts` — unchanged. The tables Kam approved on 2026-09-20 ship as they were read.
- `scripts/ingest.ts` — seams 1–3: `redactParsed()` between `parseSession` and `extractTech`;
  commit subjects and changed paths in `sessionsFromGitLog`; the assembled result of
  `describeFromMarkdown` (after its line-based credential filter, not inside it).
- `scripts/knowledge-sync.ts` — seam 4: `title` and `content` in `loadFile`.
- `src/lib/kg/norm.ts` — `hasPersonalData` also asks `findLeaks` for `private` hits (vendor domains
  deliberately do not count); `dropR` redacts `src`/`rel`/`dst`/`quote` before storing a dropped
  relation in `kg_raw.json`.
- `scripts/extract-graph.ts` — `--sessions <id,id,…>` (whitespace-and-comma tolerant, deduped,
  mutually exclusive with `--session`) so a targeted re-extraction is one command.
- `scripts/redact.ts` — `--apply` on `--stale-enriched` (NULLs `enriched_at` on exactly the leaking
  rows); a new `--sweep [--apply]` mode for rows the write path cannot reach; two machine lines
  `leaks=<n>` / `unclassified=<n>` at the end of `--report`, mirroring `embed --plan`'s contract.
- `scripts/sync-data.sh` — step 6 is the guard; steps renumbered `/6` → `/7`; the advisory
  `--report` after ingest; `PUSH_BLOCKED` defers the non-zero exit past the LM Studio teardown; the
  teardown's trailing `[ ]` wrapped in `|| true` so it can no longer fake a failure exit.
- `scripts/lab/kg-norm-check.ts` — 37 → 49 cases: nine `hasPersonalData` host/IP/pseudonym cases,
  three for the redacted `dropped[]` record, and the catch-all now also runs `findLeaks`.
- `config/kg-overrides.json` — `ban: ["transmeet.kamstar.net"]` retired (the systematic rule
  supersedes it); the `rise.pluto.internal` split re-pointed at `rise.pluto.example`; four `split`
  entries for merges the rebuilt embedding cache got wrong.
- `knowledge/projects/*.md` — 8 files redacted at source (the 7 the plan named, plus `marvin-base`,
  whose only hit was the vendor domain in `nvidia.com/gpu`).
- `docs/lab/10-redaction.md` — new, all six template sections.
- `docs/lab/README.md` — the note-10 row, six lab-command lines, five glossary terms.
- `CLAUDE.md` — the `redact:*` commands, the write-path paragraph, the step-6 guard, and three
  gotchas (the sweep's blind spot, `--changed-sessions` being a pre-sweep measurement, and why a
  redacted text invalidates a `kg_raw` quote).
- `README.md` — the redaction commands, the ingest bullet, a "Redaction and the guard" step, and a
  data note saying every `.example` hostname in the DB is a pseudonym.
- `.planning/embeddings-graph-lora/TRACKER.md` — both ⏸ items unpaused to ▶ (Session 3 owns them);
  the `chunk_size=256` item updated with the measured 63.2 MB and the VACUUM that is still owed.

## Decisions & Rationale

- **A new `--sweep` mode rather than pruning orphaned project rows** → deleting `matomo` and
  `matomo-tags` would throw away portfolio history to fix a privacy bug. The sweep rewrites
  ingest-owned text in place and is a no-op on every row the write path does reach, so it composes
  with the seams instead of competing with them. It deliberately excludes the enrich-owned columns
  (`--stale-enriched --apply` invalidates those so the model redoes them) and `chunks`/`kg_*`, where
  editing text without recomputing `text_hash` would leave a vector describing a string that no
  longer exists.
- **`hasPersonalData` counts `private` leaks only, not `vendor`** → vendor domains are neutralised
  at ingest by design; treating one as personal data would silently drop entities like
  "GitHub Actions" from the graph.
- **The `dropped[]` fix redacts rather than drops** → a privacy-reason drop is already counted-only.
  The other reasons keep the record for debugging, and a *quote* drop is precisely the case where
  the text is not a substring of the stored session, so it can carry what the source no longer
  holds. Redacting it keeps the debugging value without the leak.
- **The guard exits 1, but after the teardown** → a sync that did not ship is not a success and
  `Star.command` surfaces the code, but leaving a 15 GB model resident has nothing to do with why
  the push was blocked. Hence `PUSH_BLOCKED` and a deferred exit.
- **166 sessions re-extracted, not a `PROMPT_VERSION` bump** → PLAN §3's choice, confirmed by the
  measurement: 22 min against 2¼ h, every stored quote stays a real quote of the real stored text,
  and the 963 untouched rows stay comparable with the old ones.
- **The rule tables were not touched** → `nvidia.com/gpu` becoming `nvidia.example/gpu` in
  `marvin-base.md` is a k8s extended-resource name made slightly wrong by the vendor rule, and
  `pageassist.xyz → legacy-brand.example` leaves session #654 reading "legacy legacy-brand.example
  URL cleanup". Both are consequences of tables Kam read and approved; changing them now would
  invalidate the approval. Recorded for him to overrule if he wants.

## Remaining Work

- **Session 3** (`prompts/session-3.md`): remove `star` from `skipEntries`, run the pipeline,
  confirm Star's own logs land redacted; then the fusion measurement (`--rrf-k 10 --weights 1,3`,
  `hybrid+graph`) against the adoption rule pre-fixed at
  `.planning/embeddings-graph-lora/TRACKER.md:67-71`, and the eval re-baseline with q04/q34
  movement reported.
- **9 of 33 project briefs are now stale** (`sls-2026`, `marvin-base`, `transmeet`,
  `RISE-interactive`, `astrolabe-demo`, +4). Four new session files landed mid-run
  (3 transmeet-server, 1 RISE-interactive) and the sync picked them up. `/build-knowledge` then
  `npm run knowledge:push`.
- **A VACUUM is owed.** `chunk_size=256` shrank `vec_chunks` from ~80 MB to 63.2 MB, but the freed
  4,665 pages sit on the freelist and `.backup` copies free pages, so `data/star.db` is still
  122 MB. It needs a connection with sqlite-vec loaded — the `sqlite3` CLI has no vec0 module.
- **Accepted, not fixed:** bare labels survive (PLAN §3), and so do their hyphenated derivatives —
  `tm-expertsplus-ai-tls` (a k8s Certificate name), `cloudflare-dns-token-expertsplus`, and
  `gsm.internal.lab` (a `.lab` suffix, the same class as the `.local` names Kam exempted). None is a
  resolvable FQDN, but together with a date they are arguably still identifying. A named bare-label
  list is the revisit.

## Resumption Context

Key files to review when picking this up:
- `.planning/hostname-redaction/PLAN.md` §5 "Session 3" and `prompts/session-3.md`
- `src/lib/redact.ts`, `scripts/redact.ts` (`--sweep` is new)
- `scripts/sync-data.sh` steps 1 (advisory) and 6 (the guard)
- `docs/lab/10-redaction.md`
- `config/portfolio.json` — `skipEntries` still lists `star`

Suggested opening prompt for next session:
> "Run `/session` on `.planning/hostname-redaction` — Session 3: index Star itself, then measure.
> Session 2 is ✅: the four write-path seams are in, the corpus is redacted (`redact:check` exits 0,
> `leaks=0`), and `npm run sync` refuses to push a leak. Now remove `star` from `skipEntries`, run
> the pipeline, confirm Star's own 27 session logs and its hostname-dense `CLAUDE.md` come through
> the seam clean, then run the fusion measurement and the eval re-baseline against the pre-fixed
> adoption rule. Don't edit `eval/questions.jsonl`."
