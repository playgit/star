---
kind: project-brief
title: IT Asset Consolidator v2.0.0
project: it-assets
sessions_through: 2026-06-29
generated: 2026-07-28
---

## What it is

IT Asset Consolidator merges dozens of site-level IT asset Excel/CSV files into one unified, deduplicated dataset, then enriches a master asset list with the consolidated data — with full review control, change tracking, and export for re-import (including direct Lansweeper SQL UPDATE output). It is a Python/FastAPI + SQLite backend with a Next.js/React frontend, runnable in Docker or packaged as a standalone Windows desktop app via pywebview + PyInstaller.

## Evolution

Apart from one early session on cleanup-page dedup and UAT workflow fixes, nearly all of the 110 sessions land in an intense sprint from 2026-02-19 to 2026-02-28. That sprint took the product from a multi-step pipeline to a coherent v2: consolidation was promoted into the core pipeline, the 27-page frontend was replaced with a single table-centric workspace (the master table IS the app, with zero backend changes), and repeated Playwright UAT rounds hardened cleanup, matching, review, mapping, and export. Mid-sprint, the non-deterministic v1 matcher was replaced wholesale by the Matching V2 engine, v1 was retired, and the release was rounded out with a contextual help system, save/load configuration profiles and session snapshots, desktop packaging, and a version bump to 2.0.0. After a March polish pass on processing feedback, May 2026 added the Lansweeper-format SQL UPDATE export (released as v2.2.0) and physical column-name mapping; June brought per-tier match exports, export UX affordances, test-suite repairs, and a README section documenting the matching and search algorithms.

## Key decisions

- **Rebuilt matching as the deterministic V2 engine** instead of patching v1, because v1's learning system silently harvested accept/reject decisions and changed behavior between runs ("200 matches one run, 15 the next"); v2 has zero hidden state — same input + config always yields the same output.
- **Replaced the 27-page pipeline with one unified table workspace** rather than incrementally fixing pages, reusing all 70+ existing React Query hooks with no backend changes.
- **Hard filtering over soft scoring for confirmation signals** — groups whose configured signals disagree are excluded entirely, not just scored low, to keep dedup conservative.
- **Desktop packaging via pywebview + PyInstaller** with FastAPI serving the statically-exported Next.js frontend, chosen to eliminate Docker/Node.js on target Windows machines.
- **SQLite backup API for session snapshots** over `shutil.copy2`, because it gives an atomic, consistent copy while the WAL-mode database is being written; similarly, consolidation resolves update the `assets` table directly rather than a separate consolidated table.

## Current state

Mature and stable at v2.2.x. The full pipeline (import → cleanup → matching → review → enrichment → export) works end to end, backed by a fast parallelized test suite. Lansweeper SQL UPDATE export with display-to-physical column mapping is complete and unit-tested; per-tier match exports and their count fixes are done. Recent sessions consistently close with "work is complete", and the matching/search algorithms are now documented in the README.

## Open threads

- Live smoke test of the Lansweeper SQL export against a real SQL Server is still pending — unit tests only assert output shape.
- Path-prefix deployment (`NEXT_PUBLIC_BASE_PATH` behind a reverse proxy) has not been smoke-tested with a non-empty prefix.
- Two pre-existing flaky test failures (`test_get_summary`, `test_discoveries_no_consolidated_table`) remain unaddressed.
- Optional polish: persist the last SQL-export preset in localStorage; support multi-key WHERE clauses in SQL UPDATE export.
