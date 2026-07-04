# Session: Build Star Portfolio Dashboard v1 (ingest + LLM enrichment + UI)

**Date:** 2026-07-04
**Branch:** main

## Summary

Built the entire Star portfolio dashboard from an empty repo in one session. Explored `~/_Dev` (68 projects) and `~/_PRJ` (17 projects) to inventory 529 session markdown files across 36 `.planning/sessions/` folders, characterized the `/wrapup` file format (~98% uniform), and read the PLUTO framework standards. Scaffolded Next.js 16.2 / React 19.2 / TypeScript / Tailwind 4, built a deterministic ingest pipeline (526 real sessions + 83 projects into SQLite with FTS5; 3 `*.local.md` credential files correctly excluded), an LM Studio enrichment pass (google/gemma-4-26b-a4b-qat on port 1235, 4-way concurrent, resumable) that wrote value-language headlines + delivered-bullets for all 526 sessions and tagline/overview/category for all 83 projects, and a dark-first dashboard UI (contribution graph with click-to-day drill-down, stat tiles, searchable project grid, project/session/day detail pages, FTS search with highlighted snippets, tech rankings). Verified every page in the browser via Playwright.

## Changes

- `package.json`, `package-lock.json`, `tsconfig.json`, `next.config.ts` (serverExternalPackages for better-sqlite3), `postcss.config.mjs`, `eslint.config.mjs`, `.gitignore` (ignores `data/`), `AGENTS.md`, `CLAUDE.md`, `public/` — Next.js scaffold + config
- `README.md` — full documentation: stack, usage, pipeline internals, page map, data caveats
- `config/portfolio.json` — scan roots, fork list, sibling groups (summit≈pluto-summit-staging etc.), LM Studio endpoint (port 1235 — OrbStack owns 1234) and model
- `src/lib/db.ts` — SQLite schema (projects, sessions, contentless FTS5 tables, meta) + `rebuildFts` (uses FTS5 `'delete-all'` command; plain `DELETE FROM` fails on contentless tables)
- `src/lib/parse-session.ts` — parser for the /wrapup format (H1 title, bold Date/Branch/Commit lines, `##` sections, `path — description` change bullets) with fallback for hand-written outliers
- `src/lib/tech.ts` — tech extraction: extension map + ~50-entry keyword dictionary + manifest-based detection (package.json/pyproject/go.mod/Dockerfile)
- `src/lib/queries.ts` — all app queries: stats, daily counts, project filters, FTS search (`snippet(…, -1, …)` for auto-column highlight), tech stats, weekly sparkline activity
- `scripts/ingest.ts` — scan → parse → upsert → prune → FTS rebuild; README/CLAUDE.md description mining with credential/blob/HTML/bold-line filters (nexusos README leads with a live admin JWT that must never surface)
- `scripts/enrich.ts` — LM Studio enrichment: 4-way worker pool, fenced-JSON parsing, retry at 2× token budget (thinking models burn budget on `reasoning_content`; `max_tokens` ≥2000 required), `--sessions-only/--projects-only/--limit/--force` flags
- `src/app/layout.tsx`, `src/app/globals.css` — nav shell + dark-first design tokens (dataviz reference palette, sequential blue ramp for graph cells, CSS-only tooltips)
- `src/app/page.tsx` — overview: stat tiles, contribution graph (capped at 53 weeks), top projects, latest work
- `src/app/projects/page.tsx`, `src/app/projects/[slug]/page.tsx`, `src/app/sessions/[id]/page.tsx`, `src/app/day/[date]/page.tsx`, `src/app/search/page.tsx`, `src/app/tech/page.tsx` — all drill-down pages
- `src/components/ContributionGraph.tsx`, `Sparkline.tsx`, `ui.tsx`, `cards.tsx` — visual components

## Decisions & Rationale

- **SQLite over PLUTO-mandated PostgreSQL** → the DB is fully regenerable derived data and the user explicitly deferred the tech-stack decision; frontend is already on PLUTO's exact line (Next 16/React 19/Tailwind) so later PLUTO-ization is contained to the data layer.
- **Deterministic parsing first, LLM only for voice** → the /wrapup format is ~98% uniform, so structure comes from the parser; the LLM adds headlines/taglines only. Cheap to re-run, robust to model quirks.
- **gemma-4-26b-a4b-qat over qwen3.6-27b** → MoE is ~3.5s/call at concurrency 4; qwen ignored `/no_think` and burned budgets on reasoning. `response_format: json_schema` rejected — makes the QAT model degenerate into repetition.
- **Overview graph capped at last 53 weeks** → a lone (likely mistyped) 2025-02-25 session otherwise stretches the axis with a year of dead space; data kept as found.
- **Session files with `.local.md` suffix skipped** → they are credential notes, not session logs.

## Remaining Work

- User-floated next steps, none started: semantic search using the already-installed `text-embedding-nomic-embed-text-v1.5`; per-project exportable "deeper portfolio" pages; ingesting `.planning/milestones` + `PLAN.md`/`TRACKER.md` for a version timeline; eventual Postgres/Liquibase port.
- Advise user to remove the live admin JWT from `~/_Dev/nexusos/README.md` (the ingester filters it, but it's still in that file).
- LM Studio must be running (`lms server start --port 1235`) for `npm run enrich`; the dashboard itself works without it.

## Resumption Context

Key files to review when picking this up:
- `README.md` — complete current documentation
- `scripts/ingest.ts` + `scripts/enrich.ts` — the two-step data pipeline
- `src/lib/queries.ts` — where any new page/feature gets its data
- `config/portfolio.json` — roots, groups, forks, LM Studio settings

Suggested opening prompt for next session:
> "In ~/_PRJ/star (the portfolio dashboard — see README.md and .planning/sessions/2026-07-04-build-portfolio-dashboard.md), let's add semantic search using the nomic embedding model in LM Studio alongside the existing FTS5 search."
