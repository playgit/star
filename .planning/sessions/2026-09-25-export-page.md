# Session: Unlisted /export page (zip + full SQLite download)

**Date:** 2026-09-25
**Branch:** main

## Summary

Added a "download all my data" page at `/export`, deliberately unlisted (no `NAV` entry, not linked,
`robots: noindex`). It offers two downloads. The first is a readable `.zip` built in memory with `fflate`:
one Markdown file per session log (rebuilt from its DB row in the `/wrapup` shape, plus the enriched
headline and value bullets), per project and per knowledge doc, every row of sessions, projects,
knowledge and meta as JSON under `data/`, and a README. The second is the full `star.db` as a
consistent, compacted `.sqlite` snapshot. Both read only the DB, so the export is exactly as redacted
as the dashboard (hostnames, emails, IPs and people's names were already replaced at the write path).

## Changes

- `src/lib/export.ts` (new): `buildExportZip`, `getExportSummary`, `exportStamp`, and the
  `sessionMarkdown` / `projectMarkdown` / `knowledgeMarkdown` renderers. Frontmatter values are
  JSON-quoted (valid YAML). Path segments go through `safe()`, and a duplicate session filename
  gets `-<id>` appended. Knowledge docs that already carry frontmatter are passed through as they are.
- `src/app/api/export/zip/route.ts` (new): streams the zip (`Cache-Control: no-store`).
- `src/app/api/export/db/route.ts` (new): runs `getDb().backup()` to `os.tmpdir()`, opens the copy,
  `loadVec` (refuses if it fails), `VACUUM`, sets `journal_mode = DELETE`, streams the file and deletes
  the temp file when the stream closes.
- `src/app/export/page.tsx` (new): a server page with two `DownloadCard`s showing counts, the date
  range, the last ingest time and the DB size.
- `package.json` / `package-lock.json`: added `fflate ^0.8.3`. The lockfile still holds all 31
  `@emnapi` entries, so the macOS lockfile hazard did not trigger.
- `CLAUDE.md`: a gotcha entry for `/export`. It is unlisted on purpose, the order of the snapshot
  steps matters, and restoring means copying the file over `data/star.db` and then `push:db`, with no
  in-app import.
- `README.md`: `/export` added to the page map.

## Decisions & Rationale

- **Rebuild session Markdown from the DB, not from the `.md` sources.** The devserver has no
  `.planning/sessions/` files. The DB copy is also the redacted one, while the `.md` sources keep real
  hostnames.
- **VACUUM the snapshot, with sqlite-vec loaded.** Redaction rewrote rows, and `secure_delete` is off,
  so free pages can still hold pre-redaction text. The copy is VACUUMed through better-sqlite3 because
  the `sqlite3` CLI has no vec0 module. If `loadVec` fails, the route returns a 500 and never ships an
  un-VACUUMed copy.
- **Unlisted rather than auth-gated.** This matches how Kam uses the dashboard (a personal tool on the
  internal gateway). The page is reached by URL.
- **`fflate` in memory, not a streaming zip.** The readable archive is a few MB, so `zipSync` keeps the
  route simple.

## Remaining Work

- Not yet deployed. Run `npm run deploy` to put `/export` on the devserver, then try both downloads
  through the gateway (`kampoc.gsq.internal:3050/export`).
- Check that the DB route's VACUUM works inside the container. `os.tmpdir()` must be writable, and the
  traced sqlite-vec package must load.
- Optional: run `npm run redact:check` against a downloaded `.sqlite` (via `STAR_DB_PATH`) to confirm
  the snapshot passes the guard.

## Resumption Context

Key files to review when picking this up:
- `src/lib/export.ts`
- `src/app/api/export/db/route.ts`
- `src/app/api/export/zip/route.ts`
- `src/app/export/page.tsx`

Suggested opening prompt for next session:
> "Deploy the new unlisted /export page (`npm run deploy`), then verify the zip and the .sqlite
> downloads on the devserver: the VACUUM with sqlite-vec loads in the container, and the downloaded DB
> passes `STAR_DB_PATH=<file> npm run redact:check`."
