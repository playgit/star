---
model: opus
effort: max
rationale: "the wiring is specified, but the backfill is a lossy, pipeline-wide run that ends by shipping"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort max` (autopilot applies it automatically).

---

# Session 3 of 6 — Seams, backfill, guard, push

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/name-redaction/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 3"; `TRACKER.md` — **confirm row 2 is ✅, meaning Kam approved the wording**. If it is 🟡, stop. Mark row 3 🟡.
2. `CLAUDE.md`, and the precedent run in `.planning/sessions/2026-09-20-redaction-seams-backfill-guard.md`: its two plan gaps and how it tested the guard on a scratch copy.
3. The seams:
   - `scripts/ingest.ts`: `:85-96`, `:131`, `:193/:197`, `branch` at `:172/:203/:350-356`
   - `scripts/knowledge-sync.ts:71,73`
   - `scripts/enrich.ts`: `:123/:142`, `:161/:177`
   - `scripts/atlas.ts`: `:466-485`, `:585/:592`
   - `scripts/extract-graph.ts`: `:154-158`, `:324-343`, `:466`
   - `src/lib/kg/norm.ts`: `:184`, `:216-217`, `:294-300`, `:313-314`, `:338`
4. The guard and the stores:
   - `scripts/redact.ts`: `TARGETS`, `SWEEPABLE` `:466`, `scanDb` `:225`
   - `scripts/sync-data.sh`: `:113-131`, `:360-381`
   - `rebuildFts` in `src/lib/db.ts`
   - `scripts/lib/redactor.ts` and `src/lib/redact-people.ts`, from S2

**Name hygiene (PLAN §4):**
- No real name in commits, the summary or `TRACKER.md`.
- Stage explicit paths; **no `knowledge/` edits and no `/build-knowledge`** (S4 scrubs it). No `git stash`, no push to `origin`.
- Print counts, never names.

## Objective

The DB is clean of every listed name, the write path keeps it clean, the guard blocks a listed name on every push path, and the clean DB is on the box.

## Do, in this order

1. **Environment.** LM Studio answers on :1235 (`/api/v0/models`), and Wanda answers `<endpoint>/models` with the key. Otherwise mark the row ⛔ (environment) and stop before touching anything.
2. **Snapshot before any code changes:** `sqlite3 data/star.db ".backup data/people-survey/pre-backfill.db"`. On it:
   - Run the **baseline eval**: `STAR_DB_PATH=data/people-survey/pre-backfill.db npm run eval -- --label pre-names`. It is offline, because the question vectors are cached.
   - Record `kg_nodes`/`kg_edges` and the maximum node degree.

   From now until step 6, nothing runs `ingest` or `sync` on `data/star.db`.
3. **The seams**, all through `scripts/lib/redactor.ts`:
   - the ingest ×3, now also covering `branch`
   - `knowledge-sync`
   - **`enrich`**: redact its outputs before each UPDATE
   - **`atlas`**: redact the label-prompt input, and the returned label and description before the INSERT
   - **`extract-graph`**: redact the prompt fields, and pass the people rule into `validateExtraction`
   - **`norm.ts`**: `isPrivateName`, `hasPersonalData` and the `dropped[]` redaction take the optional people rule
   - `lab:kg-norm` gains people cases, with fictional names
4. **The guard:**
   - `TARGETS` gains `atlas_clusters.label`/`.description`, `sessions.branch`, and the identifier columns from S1's schema walk minus an explicit allowlist, applying gate 1's rulings.
   - `SWEEPABLE` gains `branch`.
   - `--sweep --apply` calls `rebuildFts`.
   - `--changed-sessions` and `--stale-enriched` use the people rule.
   - `--check` adds the people stage and a **per-name MATCH probe on every FTS5 table**. Skip handles, because FTS lowercases them.
   - `sync-data.sh`'s step-1 block parses `people_unclassified=` and WARNs with context, and still pushes.
   - A missing list is a hard error in every writer, in `check` and in `push-db`.
5. **`config/kg-overrides.json`**: `ban` every role string. Then **capture the re-extract list on the snapshot**:
   - `STAR_DB_PATH=data/people-survey/pre-backfill.db npm run --silent redact -- --changed-sessions`
   - plus every session whose `kg_raw` row holds a people leak

   Save the ids to `data/people-survey/reextract-ids.txt`. The list must be non-empty whenever S2's report showed session hits.
6. **The backfill:**
   ```
   npm run ingest
   npm run redact -- --sweep --apply
   npm run redact -- --stale-enriched --apply && npm run enrich
   npm run knowledge:sync
   npm run embed
   npm run atlas -- --relabel
   npm run graph:extract -- --force --sessions "$(paste -sd, data/people-survey/reextract-ids.txt)"
   rm -f data/kg-embed-cache.sqlite && npm run graph:build -- --report-merges   # read the merges; add splits
   ```
7. **VACUUM** through better-sqlite3 with `loadVec` (a small one-off; **never the `sqlite3` CLI**), then `PRAGMA wal_checkpoint(TRUNCATE)`. Byte-grep `data/star.db` for the listed names, fed on stdin (`grep -a -c -i -F -f -`); it must return 0.
8. `npm run redact:check && npm run push:db`. push-db's guard now includes people.

## Boundaries

- No edits to `knowledge/**` files or the skills, and nothing in `cc-star-skills`; that is S4.
- No `PROMPT_VERSION` bump. Never patch a `kg_raw` quote.
- No `git stash`, and no push to `origin`.

## Verification gate

- `npx tsc --noEmit && npm run lint` are clean. `lab:redact` is 125/125, and `lab:redact-people` and `lab:kg-norm` pass in full.
- **Guard tests on a scratch copy** (`STAR_DB_PATH`); nothing from it ships:
  - An injected listed name makes `redact:check` exit 1 and skips the push.
  - A listed name present only in `sessions_fts` fails the FTS probe.
  - An unlisted name-shaped token gives `people_unclassified > 0` while `check` exits 0.
  - With the list file renamed, `ingest`, `redact:check` and `push-db` each fail loudly, naming the file.
- On `data/star.db`:
  - `redact:check` exits 0.
  - `redact:report` prints `leaks=0` and `people_leaks=0`, and the `people_unclassified` count is recorded.
  - The byte-grep is 0.
- A second `npm run ingest` changes no rows, and `npm run embed -- --plan` prints `pending=0`.
- All `graph:build` self-checks pass. `kg_nodes`/`kg_edges` are within ~2% of the snapshot, and no role string is a node; explain any larger move.
- `push:db` exits 0. `redact -- --people-files` over the staged files reports 0.

## Finish

1. Confirm the gate passed.
2. Write the session summary (`wrapup` format, `**Roadmap:** .planning/name-redaction`, counts only; record the backfill timings and the kg counts). Update `TRACKER.md`:
   - row 3 → ✅, plus a log entry
   - tick the hostname roadmap's owed-VACUUM item in `.planning/hostname-redaction/TRACKER.md`

   Commit once, staging by explicit path.
3. Output `prompts/session-4.md` without its frontmatter, and mention `/model opus` and `/effort high`.
