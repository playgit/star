# Session: Archived session logs stay in — move-aware ingest, prune guard, restore

**Date:** 2026-10-09
**Branch:** main

## Summary

Found and fixed a silent data-loss bug. `/archive-roadmap` `git mv`s a finished roadmap's logs to
`.planning/archive/<roadmap>/sessions/`. Ingest read only `.planning/sessions/` and then pruned every row
whose file had gone, so each archive deleted those sessions. The delete cascaded to `kg_raw`, and the embed
reconcile then dropped their chunks. 305 sessions were lost: sls-2026 194, action-tracker 50, gx10-platform
43 and gx10-meet 18. The same walk also skipped symlinked projects, so the gx10 repos (moved to `~/gx10/` on
5 Oct and linked back into `~/_Dev`) had been unscanned since. The fix lives in a new shared walk,
`scripts/lib/session-files.ts`, used by ingest, redact, people-survey, the eval and the new restore script.
It reads live and archived logs and follows symlinked projects. Before the upserts, `planMoves` re-points a
moved log's row, so its id, enrichment, chunks and `kg_raw` stay with it. The prune is now a hold-all guard:
a row whose file is gone is deleted only by `npm run ingest -- --prune`. Otherwise it is kept, listed, counted
in `meta.prune_held` and warned about by `npm run sync`. For the recovery, `scripts/restore-sessions.ts` put
back 203 rows from the 30 Sept `/export` snapshot (`~/Downloads/star-2026-09-30.sqlite`), under their original
ids, with headlines, bullets and `kg_raw`. A `.backup` (`data/star.pre-restore-2026-10-09.db`) was taken first.
The 102 the snapshot didn't hold were re-ingested, then re-enriched and re-extracted by two `npm run sync`
runs, and both runs pushed to the devserver. The DB now holds 1,440 sessions (1,373 wrapup + 67 git), 305 of
them at archive paths. It has 0 unenriched, 0 held, a `kg_raw` row for every session and 7,480 vectors.
Verified at wrapup:
- `npx tsc --noEmit` and eslint on the changed files are clean.
- `npm run lab:session-moves` passes 40/40.
- A read-only restore check against the live DB and the snapshot confirmed four things. The 203 restored rows
  equal the export in every text and enrichment column. Their `kg_raw` is unchanged. Each affected project's
  rows equal its logs on disk. No row points at a missing file.
- `npm run eval -- --no-save` resolves all 45 questions with no warnings. Eight expected sessions (q35, q44) now
  live at archive paths. Hybrid scores hit@5 0.98, recall@5 0.82, recall@10 0.91, MRR 0.87.

## Changes

- `scripts/lib/session-files.ts` — new. The one walk every script that reads the sources shares (scripts only; `src/` never imports it). It provides:
  - `projectDirs` / `chooseProjectDirs`: symlinked projects are followed. A link resolving to another project is an alias and is skipped (`open-translate` → `sovereign-translate`). Links to a skipped entry, or to a scan root or above one, are left out. Broken links are reported `unreachable`, and missing roots are reported.
  - `sessionFiles`: live logs plus `.planning/archive/*/sessions/*.md` only (never DIGEST/PLAN/TRACKER/prompts or loose archive files; never `*.local.md` or dot-files). Byte-identical archived copies are skipped, and two different logs with one name are warned about.
  - `canonicalSessionPath` and `sessionFingerprint` (sha256 of the stored ingest-owned columns, `tech` excluded).
  - `planMoves`: a unique "same text" fingerprint match first, then "file gone" when the name is unique. Anything ambiguous is reported, never guessed, and it asserts that no two moves collide on the UNIQUE `file_path`.
- `scripts/ingest.ts` — walks through `projectDirs` / `sessionFiles` and exits 1 before writing if a scan root is missing. `planMoves` is applied inside each project's transaction before the upserts. `readUnder` tracks the logs read per slug so a slug in two roots (open-webui) can't swap rows back and forth. Without `--prune`, vanished rows are held and grouped per project with a reason ("file gone", "project in skipEntries", "folder missing"), and `meta.prune_held` is written on every run. The new summary line is `session logs read: L live + A archived; … (N new, M moved); P pruned[, H HELD]`. `textCols()` is shared between the upsert and the fingerprint.
- `scripts/restore-sessions.ts` — new, `npm run restore:sessions -- --from <snapshot> [--apply]`, a dry run by default. It copies session rows that a snapshot holds and the DB lost back under their original ids (a fresh id if one is taken), at the path where the log now sits on disk, with `kg_raw`. Headlines and bullets go back through the redactor, as enrich writes them. Only logs still on disk come back. It refuses `--from` pointing at the target DB, rebuilds FTS and leaves chunks to `embed`.
- `scripts/lab/session-moves-check.ts` — new, `npm run lab:session-moves`. 40 offline cases (no DB) cover:
  - `planMoves`: archive, move-then-edit, name reuse, unarchive, root moves, alias paths, ambiguity, a path held by another project's row.
  - The fingerprint and `canonicalSessionPath`.
  - `chooseProjectDirs` on made-up links, and the real walk over a temp dir of real symlinks.
