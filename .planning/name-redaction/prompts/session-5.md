---
model: opus
effort: max
rationale: "irreversible and public; the steps are specified and an object-level proof checks them, but a wrong scope or a clobbered box clone is costly"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort max` (autopilot applies it automatically).

---

# Session 5 of 6 — History rewrite (interactive only)

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/name-redaction/`. Read first:
1. `PLAN.md` §1–§4 (§3's history-rewrite rows especially), then §5 "Session 5"; `TRACKER.md` — confirm row 4 is ✅, then mark row 5 🟡. Take **the rewrite scope and the accepted out-of-scope hits** from row 1's notes.
2. `CLAUDE.md` ("Deployment", including the TLS-gateway compose note), `scripts/deploy.sh`, and `src/lib/redact.ts` / `scripts/lib/redactor.ts`.

**This session needs Kam present.**
- If you are running headless (autopilot), check the preconditions only.
- Then mark row 5 ⛔ `Needs decision: run S5 interactively — it force-pushes the internal remote and deletes and recreates the public GitHub repo (go ahead / internal only / not yet)`. Write the summary, commit, and stop.
- Touch no git history.

**Name hygiene (PLAN §4):**
- No real name in commits, the summary or `TRACKER.md`.
- Feed names to any command on stdin, never as arguments, and especially never over ssh.

## Objective

No commit in Star's history holds a listed name within the scope Kam set at gate 1. The internal remote, the box and GitHub carry only the rewritten history.

## Do

1. **Preconditions:**
   - `git status --porcelain` shows no tracked changes.
   - `git stash list` is empty, and there are no tags.
   - Record the old `main` sha and `git ls-remote` for `devserver`, `RUNA` and `origin`.
2. **Backup:** `git clone --mirror . data/people-survey/star-pre-rewrite.git`.
3. **Rewrite a `git clone --no-local . data/people-survey/rewrite`, never the working repo.**
   - Run `git filter-repo --force` with a `--file-info-callback`. It passes each **in-scope** blob through a small tsx helper that applies `redactText` with the people rule (all four stages), and leaves out-of-scope blobs byte-identical.
   - A `--commit-callback` applies the same transform to commit messages.
   - Rename any path that contains a name.
   - Use the approved list, never a hand regex.
4. **Prove it on the rewritten clone:**
   - The commit count is unchanged.
   - `git diff <old HEAD tree> <new HEAD tree> --stat` touches only in-scope (or renamed) paths.
   - `findLeaks` (people + hosts) over every in-scope object from `git cat-file --batch-all-objects` is **0**, and out-of-scope hits equal gate 1's accepted list.
   - No commit message holds a listed name.
   - `lab:redact` and `lab:redact-people` pass against the clone's copies of those files. Run them with the working repo's `tsx`.
5. **Internal remote (GitHub Enterprise; `devserver` and `RUNA` share its URL):**
   - Check branch protection. If it would reject a force-push, mark the row ⛔ `Needs decision`.
   - **Ask Kam.**
   - From the rewritten clone: `git push --force-with-lease=main:<old sha> <url> main`.
6. **The box (`ssh devserver`, `~/_Dev/star`):**
   - Save its local changes as a **patch** (`git diff > ~/star-local.patch`), not a stash.
   - `git fetch && git reset --hard <remote>/main`, then re-apply the patch.
   - Delete `.git/ORIG_HEAD` and `.git/FETCH_HEAD`, then run `git reflog expire --expire=now --all && git gc --prune=now`.
   - Re-run the step-4 proof there, with names on stdin.
   - The site still returns 200.
7. **Public GitHub (`playgit/star`):**
   - **Ask Kam again, immediately before.**
   - Record the repo's description, visibility, topics and homepage.
   - `gh repo delete playgit/star --yes`, then `gh repo create playgit/star` with the same settings.
   - Push the rewritten `main`.
   - A fresh clone from GitHub passes the step-4 proof.
8. **Realign the working repo:**
   - `git fetch data/people-survey/rewrite main` and `git reset --hard FETCH_HEAD`.
   - `git fetch` each remote, so `refs/remotes/*` point at the new history.
   - Delete `ORIG_HEAD` and `FETCH_HEAD`, then run `git reflog expire --expire=now --all && git gc --prune=now`.
   - Re-run the step-4 proof here.
9. **Delete** `data/people-survey/star-pre-rewrite.git` and `data/people-survey/rewrite/`, **only after** steps 5–8 all pass.
10. **`TRACKER.md` open items:**
    - GitHub Enterprise keeps old SHAs until a site admin runs gc.
    - GH Archive and the events API keep old commit messages.
    - Every other clone must re-clone.
    - The commit SHAs quoted in older session logs are now stale.

## Boundaries

- Only the paths in gate 1's scope change content, plus any renamed path.
- No DB work, no rule or list changes, and no `npm run deploy` (that is S6).

## Verification gate

- The step-4 proof passes on:
  - the rewritten clone
  - the box after gc
  - a fresh GitHub clone
  - the realigned working repo
- The internal remote's `main` equals the rewritten head. The site answers 200.
- The mirror is deleted only after all of the above.
- If Kam declines a push, mark the row ⛔ `Needs decision:` and **keep the mirror**.

## Finish

1. Confirm the gate passed.
2. Write the session summary (`wrapup` format, `**Roadmap:** .planning/name-redaction`, counts only). `TRACKER.md` row 5 → ✅, plus a log entry. Commit once, on the rewritten history.
3. Push that commit to the internal remote and to `origin` with a plain push (the rewritten history is already there).
4. Output `prompts/session-6.md` without its frontmatter, and mention `/model opus` and `/effort high`.
