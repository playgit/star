# Session: Name redaction S6 — proof on every surface, eval, docs

**Date:** 2026-09-25
**Branch:** main
**Roadmap:** `.planning/name-redaction`

## Summary

The last session of the name-redaction roadmap. It proved that every listed name is gone from every
surface Star can reach, deleted the stray DB copies, redeployed the box, measured retrieval against
the pre-fixed rule, and wrote the learning note. The zero-hit proof (local, gitignored
`data/people-survey/s6/proof.md`) found 0 listed-name and 0 hostname leaks across 72 text columns
of every table, 0 plain-name MATCH hits in all 5 FTS5 tables, and 0 leaks in `kg-resolution.json`
(18,286 strings) and `kg-embed-cache.sqlite` (8,534 rows). `vec_chunks` = `chunks` = 6,461. The
graph has 0 role-string nodes, and its maximum degree is 1,106, the same as at the end of S3. The
freelist is 0. A word-bounded byte-grep of `data/star.db` found 0 hits for names of 5+ characters.
Its 1,507 short-name hits are all attributed by `dbstat`: 1,443 in vec0 floats, 46 in FTS
segments, 15 in index pages, and 3 page-split fragments of "every", "wholesale" and "same". The live
checks on the dev server found no listed name in any hit or tool result. They covered `/search` in
3 modes, `/api/retrieve` in 3 modes, `/graph?q=`, `npm run search` in 3 modes and 8 copilot tools
in-process, each probed with all 79 spellings, plus 13 copilot conversations over HTTP. On the box,
the build cache was pruned (55 GB) before `npm run deploy`, which succeeded. In-container per-name
counts and a byte-grep of the box's `star.db` match the laptop exactly. The eval rule passes: hybrid
moved on no question, and hybrid+graph's MRR moved −0.01 [−0.03, 0.00] on one question. The note is
`docs/lab/11-name-redaction.md`. The roadmap is complete.

## Changes

- `docs/lab/11-name-redaction.md` — new learning note in the six-section template, with fictional
  names only (the lab's cast). It covers the survey-driven deny-list against a shape rule, the
  detector as a warning, grammar-aware pseudonymisation, free-page residue with its byte-grep and
  `dbstat` proof, what a history rewrite can and cannot recall, and the measured costs.
- `docs/lab/README.md` — note 11's row (and row 10 rejoined to the table; a blank line had split
  it off). "Re-measured 2026-09-25, after name redaction" under The arc. A row in The bill. Six
  glossary terms. `lab:redact-people` and `--people-files` added to Lab commands.
- `CLAUDE.md` — the history-rewrite gotcha: stale pre-rewrite SHAs and the commit map, re-cloning,
  what the old objects still reach. How to fix a new name: list it, then re-run the write path. The
  LoRA lab's `data/`, `adapters/` and `export/` recorded as a known, unshipped exception that can
  hold names.
- `README.md` — notes 10 and 11 in the learning-lab table, and a paragraph on name redaction in
  pipeline item 6.
- `eval/results/2026-09-25-post-names.json` — the after-measurement (ids and question text only).
- `.planning/name-redaction/TRACKER.md` — row 6 ✅, the session log, and the open items updated.
- Local only, gitignored: `data/people-survey/s6/` holds `proof.md`, `live.md` and the scripts
  that produced them (`proof.ts`, `live.ts`, `container-*.js`, …). Deleted:
  `.next/standalone/data/star.db`, `data/people-survey/pre-backfill.db`, six scratch DB copies left
  in temp scratchpads by S2 and S3, and S5's two leftover files on the box.

## Decisions & Rationale

- **The live checks judge each response with the query's own echo removed.** Every surface echoes
  the query: the search box, links carrying `?q=`, the RSC payload, and `get_project_brief`'s "No
  brief for project …". So each response is judged with the query stripped, in its raw, URL-encoded,
  `+`-joined, HTML-escaped, JSON-escaped and slug forms. What was left was judged with the full rule
  (`findLeaks`). Four flags were attributed, none a name: "evenodd" split across two RSC chunks; the
  CLI truncating the word "events" mid-word; the brief tool echoing its slug argument (run 1, before slug
  stripping); and one copilot answer repeating the first name from its own question, which PLAN §3
  says not to judge.
- **The in-container check is a word-bounded count per spelling, and the laptop runs the same
  instrument.** Both read p22 = 2 and nothing else. p22 is word-guarded, and both hits are a playing
  card's face, which the approved wordGuard declines (`findDeclined` agrees). Identical numbers on
  both sides show the shipped file is the proven one.
- **The eval passes at an upper bound of exactly 0.** hybrid+graph MRR's interval is
  [−0.0333, 0.0000], which is not entirely below 0. It comes from one question (q36). Neither of
  that question's two leading items is among the 80 re-extracted sessions: the graph arm shifts
  with any whole-graph rebuild.
- **The gitignored local proof scripts carry `/* eslint-disable */`**, S5's `prepare.ts` included.
  ESLint lints `data/`, and those files are throwaway instruments, so the repo's lint config was
  left alone.
- **For `deploy.sh`'s clean-tree preflight, TRACKER's 🟡 edit was reverted with `git checkout`, and
  the untracked eval result was moved to the scratchpad and back.** No `git stash`.

## Remaining Work

- **`people_unclassified=4`**, all first seen in sessions ingested after gate 1 (ids 1242–1247, one
  new project). One looks like a given name: a test-account persona. One was already classed
  `notPerson` at gate 1 but never copied into the list, and two are UI words. They warn only. Triage
  them into the list (a role + slug, or `notPerson`), then re-run the write path. Gate-1 candidates:
  2,463, all classified.
- Carried from S5, and out of reach: the internal GitHub Enterprise keeps the old SHAs until an
  admin runs gc; GH Archive keeps the old commit messages; any older clone must re-clone.
- The LoRA lab artefacts stay a known, unshipped exception.
- `/archive-roadmap` retires `.planning/name-redaction/` when Kam wants it.

## Resumption Context

Key files to review when picking this up:
- `docs/lab/11-name-redaction.md`
- `.planning/name-redaction/TRACKER.md` (open items)
- `data/people-survey/s6/proof.md` and `live.md` (local only; they hold names)
- `scripts/redact.ts`, `src/lib/redact-people.ts`, `scripts/lib/redactor.ts`

Suggested opening prompt for next session:
> "Name redaction is complete (.planning/name-redaction). Triage the 4 `people_unclassified`
> candidates: run `npm run redact -- --report --wording data/people-survey/triage-next.md`, read
> section 4, add each to config/redact-people.local.json (role + slug, or notPerson), then
> `npm run sync`. Then consider `/archive-roadmap`."