- `scripts/lib/eval-set.ts` — `sessionFileIndex` also resolves an archived log under the path it was written at (`canonicalSessionPath`). An exact path wins, and a written-at path that two rows claim resolves to neither, so archiving never breaks a question.
- `scripts/redact.ts` — the on-disk source survey uses the shared walk, so it now covers archived logs and symlinked projects. Its private `PortfolioConfig` copy is gone.
- `scripts/people-survey.ts` — `sourceDocs` uses the shared walk. An archived log's identifier includes its archive folder, because that folder name lands in `sessions.file_path`.
- `scripts/sync-data.sh` — drops the `find`-based `disk_count` and `SCAN_ROOTS`, which could never mirror symlinks, aliases or skipEntries; ingest's summary line is the disk count now. Reads `meta.prune_held` after ingest and turns a non-zero value into a WARN plus a closing nudge.
- `package.json` — `restore:sessions` and `lab:session-moves` scripts.
- `src/lib/db.ts` — schema comment: `source = 'wrapup'` covers archived logs too.
- `src/lib/kg/schema.ts` — `kg_raw` comment: deleting a session cascades to it, which is why ingest prunes only with `--prune`.
- `CLAUDE.md` changes:
  - The intro and the ingest line mention archived logs.
  - New `restore:sessions` and `lab:session-moves` commands.
  - The disk↔DB drift gotcha is rewritten around ingest's summary line.
  - A new gotcha, "Archived roadmaps stay in, and a moved log keeps its row", covers the incident, `planMoves`, the hold-all guard, symlinks and aliases, the roadmap folder name now sitting in a guarded column, and never running `/build-knowledge` while sessions are missing.
  - Held rows join the redaction-sweep exception, and the `skipEntries` value is corrected.
- `README.md` — archived logs in the intro and "How it works". The re-run paragraph now covers moves, held rows and `--prune`, the drift check uses ingest's summary line, and there are restore instructions.
- `.planning/sessions/2026-10-09-archived-sessions-restore.md` — new: this log.

## Decisions & Rationale

- **Fix it in ingest's walk, not in `/archive-roadmap`.** Archiving is a legitimate move, and so are root moves and unarchiving. Ingest has to treat a move as a move. A plugin change could neither repair the history already lost nor cover the other kinds of move.
- **Match a move on a fingerprint of the stored ingest-owned columns, not on (title, date).** Titles and dates repeat within a project, and a byte-identical `git mv` parses to identical columns, so the fingerprint is exact. The "file gone, name unique" fallback catches a log moved and then edited. `tech` is left out because it is derived and the tech map changes.
- **Plan the moves before any upsert, over all of a project's files.** Otherwise a new log written at an archived log's old path (name reuse) could take the archived log's row.
- **Hold, don't prune.** Deleting a session row destroys costly state: enrichment, chunks, and `kg_raw` through the cascade. A vanished file should be a decision (`--prune`), not a side effect, and held rows keep counting everywhere until it is made.
- **A missing scan root aborts ingest before any write.** An unmounted volume would otherwise make every session under it look deleted.
- **Restore from the snapshot rather than re-enrich all 305.** It keeps the original headlines, bullets and `kg_raw` under the original ids, which the eval's `expect.sessions` refer to, and spares about 200 LLM enrich and extract calls. Only logs still on disk come back, so a deliberate deletion stays deleted, and restored text goes back through the people rule.
- **Restore before any ingest sees the moved logs.** Such an ingest adds them as new, unenriched rows, which the restore then counts as already present. That ordering is documented in the script and in CLAUDE.md.
- **Read only `sessions/` inside each archive folder.** Archive folders also hold DIGEST/PLAN/TRACKER/prompts and loose specs, and none of them is a log.
- **Drop sync's `find` disk count.** It could never apply ingest's rules (symlinks, aliases, skipEntries), so it would have reported false drift. Ingest's own summary line comes from the same walk it ingests with.

## Remaining Work

1. **Run `/build-knowledge`, then `npm run knowledge:push`.** The last sync flagged 10 of 37 briefs stale (sls-2026, marvin-base, RISE-interactive, action-tracker, gx10-platform and 5 more). sls-2026 comes first. It archived its first roadmap on 2026-09-12, and its brief was last rebuilt on 2026-09-22, so that brief was probably written while some of its sessions were missing from the DB. It is safe to rebuild now that the history is back.
2. **Triage the redaction advisories from the last sync.** It found 22 unclassified name-shaped candidates, which are NOT redacted: run `npm run redact -- --report --no-files --wording data/people-survey/wording-report.md`, then list each real person with a role and slug, or add the word to `notPerson`. It also found 15 unclassified domains (`npm run redact:report`).
3. `npm run sync` to ingest the 4 cc-star-skills logs written after the last sync (and this log). They are the only disk↔DB difference the restore check found.
4. Once satisfied, delete `data/star.pre-restore-2026-10-09.db` and its `-shm`/`-wal` (138 MB, gitignored). Keep `~/Downloads/star-2026-09-30.sqlite` until then.
5. No `npm run deploy` is needed. The changes are scripts (excluded from the image) plus comments in `src/`, and the restored data already went out with `push:db`.

## Resumption Context

Key files to review when picking this up:
- `scripts/lib/session-files.ts`
- `scripts/ingest.ts`
- `scripts/restore-sessions.ts`
- `scripts/lab/session-moves-check.ts`
- `scripts/sync-data.sh`
- `CLAUDE.md`, the gotcha "Archived roadmaps stay in, and a moved log keeps its row"

Suggested opening prompt for next session:
> "Star's archived-sessions fix is in: move-aware ingest, the hold-all prune guard and restore:sessions
> (see .planning/sessions/2026-10-09-archived-sessions-restore.md). Run npm run sync first, then
> /build-knowledge for the stale briefs, sls-2026 first because its 2026-09-22 brief was likely built
> while its archived sessions were missing. Finish with npm run knowledge:push. Then triage the 22
> unclassified name candidates the last sync reported."
