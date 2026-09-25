---
model: opus
effort: high
rationale: "careful prose editing plus a specified release; the self-check and the guard catch a missed name"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort high` (autopilot applies it automatically).

---

# Session 4 of 6 — Knowledge at source, skills and the `/wrapup` release

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/name-redaction/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 4"; `TRACKER.md` — confirm row 3 is ✅, then mark row 4 🟡.
2. `CLAUDE.md`, and `.claude/skills/build-knowledge/SKILL.md` (step 6 at `:85`, the `knowledge:push` comment at `:97`).
3. `~/_PRJ/cc-star-skills`:
   - `plugins/planning/skills/wrapup/SKILL.md`: the template at `:30-70`, `## Rules` at `:87-92`. Don't rename any section; `archive-roadmap` parses them.
   - The README "## Updating" section (`:284-297`).
4. `data/people-survey/wording-report.md` (local): the approved roles.

**Name hygiene (PLAN §4):** no real name in commits, the summary or `TRACKER.md`. Stage explicit paths.

## Objective

The checked-in knowledge base reads naturally with no names, and the two writers that create prose (`/build-knowledge`, `/wrapup`) are told not to name people.

## Do

1. **`knowledge/**/*.md`:**
   - Start from HEAD's `knowledge/` (the run committed in `119c1ce`), and keep it.
   - Rewrite **by hand, by role**, every file that names a person, so it reads naturally. This is **not** a blind regex; use the approved roles.
   - `npm run redact -- --people-files knowledge/` must report 0 listed names, with every candidate triaged or a false positive.
2. **`.claude/skills/build-knowledge/SKILL.md`:**
   - the rule: never name an individual other than Kam; refer to people by role, falling back to "a colleague"
   - a self-check before step 6: `npm run redact -- --people-files knowledge/` is clean before `knowledge:sync`
   - a line saying the write-path rule is the backstop
   - fix the `knowledge:push` comment
3. **`~/_PRJ/cc-star-skills`:**
   - Add the rule to `/wrapup`'s `## Rules` and its template guidance, **phrased for any user**: "never name an individual other than the user; refer to people by role ('the facilitator', 'a reviewer'), falling back to 'a colleague'".
   - Bump planning to **1.7.0** in `.claude-plugin/marketplace.json` and `plugins/planning/.claude-plugin/plugin.json`.
   - Run `claude plugin validate plugins/planning`, then `claude plugin tag plugins/planning`.
   - Commit `SKILLZ-01: Add the no-names rule to /wrapup (planning v1.7.0)`.
   - Run `git push origin main refs/tags/planning--v1.7.0`, and the same to `GITLAB`. Kam approved this push on 2026-09-22.
4. **`.dockerignore`**: add `knowledge` and `docs`. The image reads knowledge from the DB, and `help_content/` must stay in.
5. **`help_content/*.md`**: if S1's report found a name there, rewrite it by role. It ships on S6's deploy. (S1 found none.)
   **`.planning/hostname-redaction/PLAN.md`** at HEAD: one line lists two colleagues' email addresses as examples. Replace them with fictional ones. This is a forward edit, because gate 1 left the file's history out of S5's scope.
6. **`CLAUDE.md` gotchas:**
   - the gitignored list file and its hard error
   - `people_leaks` blocks while `people_unclassified` warns ("a new name is `unclassified` until approved")
   - `push-db.sh` now runs the guard, so `knowledge:push` is guarded
   - VACUUM goes through better-sqlite3 with `loadVec`, never the CLI
   - `data/given-names.txt`
   - **never point `COPILOT_MODEL` at the fused `star-copilot-4b`**: it was trained on unredacted data
7. `npm run knowledge:push`.

## Boundaries

- No seam or guard changes; S3 made those.
- No history rewrite, and no push to Star's `origin`. `lab/lora/**` is untouched.

## Verification gate

- `npm run redact -- --people-files knowledge/ help_content/ .planning/hostname-redaction/PLAN.md` reports 0 listed names.
- `knowledge:push` exits 0, and `npm run redact:check` exits 0.
- A `git diff` read of the rewritten paragraphs confirms they read naturally. Record it without quoting names.
- **cc-star-skills:**
  - `claude plugin validate` passes.
  - `git ls-remote --tags origin` and `GITLAB` both show `planning--v1.7.0`.
  - `origin/main` and `GITLAB/main` equal HEAD.
- `npx tsc --noEmit && npm run lint` are clean. `--people-files` over the staged files reports 0.
- **Everything is committed.** `git status` shows no tracked changes, which S5 requires.

## Finish

1. Confirm the gate passed.
2. Write the session summary (`wrapup` format, `**Roadmap:** .planning/name-redaction`). `TRACKER.md` row 4 → ✅, plus a log entry. Commit once, staging by path; this commit carries the scrubbed `knowledge/`.
3. Output `prompts/session-5.md` without its frontmatter. Mention `/model opus` and `/effort max`, and that **S5 must be run interactively**.
