# Session: Name redaction S2: the people rule, its lab and the wording report

**Date:** 2026-09-25
**Branch:** main
**Roadmap:** `.planning/name-redaction`

## Summary

This session built stage 4 of the redaction rule: people. It is a pure engine (`src/lib/redact-people.ts`) that takes Kam's gitignored list as an argument and compiles it. The engine replaces a listed name or handle with the entry's role in prose and with its slug in identifiers. `redactText` runs it last, after emails, hosts and IPs; without `people` the output is byte-identical.

Around the engine:
- `scripts/lib/redactor.ts` loads the list and fails loudly when it is missing.
- `lab:redact-people` tests the rule with fictional names (108/108).
- `redact --report` gained a people section: ids and counts on stdout, and the name-bearing before/after in `data/people-survey/wording-report.md` (gitignored).
- `redact --people-files` is the hygiene check for staged files.
- `push-db.sh` now runs the hostname guard on the snapshot it is about to ship.

The dry run found 427 DB occurrences. After redaction there are 0 idempotence failures, 0 leaks left and 0 broken JSON values. Kam approved the wording as is at gate 2. He also amended the list in four ways: p13 gains a nickname, p15 a surname, and p22/p51 their lowercase spelling as a handle; 2 acronyms become `notPerson`. That brings `people_unclassified` to 0. No data was written: `data/star.db`'s md5 is unchanged and `knowledge/` has no diff.

## Changes

- `src/lib/redact-people.ts` (new): the people engine.
  - `compilePeople` refuses:
    - a role or slug holding a listed spelling
    - two entries that share a spelling
    - a `keep` spelling that collides with a listed one
    - a malformed entry or a duplicate id

    Its errors print entry ids, never names. All-caps role and slug forms are emitted only when they hold no handle.
  - Matching: longest first, at letter/digit boundaries. Names are case-insensitive, handles case-sensitive. Kam's spellings are claimed first.
  - `wordGuard`: Title-case only, and never before a number, after a calendar preposition (months only), before a verb-object word, as a modal before a bare verb, or near a playing card.
  - Grammar:
    - The first prose mention is the role and later ones are definite. The bare noun follows a determiner.
    - "Another" is used when two people share a role in one text, and same-role lists collapse ("two testers").
    - Possessives keep the source's apostrophe. Sentence starts are capitalised, but not after "e.g.".
    - The slug is used in identifiers, lowercase paths, `@handles`, backticked tokens and `name@`, with `_` and SCREAMING_CASE matched.
  - Exports: `redactPeople`, `findPeopleLeaks`, `findDeclined`, `scanPeople`.
  - `findPersonCandidates` has a context net, a handle net and a dictionary net, all tightened for precision.
- `src/lib/redact.ts`:
  - `RedactOptions.people`, and stage 4 in `scan`. IP spans are now pushed to `taken`, which only stage 4 reads.
  - `findLeaks` reports one leak per person, as `person:<id>`.
  - New `redactSpans` gives a report the after-text of a window.
- `scripts/lib/redactor.ts` (new): lazy `peopleRule()` / `givenNames()` and the bound `redact()`, `leaks()` and `candidates()`. `PeopleListMissingError` says the file is gitignored and local, and how to rebuild it.
- `scripts/lib/people-report.ts` (new):
  - `PeopleCollector` collects per-entry and per-column counts, samples, role collisions, declined word-names, the "first name + unlisted capitalised word" pairs, candidates, and the idempotence, leak and JSON checks.
  - `printPeopleSummary` writes ids only.
  - `writeWordingReport` refuses any path outside `data/people-survey/`.
- `scripts/redact.ts`:
  - `--report` adds the people section (TARGETS plus `sessions.branch` and `atlas_clusters`, `knowledge/`, sources).
  - The machine lines `people_leaks=` and `people_unclassified=` print after the unchanged `leaks=` and `unclassified=`. Without the list, the section is skipped with a warning.
  - New `--wording FILE`.
  - New `--people-files <path…>`: stage 4 on raw text, lockfiles and binaries skipped, exit 1 on a listed hit.
- `scripts/push-db.sh`: `STAR_DB_PATH="$SNAP" npm run --silent redact:check` runs before any upload and exits 1 with a clear message. `LOCAL_DB` honours `STAR_DB_PATH`.
- `scripts/lab/redact-people-check.ts` (new): the `lab:redact-people` cases.
- `scripts/lab/redact-check.ts`: three real-looking email fixtures became fictional ones (still 125/125).
- `package.json`: `lab:redact-people`.
- `.planning/name-redaction/PLAN.md`: §3 gains "Wording (gate 2)" and "Candidate detector precision"; §6 file map updated.
- `.planning/name-redaction/TRACKER.md`: row 2 ✅, gate-2 item ticked, session log.
- Local only, gitignored:
  - `config/redact-people.local.json` (gate-2 amendments)
  - `data/people-survey/{wording-report.md, redact-people.pre-gate2.json, triage.json}`

## Decisions & Rationale

- **Definite on repeat, "another" on a shared role, and collapsed lists.** A role repeated as "a tester … a tester" reads as two people. "The tester" merges two people who share a role. Kam approved the result at gate 2.
- **Names go to a file, counts to stdout.** `sync-data.sh` runs `redact --report` on every sync, so its terminal output must stay free of names. The wording report is only written under `data/people-survey/`.
- **The report skips people when the list is missing, instead of failing.** Until S3 wires the list into the guard, `npm run sync` must behave exactly as before, even on a machine without the list.
- **`--people-files` runs stage 4 on raw text.** A committed file must not hold a listed name even inside an email address. The DB path leaves that to stage 1 (`[email]`).
- **The detector counts only name-shaped tokens.** A warning that always fires, as the first run's 66 did, teaches people to ignore it.
- **All-caps forms are conditional.** A role written in capitals can contain a two-letter handle, and a second pass would then rewrite it. Dropping the all-caps form for that one entry keeps the whole rule idempotent.

## Remaining Work

- **S3:** the seams, the snapshot baseline eval, the backfill, people in `redact:check` and in push-db's guard, `kg-overrides.json` role bans, VACUUM, and the push. It needs LM Studio on :1235 and Wanda (VPN).
- Kam declined to list the four people named only in one source file's un-ingested section (0 DB rows).
- The 51 role collisions render as "a X … another X". This is approved, but it is a place to look if a later session's wording reads oddly.

## Resumption Context

Key files to review when picking this up:
- `.planning/name-redaction/PLAN.md` §2, §3 (the "Wording (gate 2)" row) and §5 "Session 3"
- `src/lib/redact-people.ts`, `src/lib/redact.ts` (stage 4), `scripts/lib/redactor.ts`
- `scripts/redact.ts` (`reportPeople`, `peopleFiles`), `scripts/push-db.sh`
- `data/people-survey/wording-report.md` (local, holds names)

Suggested opening prompt for next session:
> "Run /session for .planning/name-redaction: Session 3, the seams, backfill, guard and push. Check LM Studio on :1235 and Wanda first."
