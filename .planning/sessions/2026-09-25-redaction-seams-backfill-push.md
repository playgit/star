# Session: Name redaction S3 — seams, backfill, guard, push

**Date:** 2026-09-25
**Branch:** main
**Roadmap:** `.planning/name-redaction`

## Summary

The people rule from S2 now runs in every write seam. The DB was backfilled clean, the guard blocks a listed name on
every push path, and the clean DB is on the box.

- **Before any change:** a snapshot `data/people-survey/pre-backfill.db` was taken, and the `pre-names` baseline eval
  ran on it offline.
- **The seams:** ingest (plus `branch`), knowledge-sync, enrich outputs, atlas prompt and labels, extract-graph prompt
  fields, and `norm.ts`'s privacy checks. Every one goes through `scripts/lib/redactor.ts`. Every writer refuses to
  start, before opening the DB, when the gitignored list is missing.
- **The guard, `redact:check`, now fails on:**
  - a listed name or handle in the prose and name-capable identifier columns
  - a listed name in any FTS5 table that its source row no longer holds
  - an unplaced text column
- **The backfill:** ingest, sweep, stale-enriched, enrich, knowledge:sync, embed, atlas relabel, a targeted re-extract
  of 80 sessions, and graph:build from an empty embed cache. Then a VACUUM through better-sqlite3 with sqlite-vec.
- **Results:**
  - `people_leaks=0` and `leaks=0`.
  - The byte-grep is 0 for names of 5+ characters.
  - 19/19 guard tests passed on scratch copies.
  - push:db shipped.

## Changes

- `scripts/lib/redactor.ts` — `peopleRuleOrExit()`: the list's message on stderr, then exit 1. The doc comment now says every writer calls it first.
- `scripts/ingest.ts` — seams use `redact()` (all four stages). `redactParsed` also redacts `branch`, and the `--git-sessions` branch is redacted. The list is checked before `getDb()`.
- `scripts/knowledge-sync.ts` — title and content go through `redact()`. The list is checked first in `main`.
- `scripts/enrich.ts` — headline, bullets, tagline, overview and category are redacted, then clipped, before each UPDATE. The list is checked before `getDb()`.
- `scripts/atlas.ts` — the label prompt is redacted before sending, and the label and description before the INSERT (LLM, kept and fallback labels alike). The list is checked before `getDb()`.
- `scripts/extract-graph.ts`:
  - `assembleInput` redacts every field before clipping. The quote source is therefore the redacted text, and stored quotes stay verbatim substrings of it.
  - The project name is redacted in the prompt and in the validator context.
  - `peopleRule` is passed to `validateExtraction`.
  - The list is checked before `getDb()`, except with `--stats`.
- `src/lib/kg/norm.ts`:
  - `hasPersonalData(s, people?)` and `ValidationContext.peopleRule` are new.
  - Entity names, descriptions and quotes holding a listed name count as private.
  - `dropped[]` records are redacted with the rule, then clipped. The order was clip-then-redact, and a clip could cut a name short of the word boundary.
- `scripts/lab/kg-norm-check.ts` — 12 people cases (fictional names). 61/61.
- `scripts/redact.ts`:
  - `TARGETS` gains `branch`, `atlas_clusters`, `meta` and the name-capable identifier columns. There is a new `IDENT_ALLOWLIST`, plus `uncoveredColumns`.
  - `Collector` takes its options: hostname-only for the report sections, all four stages for the guard modes.
  - `ftsProbe` and `FTS_SOURCES` cover `sessions_fts`, `projects_fts`, `knowledge_fts`, `kg_nodes_fts` and `chunks_fts`.
  - `--check` prints a listed name as its id.
  - `--changed-sessions` includes `kg_raw` leaks.
  - `SWEEPABLE` gains `branch`. `--sweep --apply` calls `rebuildFts` and `rebuildKnowledgeFts`, and prints rule ids instead of before/after excerpts.
  - The people report reads `TARGETS`, and a missing list is a hard exit in every mode.
- `scripts/push-db.sh` — refuses up front, naming the file, when the list is missing. The header and the failure message now cover names.
- `scripts/sync-data.sh` — step 1 parses `people_leaks=` and `people_unclassified=`. It WARNs on both, with triage steps for the latter, and still pushes. Step 6's messages mention listed names and the FTS rebuild.
- `config/kg-overrides.json` — `ban` holds 60 role forms: bare noun, "another …" and plural for each of the 20 roles.
- `eval/results/2026-09-25-pre-names.json` — the baseline on the snapshot. It holds ids and question text only.
- `.planning/name-redaction/PLAN.md` — §3 gains 4 rows (byte-grep instrument, FTS probe semantics, guard column coverage, `--changed-sessions` scope). §6 file map updated.
- `.planning/name-redaction/TRACKER.md` — row 3 ✅, the log entry, open items.
- `.planning/hostname-redaction/TRACKER.md` — the owed VACUUM ticked.
- Local only, gitignored: `data/people-survey/{pre-backfill.db, reextract-ids.txt, role-bans.json, backfill-times.log, step-*.log}`. `data/star.db` was backfilled and VACUUMed.

## Decisions & Rationale

- **Word-bounded byte-grep; the pass is 0 for names of 5+ characters.** A substring grep can't reach 0, because listed first names sit inside common words. After VACUUM (freelist 0), the remaining `-w` hits all come from 2–4-character names. `dbstat` page ownership places them in:
  - vec0 float blocks: 1,442 hits
  - FTS5 segment blobs: 45 prefix-compressed term fragments (the MATCH probe is clean)
  - integer index pages: 15
  - 3 fragments of longer live words, cut by an overflow-page boundary and verified against the rows
- **The FTS probe checks a MATCH hit against its source row**, not the raw hit. FTS lowercases, so a word-guarded name is indistinguishable from the ordinary word. The stale-index case still fails, and the scratch test proves it.
- **The list check runs before `getDb()` in each writer.** Otherwise `initSchema` or WAL setup could touch the DB before the refusal. The scratch DB stayed byte-identical across 7 refusals.
- **The enrich and extract seams redact, then clip.** Clipping first could leave a truncated name the rule can't match.
- **Roles banned as bare noun, "another" and plural.** `normName` already strips a/an/the. None of the 60 forms matched an existing node.
- **One of three new embedding merges was a judgement call:** a decision merged with the constant it bumps. It was kept as one decision described two ways, so no split was added.

## Remaining Work

- S4: scrub `knowledge/**` by hand. Then the build-knowledge skill rule and self-check, planning 1.7.0 for `/wrapup`, `.dockerignore`, the `CLAUDE.md` gotchas, the hostname PLAN line at HEAD, and `knowledge:push`.
- `people_unclassified=4`: candidates from sessions that landed during and after this run. They warn only. S6 records them as an open item.
- The atlas was not re-run for the last session that landed mid-run. The next `npm run sync` re-maps it.

## Resumption Context

Key files to review when picking this up:
- `.planning/name-redaction/PLAN.md` §3 (the S3 rows) and §5 Session 4
- `.planning/name-redaction/prompts/session-4.md`
- `scripts/redact.ts` (`TARGETS`, `ftsProbe`, `--people-files`)
- `scripts/lib/redactor.ts`

Suggested opening prompt for next session:
> "Run /session .planning/name-redaction — Session 4: knowledge at source, skills and the /wrapup release."
