---
kind: project-brief
title: Summit
project: pluto-summit-staging
sessions_through: 2026-03-19
generated: 2026-07-28
---

**What it is** — This is the staging copy of Summit, the corporate summit/event management web app, held under the Pluto workspace. Its session history is byte-for-byte the same nine sessions as the sibling `summit` project (2026-03-10 through 2026-03-19) — the two entries describe one codebase, and the full narrative lives in the `summit` brief. Summit replaces the fragmented event workflow of emails, wikis, spreadsheets, and chat groups with one platform serving admins, organisers, bookers, and delegates.

**Evolution** — The shared nine-session arc is a March 2026 push to the v2.0 milestone. It opens on 2026-03-10 with two product features — manual notification buttons (agenda updates and per-delegate travel notices, with optional email alongside in-app push) and multi-currency travel cost tracking with an aggregate cost summary for bookers — followed the same day by a production-hardening audit and a complete audience-targeted documentation suite (infrastructure request, runbooks, SOPs, screenshot-based admin guide). On 2026-03-13 the email layer matured: an Exchange Web Services transport with multi-account domain routing joined SMTP, and end-to-end delivery observability replaced silent failure swallowing. The 2026-03-19 finale battle-tested v2.0, fixing critical residue of the Express→FastAPI backend migration (dev proxy port, a NOT NULL constraint that crashed logins, TypeScript build errors), stabilised the E2E suite with deterministic seeding, added a standalone Astro marketing website, and finished with a dead-code/v1-artifact cleanup at 307 passing tests.

**Key decisions**
- Per-travel-record currency (not per-event) so delegates can have costs in different currencies, with totals aggregated by currency; costs hidden from delegates via a `showCosts` prop defaulting to false.
- Manual, button-triggered notifications kept separate from the automatic CRUD-driven push, so agenda/travel pings are deliberate.
- Dual email transports (SMTP and EWS) behind an `EMAIL_TRANSPORT` env var — user preference for gradual migration over wholesale replacement.
- Truncate-and-reseed for E2E test data over dynamic ID discovery, because deterministic IDs were simpler than refactoring three spec files of hardcoded URLs.
- Email delivery status returned per-operation (`{ sent, error }`) but not persisted to the DB, keeping the schema simple since status is transient.
- Astro 5 for the marketing site over reusing the app's React stack, because a static content site benefits from zero shipped JS.

**Current state** — Identical to `summit` at the last recorded session: v2.0 functionally complete with backend (275 pytest), client (32 Vitest), and TypeScript builds all green; ops documentation and marketing site delivered; milestone archival not yet run. As a staging copy, this checkout tracks the same code — no staging-specific work is recorded in its sessions.

**Open threads**
- The same closers as `summit`: run the v2.0 milestone-completion step, replace placeholder domains/links in docs and marketing site, and clear the remaining Ruff import-sorting warnings.
- Leftover untracked `summit.db*` SQLite files in the working directory were flagged for deletion.
- Future: `response_model` annotations plus `schema.d.ts` regeneration for fully typed API hooks.
