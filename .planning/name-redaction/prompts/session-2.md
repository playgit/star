---
model: fable
effort: max
rationale: "an over-broad match (Will, May, Mark) silently rewrites 1,100+ records; the lab cases and Kam's reading are the only guards"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model fable` and `/effort max` (autopilot applies it automatically).

---

# Session 2 of 6 — The engine, the lab and the wording report (human gate 2: the wording)

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/name-redaction/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 2"; `TRACKER.md` — **confirm row 1 is ✅, meaning Kam approved the list**. If it is 🟡, stop. Mark row 2 🟡.
2. `CLAUDE.md`. Then the code you build on:
   - `src/lib/redact.ts`: `redactText` `:495`, `findLeaks` `:526`, `RedactOptions` `:350-357`.
   - `scripts/redact.ts`: the modes, `TARGETS` `:105-114`, the `--report` machine lines.
   - `scripts/lab/redact-check.ts`: the `Case[]` shape you copy.
   - `scripts/push-db.sh`.
   - `config/redact-people.local.json`: the approved list, local only.

**Name hygiene (PLAN §4):**
- No real name in any committed file, the summary, `TRACKER.md` or a commit message.
- Stage explicit paths. No `knowledge/` edits and no `/build-knowledge` (S4 scrubs it). No `git stash`.

## Objective

A reviewable people rule, plus a dry-run report of its wording that Kam can approve. **No data is written, and `npm run sync` behaves exactly as before.**

## Do

1. **`src/lib/redact-people.ts`** (pure; the list is passed in):
   - `compilePeople(list)` throws when a role or slug contains a listed name, when entries overlap, or when a `keep` spelling collides with a listed name.
   - `redactPeople(s, rule)`, `findPeopleLeaks(s, rule)` and `findPersonCandidates(s, rule, dict?)`.
   - Matching:
     - longest match first, with word boundaries
     - names case-insensitive, **handles case-sensitive**
     - `wordGuard` names only when capitalised, and never in a calendar or verb context
   - Grammar:
     - possessive → the role's possessive
     - a match at the start of a sentence or line is capitalised
     - identifiers, paths and @handles use the slug
     - the output is JSON-safe
2. **`src/lib/redact.ts`**:
   - add `RedactOptions.people`
   - make people **stage 4** of `redactText` (emails → hosts → IPs → people)
   - report people leaks from `findLeaks`

   Without `people`, the output is byte-identical.
3. **`scripts/lib/redactor.ts`**:
   - Load the list once, plus `data/given-names.txt`. If the dictionary is missing, the detector warns that its dictionary net is off.
   - Export bound `redact()`, `leaks()`, `candidates()` and the rule.
   - **Throw if the list is missing.** The error names the file, says it is gitignored and local, and says how to restore it.
4. **`scripts/lab/redact-people-check.ts`** → `npm run lab:redact-people`, **fictional names only**. Cover:
   - possessives, sentence start, full name before first name, name lists
   - identifiers and paths, `@handle`, a name inside JSON `changes`
   - handles against the Tailwind `lg:` and prose "lg"
   - Will, Mark, May, Grace, Hope and Bill ("May 2026", "Will run", "Mark as done")
   - Kam kept in every spelling
   - emails before people
   - every `compilePeople` refusal
   - **idempotence** over every case, and `findLeaks(redactText(s)).length === 0`
5. **`scripts/lab/redact-check.ts:185-186`**: replace the real-looking first-name fixture and the personal-looking gmail fixture with fictional ones. It must stay **125/125**.
6. **`scripts/redact.ts`**:
   - `--report` gains a people section: per name × column, with before/after prose samples. It covers every current `TARGETS` column plus `atlas_clusters` and `sessions.branch`, `knowledge/`, and the on-disk sources.
   - It also gains a role-collision list.
   - New machine lines `people_leaks=<n>` and `people_unclassified=<n>` go **after** `leaks=` / `unclassified=`, whose meaning does not change.
   - Add **`--people-files <path…>`** (files and directories): listed names plus the detector, exiting non-zero on a listed name.
7. **`scripts/push-db.sh`**: run `STAR_DB_PATH="$SNAP" npm run --silent redact:check` on the snapshot before the rsync, and exit 1 with a clear message on a leak.
   - It is **hostname-only for now**. That closes the `knowledge:push` bypass (`package.json:15`) without blocking on people.
8. **Dry run**: write the wording report over the whole DB, `knowledge/` and the sources to `data/people-survey/wording-report.md`. Print counts only.

## Boundaries

- No seam changes (`ingest`, `knowledge-sync`, `enrich`, `atlas`, `extract-graph`, `norm.ts`), and no `sync-data.sh` change.
- `redact:check` keeps its hostname-only verdict.
- No DB or `knowledge/` writes. No push anywhere except the unchanged behaviour of `push-db`.

## Verification gate

- `npm run lab:redact-people` passes in full. `npm run lab:redact` is 125/125, and `npm run lab:kg-norm` passes.
- `compilePeople` accepts the approved list (the report runs).
- The wording report exists, and every listed entry has before/after samples or "0 occurrences". `people_unclassified=<n>` is printed.
- `npm run redact:check` exits with the same code as before S2. `data/star.db`'s md5 is unchanged, and so is `git diff --stat -- knowledge/`.
- **push-db's guard:** on a scratch copy with an injected *hostname*, the check block exits 1. Nothing ships: run the block alone, or stub the rsync.
- `npx tsc --noEmit && npm run lint` are clean.
- `npm run redact -- --people-files $(git diff --cached --name-only)` reports 0.
- **Human gate 2:** Kam reads the before/after prose and approves the wording.

## Finish

1. Confirm the automated lines passed, then **walk Kam through the wording report and stop for approval**. Apply any role or wording changes he asks for, and re-run the report.
2. Write the session summary (`wrapup` format, `**Roadmap:** .planning/name-redaction`, counts only). Commit once, staging by path.
3. `TRACKER.md` row 2 → ✅ **only once Kam has approved**, recording what he changed.
   - Otherwise leave the row 🟡 "report produced, awaiting Kam's approval" and **stop**.
   - An unattended run always stops here.
4. Once approved, output `prompts/session-3.md` without its frontmatter, and mention `/model opus` and `/effort max`.
