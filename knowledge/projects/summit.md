---
kind: project-brief
title: Summit
project: summit
sessions_through: 2026-03-19
generated: 2026-07-28
---

**What it is** — Summit is a web application for managing corporate summits and events, replacing the fragmented workflow of emails, wikis, spreadsheets, and chat groups with a single platform for admins, organisers, bookers, and delegates: travel booking, agendas, notifications, and cost tracking. The stack spans a React/Vite client with a backend that migrated to FastAPI + PostgreSQL during the v2.0 milestone. Note: the sibling project `pluto-summit-staging` is the same codebase — its session history is identical to this one; see that brief for the staging copy.

**Evolution** — The nine sessions cover an intense March 2026 stretch driving toward the v2.0 milestone. On 2026-03-10 the app gained manual notification buttons (agenda updates, per-delegate travel notices, with optional email alongside in-app push) and multi-currency travel cost tracking, then passed a production-hardening audit (7 fixes) and received a full documentation suite — infrastructure provisioning request, ops runbooks, SOPs, and a screenshot-illustrated admin guide. On 2026-03-13 email became a first-class concern: an EWS (Exchange Web Services) transport with multi-account domain routing was added alongside SMTP, and delivery observability replaced the previous silent-failure behaviour where every send toasted success. The 2026-03-19 sessions closed out v2.0: a battle test caught app-breaking bugs left over from the Express→FastAPI backend migration (Vite proxy still pointing at the old port, a NOT NULL constraint crashing every login, a broken TypeScript build), E2E tests were made deterministic, a standalone Astro marketing/capabilities website was built, and a final dead-code sweep removed v1 artifacts — ending at 307 passing tests (275 pytest + 32 Vitest).

**Key decisions**
- Currency stored per travel record, not per event, so different delegates can carry costs in different currencies; aggregation groups totals by currency. Costs are hidden from delegates (visible only to bookers/admins/organisers).
- Notifications are manual, on-demand buttons — deliberately separate from the automatic push that fires on CRUD operations — so admins control when delegates are pinged.
- Both SMTP and EWS email transports kept, selected via an `EMAIL_TRANSPORT` env var, because the user preferred gradual migration over full replacement.
- E2E seed data uses truncate-and-reseed for deterministic IDs rather than dynamic ID discovery, because discovery would have meant refactoring all three spec files and their hardcoded URLs.
- Astro 5 over React/Next.js for the marketing site — it ships zero JS by default and the page has no dynamic data needs.
- Pydantic models over raw `dict` in FastAPI routes, because raw dicts made the OpenAPI schema generator emit empty-object types that broke the TypeScript client.

**Current state** — v2.0 is functionally complete: all backend, client, and TypeScript builds pass clean, E2E tests are green after the seed fix, email delivery is observable end-to-end, and both an ops documentation suite and a deployable static marketing website exist. The milestone archive step had not yet been run as of the last session.

**Open threads**
- Run `/gsd:complete-milestone v2.0` to archive the milestone.
- Replace placeholder domains in the docs suite and placeholder links (Request Demo, Documentation, Support) on the marketing site with real ones.
- ~30 Ruff import-sorting warnings in test files remain.
- Future: add `response_model` annotations to backend routes and regenerate `schema.d.ts` for full OpenAPI-typed hooks.
