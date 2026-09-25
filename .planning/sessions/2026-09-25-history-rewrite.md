# Session: Name redaction S5 — history rewrite

**Date:** 2026-09-25
**Branch:** main
**Roadmap:** `.planning/name-redaction`

## Summary

Star's git history in gate 1's scope (`knowledge/**`) was rewritten so no commit holds a listed name. The
rewritten history now sits on the internal GitHub Enterprise remote, the box's checkout, a recreated public
GitHub repo and the working repo.
- **The rewrite:** `git filter-repo` ran on a `--no-local` scratch clone. Its callbacks looked up blobs and
  messages that a tsx helper had pushed through the approved four-stage rule (`scripts/lib/redactor.ts`).
  - 10 of 93 in-scope blobs changed (2 name hits, 12 hostname hits), and 5 commit messages changed (hostnames
    only; no message ever held a name).
  - All 66 commits were kept. 44 got new SHAs, and HEAD is now `c46f3d4`. HEAD's tree is byte-identical to
    the old one.
- **The proof** runs over every object in the store. It passed on:
  - the rewritten clone
  - the box (object set identical to the clone's)
  - a fresh GitHub clone
  - the realigned working repo

  The backup mirror and the scratch clones were deleted only after all four passed.

## Changes

- `.planning/name-redaction/TRACKER.md` — row 5 ✅. Open items: gate 3 ticked; the names commit, the box
  clone and the no-early-`origin` rule closed. New: what stays out of reach, including the stale-SHA map for
  pre-S5 logs, and the box leftovers. Session 5 log entry.
- `.planning/name-redaction/PLAN.md` — §3 amended: the message transform (trailers exempt),
  `--prune-empty never`, the proof as built (stage 4 alone on raw text; SHA remap; object-set identity) and the
  GitHub recreate details.
- Git history (not a file): 44 commits rewritten from the first `knowledge/` commit onwards. The internal
  remote was force-pushed with a lease on its old head. The public GitHub repo was deleted and recreated with
  the same settings.
- Local only, gitignored, under `data/people-survey/s5/`:
  - `history.ts`, `prepare.ts`, `proof.ts`: the history walk, the transform and the proof
  - `file_info.py`, `commit.py`: the filter-repo callbacks
  - `box.sh`: the box reset
  - `commit-map.txt`: old → new SHAs
  - `map/`: the precomputed redacted blobs and messages

## Decisions & Rationale

- **Messages get the full rule except inside git trailer lines** (the user's choice). Taken literally, the plan
  would have rewritten `noreply@anthropic.com` in 63 `Co-Authored-By` trailers. People-only would have left 5
  messages naming internal hostnames. The 5 changed messages all sit at or after the first `knowledge/`
  commit, so the exemption changed no extra SHAs.
- **`--prune-empty never --prune-degenerate never`**: a commit that only scrubbed hostnames in `knowledge/`
  would otherwise have gone empty and been dropped, changing the commit count the proof relies on.
- **The out-of-scope check runs stage 4 alone on raw text.** `findLeaks` reports a name inside an email as
  `email`, so on that measure two of gate 1's accepted paths looked name-free. Stage 4 alone (as
  `--people-files` does) reproduces gate 1's list exactly.
- **The box and GitHub are proven by object-set identity.** Git objects are content-addressed, so a store whose
  `--batch-all-objects` set equals the proven clone's holds the same bytes. That is stronger than a word-grep,
  which can never reach 0 over the accepted files.
- **The internal remote's branch protection could not be read** (the GHE API needs a login `gh` doesn't have
  here). A leased push is all-or-nothing, so the push itself was the check, and it was accepted.
- **The GitHub push went over HTTPS**, because this laptop has no GitHub SSH key.

## Remaining Work

- **S6: proof on every surface, eval, docs.** That session runs `docker builder prune -af` then
  `npm run deploy`, which rebuilds the container with the new `.dockerignore`.
- **Out of reach, recorded:**
  - GitHub Enterprise keeps old SHAs until a site admin runs gc.
  - GH Archive and the events API keep old commit messages. None held a name.
  - Every other clone of Star must re-clone.
- **Stale SHAs:** SHAs quoted in pre-S5 session logs, TRACKER.md and PLAN.md are stale for the 44 rewritten
  commits. The map is in `data/people-survey/s5/commit-map.txt`, and TRACKER lists the key ones.
- **Box leftovers:** `~/star-objects.txt` and an empty `~/star-local.patch` in the box's home directory. They
  are harmless.

## Resumption Context

Key files to review when picking this up:
- `.planning/name-redaction/PLAN.md` (§5 Session 6)
- `.planning/name-redaction/TRACKER.md`
- `.planning/name-redaction/prompts/session-6.md`
- `data/people-survey/s5/proof.ts` (local): the history proof, if the history is ever touched again

Suggested opening prompt for next session:
> "Run `/session .planning/name-redaction/` — Session 6: proof on every surface, eval, docs."
