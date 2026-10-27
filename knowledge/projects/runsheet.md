---
kind: project-brief
title: Runsheet
project: runsheet
sessions_through: 2026-10-12
generated: 2026-10-27
---

## What it is

Runsheet replaces an event's emailed Excel run-of-show with one shared, live page: a timeline per day, a column per workstream, Markdown cells with a status, comments, history and a highlight of what changed since your last visit. It serves event Owners, the suppliers who own columns, and facilitators. It runs as a React app and a Hono Worker on Cloudflare's Workers Free plan, with D1, KV and R2.

## Evolution

Runsheet was built on 25 September 2026 as a nine-session MVP roadmap, much of it run headless, from a build plan and a prototype whose timing rules it ported. Scaffolded from ma-crm, whose TOTP sign-in it reused, it gained a grid, cell editing with conflicts, row timing, comments, invitations, sign-off, day locking, paste-from-Excel import and launch work (CI, accessibility, R2 backups, a runbook), deploying to production every session. A pre-demo bug sweep that day found the biggest risk was cost, and fixed the bugs a demo would likely hit. After a UX pass, a three-session roadmap on 30 September added attachments, export to Markdown, Word and PDF, and backup and restore. October added a grid-shaped PDF for facilitators and a Documents list that finds files attached to items and cells.

## Key decisions

- **Concurrency rules are guards inside the write batch.** Last admin, last owner, last day, stale reads and day locks are enforced in the same D1 batch as the write, so two people acting at once can't both succeed and a write that races a lock rolls back.
- **Content saves are versioned; status is last-write-wins.** A stale content save becomes a conflict for the person to resolve, never a retry. Status changes and restores are guarded and retried, so each change record's `before` stays exact.
- **One write path for timing.** `applyTimingChange` applies every nudge, insert, move, removal and start-time change in one batch serialised by the day's `timing_rev`, so a retry recomputes from fresh data. Its "Time moved" records are what highlight moved cells for everyone else.
- **Built to the Free plan's limits.** D1 on the Free plan fails every query once the account passes 5M rows read a day (shared with ma-crm), so highlights are read per cell instead of from the change log: on a test copy with ~21,000 changes, a refresh went from about 231,000 rows read to 210. Backup and restore budget each statement against the 50-queries-per-invocation limit.

## Current state

Both roadmaps are complete. The app is live in production, last deployed on 12 October, and its gate is lint, type-check, 404 unit and 260 Worker tests, 64 Playwright end-to-end tests and the build. Open pages poll every 4 seconds; a daily cron writes a monthly export of every event to R2; admins can back up and restore one event or the whole platform. Kam uses the live app, and the UX pass and October's sessions came from Kam's feedback.

## Open threads

- Kam's production click-throughs are pending for the exports (Word has not yet opened an exported `.docx`), the grid print in Chrome and Safari, and the Documents list.
- A full backup download's CPU time against the Free plan's 10 ms limit is unmeasured, and no full-size restore has run against real D1.
- Awaiting Kam's OK from the pre-demo sweep: each visible tab polls about 21,600 times a day against a 100k-a-day cap shared with ma-crm.
