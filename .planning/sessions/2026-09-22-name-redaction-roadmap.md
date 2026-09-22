# Session: Name redaction — plan and roadmap scaffold

**Date:** 2026-09-22
**Branch:** main
**Roadmap:** `.planning/name-redaction`

## Summary

Planned the purge of individuals' names (everyone except Kam) from everything Star can query, search,
embed, graph or answer from, and scaffolded it as a 6-session `/roadmap` in `.planning/name-redaction/`.
It started in plan mode from `PROMPT.md` and reused the hostname-redaction design (`.planning/hostname-redaction/`,
`docs/lab/10-redaction.md`): a rule in the write path, a sweep of stored data, and a guard before the push.
Kam's decisions were recorded (role-based replacement falling back to "a colleague"; personas and public
figures redacted; an unclassified candidate warns and a listed name blocks; `knowledge/` scrubbed at
source *and* its git history rewritten). A design review on 2026-09-22 then found 13 more issues, and
each was placed in a session. The most important are the `knowledge:push` guard bypass, free-page
residue in `star.db` that `.backup` ships, the FTS sweep gap, and Star indexing its own session logs
into a public repo. No code, data or `knowledge/` file was changed. No names appear in any committed
file: `PROMPT.md`'s examples were replaced with `<Name>` / `<XX>`.

## Changes

- `.planning/name-redaction/PROMPT.md` — the original brief, kept as the record of the ask, with its example names replaced by placeholders.
- `.planning/name-redaction/PLAN.md` — the authoritative plan: context and facts verified at HEAD `22ed5ec` (the seams, the writers that don't redact, guard gaps, the git remotes, the box), the target architecture (a gitignored `config/redact-people.local.json` list, the pure `src/lib/redact-people.ts` engine as stage 4 of `redactText`, the `scripts/lib/redactor.ts` loader, the new seams in enrich/atlas/extract-graph/norm, the guard in `sync-data.sh` and `push-db.sh`), the decision table (§3) and the 6 sessions, each with its Runtime profile.
- `.planning/name-redaction/TRACKER.md` — the status board (all ⬜), 3 human gates, and the open items (the uncommitted `knowledge/` run, nothing pushed to `origin` before S5, the LoRA exception, what S5 can't recall).
- `.planning/name-redaction/prompts/session-1.md` … `session-6.md` — the kickoff prompts: S1 discovery survey, S2 engine + lab + wording report, S3 seams + backfill + guard + VACUUM + push, S4 knowledge at source + skills + planning 1.7.0 `/wrapup` release, S5 history rewrite (interactive only), S6 proof + eval + docs.

## Decisions & Rationale

- **The list is gitignored (`config/redact-people.local.json`), and every loader throws when it is missing.** A committed list would itself publish the names. The same goes for the given-name dictionary (`data/given-names.txt`, SSA data).
- **Session `.md` sources in other repos are left alone.** PROMPT.md said "clean too", but Kam's later decision narrowed it: Star keeps names off wherever it writes, and `/wrapup` (planning 1.7.0) writes new summaries clean at the source.
- **There is no `PROMPT_VERSION` bump.** The re-extraction is targeted (`--changed-sessions` captured on the *pre-backfill* snapshot, plus any `kg_raw` rows with a people leak), which avoids a 2¼ h re-run.
- **Role strings are `ban`ned in `kg-overrides.json`.** Without that, "a colleague" becomes one graph hub joining different people.
- **`VACUUM` runs through better-sqlite3 + `loadVec` before the push.** Free pages keep redacted text (verified with hostnames), and this also closes hostname-redaction's owed VACUUM.
- **The public GitHub repo is deleted and recreated, not force-pushed.** It has 0 forks and 0 PRs, so nothing is lost and the old objects really go. The rewrite runs `git filter-repo` on a `--no-local` clone, never in the working repo.
- **The eval rule was fixed in advance.** S6 passes when no paired interval for hybrid / hybrid+graph (recall@5, recall@10, MRR) against `pre-names` lies entirely below 0.
- **The plan has 6 sessions, not the draft's 4 (Kam).** S3 keeps snapshot, seams, backfill and guard together. The history rewrite is split from proof and eval, so an eval failure can't hold up the public-history fix.

## Remaining Work

- **The uncommitted `/build-knowledge` run in `knowledge/` (20 modified files, plus the new `projects/star.md` and `themes/measurement-and-evaluation.md`) contains names. It was deliberately NOT committed here.** It stays unstaged until S4 scrubs it. Stage explicit paths only, and never `git stash`.
- Push nothing to `origin` before S5.
- Next is Session 1, the discovery survey. It needs Wanda (VPN) for the LLM net and ends on human gate 1: Kam approves the list, the identifier rulings and the history-rewrite scope.

## Resumption Context

Key files to review when picking this up:
- `.planning/name-redaction/PLAN.md`
- `.planning/name-redaction/TRACKER.md`
- `.planning/name-redaction/prompts/session-1.md`
- `src/lib/redact.ts`, `scripts/redact.ts`, `scripts/sync-data.sh`, `scripts/push-db.sh`

Suggested opening prompt for next session:
> "Run /session for .planning/name-redaction — Session 1, the discovery survey. Wanda is reachable. Remember: knowledge/ stays unstaged and no real names go in any committed file."
