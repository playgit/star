# Session: Write proper CLAUDE.md project guidance

**Date:** 2026-07-04
**Branch:** main

## Summary

Replaced the scaffold-default CLAUDE.md (which only included AGENTS.md's generic Next.js warning) with real project guidance for future agent sessions: what the app is, the command set, a one-breath architecture map, and — most importantly — the hard-won constraints from the build session so they are never rediscovered (LM Studio on port 1235 because OrbStack squats :1234, thinking-model token-budget behavior and the JSON parsing pattern in `scripts/enrich.ts`, contentless-FTS5 `'delete-all'` semantics, the credential-filtering rules in the ingest description extractor, ingest/enrich column ownership, the 2025-02-25 date-typo quirk, and better-sqlite3's native-module constraints). Also documented the dark-only design-token conventions, the server-component/no-client-JS approach, and the PLUTO alignment position. The `@AGENTS.md` include was kept.

## Changes

- `CLAUDE.md` — replaced bare `@AGENTS.md` include with full project guidance (commands, architecture, gotchas, conventions)

## Decisions & Rationale

- Kept CLAUDE.md focused on agent-operational knowledge (gotchas, ownership rules, conventions) and pointed to `README.md` for full architecture → avoids drift between two overlapping documents.

## Remaining Work

Same as previous session (`2026-07-04-build-portfolio-dashboard.md`): semantic search via the nomic embedding model, deeper per-project portfolio pages, milestone/roadmap ingestion, eventual Postgres port. Plus: user should remove the live admin JWT from `~/_Dev/nexusos/README.md`.

## Resumption Context

Key files to review when picking this up:
- `CLAUDE.md` — now the canonical agent onboarding for this repo
- `.planning/sessions/2026-07-04-build-portfolio-dashboard.md` — the full v1 build record

Suggested opening prompt for next session:
> "In ~/_PRJ/star, read CLAUDE.md, then let's add semantic search using the nomic embedding model in LM Studio alongside the existing FTS5 search."
