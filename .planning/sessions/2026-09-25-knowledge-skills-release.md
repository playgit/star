# Session: Name redaction S4 — knowledge at source, skills and the /wrapup release

**Date:** 2026-09-25
**Branch:** main
**Roadmap:** `.planning/name-redaction`

## Summary

Session 4 of the name-redaction roadmap. The checked-in knowledge base had only two lines left that
named people, both in one project brief. They were rewritten by hand using the approved roles, and one
example line in the hostname-redaction PLAN now uses fictional email addresses.
`--people-files` now reports 0 listed names and 0 unclassified candidates over `knowledge/`,
`help_content/` and that PLAN. The two writers that produce prose now carry the rule:

- `/build-knowledge` (repo skill) has the rule, a self-check before the sync, and the backstop note.
- `/wrapup`, in cc-star-skills, has a rule phrased for any user. It shipped as planning **1.7.0**,
  pushed with its tag to both remotes.

Also in this session:
- `.dockerignore` now keeps `knowledge/` and `docs/` out of the build context.
- CLAUDE.md gained the name-redaction architecture paragraph, the new commands and six gotchas.
- `npm run knowledge:push` went through `push-db.sh`'s guard and shipped.

## Changes

- `knowledge/projects/sls-2026.md`: two "Open threads" bullets now name a tester and a stakeholder by
  role instead of by name (p02, p61). The embed step found nothing to re-embed, because the
  knowledge-sync seam had already written the same wording into the DB.
- `.planning/hostname-redaction/PLAN.md:170`: the two colleagues' example addresses are now fictional
  local parts on the same domains. The first choice was itself a listed name, and `--people-files`
  caught it. This is a forward edit, because that file's history is out of S5's scope (gate 1).
- `.claude/skills/build-knowledge/SKILL.md`:
  - The no-names rule and the backstop note, placed under "Ordering".
  - Step 6 is now "Self-check, sync and report": `npm run redact -- --people-files knowledge/` must end
    `0 listed name(s)` before `knowledge:sync`.
  - The `knowledge:push` comment now reads `knowledge:sync && embed && push:db (push:db runs
    redact:check first)`.
- `.dockerignore`: adds `knowledge` and `docs`. `help_content/` stays in; the root `*.md` pattern doesn't
  reach it.
- `CLAUDE.md`:
  - Commands: `--people-files`, `lab:redact-people` and `people:survey`, plus the guard's scope.
  - The architecture paragraph on name redaction.
  - Gotchas:
    - never name anyone but Kam
    - the local list and its hard error
    - `data/given-names.txt`
    - `people_leaks` blocks and `people_unclassified` warns
    - `push-db.sh` runs the guard
    - the VACUUM one-liner through better-sqlite3 with sqlite-vec
  - A warning never to point `COPILOT_MODEL` at the fused `star-copilot-4b`.
- `.planning/name-redaction/TRACKER.md`: row 4 ✅, log entry, open items.
- **cc-star-skills** `b3729b1` (a separate repo):
  - `plugins/planning/skills/wrapup/SKILL.md` has the rule under `## Rules` and a note beside the
    template. Section names are unchanged.
  - The version is 1.6.0 → 1.7.0 in `.claude-plugin/marketplace.json` and
    `plugins/planning/.claude-plugin/plugin.json`.
  - Tag `planning--v1.7.0`. `main` and the tag are on `origin` and `GITLAB`.

## Decisions & Rationale

- **The wrapup rule lives in `## Rules`, and the template has a note.** No section was renamed or added,
  because `/archive-roadmap` parses the section names. `/session` and `/handoff` pick the rule up
  because they reuse wrapup's format.
- **The rule covers the commit message as well as the summary.** Star indexes its own session logs,
  and commits reach the public remote.
- **The skill tells the user about unclassified candidates.** It doesn't just rewrite them, because
  triaging a new word into the list (person or `notPerson`) is Kam's call.
- **The fictional addresses keep their original domains.** Only the local parts named people. With
  the domains unchanged, the example still illustrates the same host cases the rest of that plan discusses.

## Remaining Work

- **S5 (interactive only):** the history rewrite of `knowledge/**`. Kam says yes before the internal
  force-push, and again before the GitHub repo is deleted and recreated.
- **S6:** proof on every surface, the post-names eval, `docs/lab/11-name-redaction.md`, and the deploy
  that ships `.dockerignore` and any `help_content/` change.
- `people_unclassified=4` from S3 is still open (warn only). S6 records it.

## Resumption Context

Key files to review when picking this up:
- `.planning/name-redaction/PLAN.md` §5 "Session 5", plus §3 on the history rewrite's method, scope
  and transform.
- `.planning/name-redaction/prompts/session-5.md`
- `scripts/lib/redactor.ts` (the S5 transform uses the full `redactText`).

Suggested opening prompt for next session:
> "Run /session: name-redaction Session 5, the history rewrite. It is interactive; ask me before each push and before the GitHub delete."
