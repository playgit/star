@AGENTS.md

# Star — Portfolio Dashboard

Locally-hosted dashboard of everything worked on across `~/_Dev` and `~/_PRJ`. Ingests
`/wrapup`-style session summaries from each project's `.planning/sessions/` into SQLite,
enriches them with value-language copy via a local LLM (LM Studio), serves a dark-first
Next.js UI. Read `README.md` for the full architecture and page map.

## Commands

```bash
npm run dev        # dashboard on http://localhost:3000
npm run ingest     # scan + parse + load DB (deterministic, safe to re-run)
npm run enrich     # LLM pass via LM Studio (resumable; --force / --limit N / --sessions-only)
npm run lint       # eslint
npx tsc --noEmit   # typecheck
```

## Architecture in one breath

`scripts/ingest.ts` (scan/parse) → `data/star.db` (SQLite + contentless FTS5, gitignored,
fully regenerable) → `scripts/enrich.ts` (LM Studio, writes headline/bullets per session,
tagline/overview/category per project) → server components query via `src/lib/queries.ts`.
The session parser is `src/lib/parse-session.ts`; tech extraction is `src/lib/tech.ts`;
scan roots / fork list / sibling groups / LLM endpoint live in `config/portfolio.json`.

## Constraints & gotchas (hard-won — do not rediscover)

- **LM Studio must run on port 1235** (`lms server start --port 1235`). OrbStack owns :1234
  on this machine and answers with 404s that look like a broken LM Studio.
- **Local models are thinking models** (gemma-4-26b-a4b-qat etc.): they spend tokens on
  `reasoning_content` before any content. JSON tasks need `max_tokens ≥ 2000`;
  `/no_think` and `enable_thinking:false` do NOT work; `response_format: json_schema`
  makes the QAT Gemma degenerate into repetition. `scripts/enrich.ts` already handles this
  (fenced-JSON parse + retry at 2× budget) — keep that pattern.
- **Contentless FTS5 tables** reject `DELETE FROM`; use
  `INSERT INTO <t>(<t>) VALUES('delete-all')` (see `rebuildFts` in `src/lib/db.ts`).
- **Never ingest `*.local.md`** session files — they are credentials. The nexusos README
  leads with a live admin JWT; the description extractor in `scripts/ingest.ts` filters
  credential/blob/HTML lines and any change there must keep those filters.
- **Enriched columns are owned by enrich, not ingest** — ingest upserts must never
  overwrite `headline/value_bullets/tagline/overview/category/enriched_at`.
- Data quirk: the lone 2025-02-25 session (it-assets) is a suspected typo for 2026-02-25;
  kept as found, and the overview contribution graph caps at 53 weeks because of it.
- `better-sqlite3` is a native module: it needs `serverExternalPackages` in
  `next.config.ts`, and it does not load under Bun (run DB one-liners with `node -e`).

## Conventions

- Dark-only design; tokens in `src/app/globals.css` (dataviz reference palette — sequential
  blue ramp `--cell-0..4` for graph cells). Text wears ink tokens, never series colors.
- All pages are server components with `export const dynamic = "force-dynamic"`; no client
  JS so far — hover tooltips are CSS-only (`.tip` + `data-tip`), forms are plain GET forms.
- PLUTO alignment (`/Users/kstar/_Pluto/pluto-framework`): frontend already matches the
  mandated stack; SQLite is a deliberate v1 deviation from Postgres 17 + Liquibase.
  Session summaries go to `.planning/sessions/` via `/wrapup`.
