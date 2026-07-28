---
kind: project-brief
title: RISE Interactive
project: RISE-TWS
sessions_through: 2026-07-17
generated: 2026-07-28
---

## What it is

This is the TWS line of RISE Interactive — a parallel copy of the AI-maturity assessment platform serving a specific deployment (the TWS organization and its vendor orgs), running the same Next.js/Prisma/PostgreSQL stack. It shares early history with [RISE Interactive](/projects/RISE-interactive) and feeds it: features land here first for a live audience, then flow one-way from TWS into the Silver monorepo (the July 2026 Business Operations and People & Culture roles were ported across exactly this way).

## Evolution

The February–March 2026 sessions are common ancestry with the main line: role-filtered analytics with CSV export, the assessment-save-failure recovery path, the role-change state-propagation fix, and the Role × Dimension scorecard. The line then diverged and went quiet until July 2026, when an onboarding push (~50 non-technical staff plus vendor orgs) drove a concentrated burst: super-admin and organisation scoping with domain-based isolation, an SMTP relay, and a signed-off proposal for two new roles. A diagnosis session took the corporate StrongMail SOAP email service as far as the client side could go before handing off to IT. The two non-technical roles — Business Operations and People & Culture — were then built at full parity (30 behaviours, 30 maturity cells, and a 12-module/36-lesson track each, authored by parallel subagents), followed by a multi-angle code review of the whole `tws/additions` branch, and a lint-and-verification pass (489/489 tests, clean lint, live Playwright walkthrough) ahead of a 16 July workshop deploy. Mid-July sessions filled the Business Analysis role's missing behaviours file and added learning-completion reporting to admin analytics.

## Key decisions

- **12 modules / 36 lessons per new role, not the proposal's 5/15** — the seeding logic fixes a module's dimension from its folder and links lessons by dimension + stage, so two modules per dimension is the minimum that covers every (dimension, stage) pair; fewer leaves assessment gaps.
- **Cross-domain admin actions return 404, not 403** — avoids confirming that a user exists in another organisation (cross-org enumeration).
- **Admin grant/revoke restricted to super-admins**, with the migration backfilling existing admins as super — matches the stakeholder instruction not to add admins unilaterally while preserving behaviour on deploy.
- **Reframed the StrongMail blocker from a relay problem to a payload/config problem** — recipients incremented `Invalid` while `Failed`/`Deferred` stayed zero, which redirected the investigation and stopped IT triaging it to the network team.
- **Authored Business Analysis behaviours with role-specific text** — the content extractor dedups behaviours on `dimension:level:text` and silently merges roles that share identical wording, so generic phrasing would have fused BA with other roles.

## Current state

The branch verified for the 16 July workshop deploy is complete: clean lint, 489 passing tests, and browser-verified features (org scoping, new roles, relay). Business Analysis has full behaviours but remains deliberately inactive pending review, and the learning-completion analytics were validated at the data layer but not click-tested as an admin.

## Open threads

- Transactional email is blocked on IT — every StrongMail recipient lands in `MessagesInvalid`; the IT request document is prepared.
- Business Analysis activation: flip `isActive`, re-extract and re-seed, then smoke-test (awaiting go-ahead); its content is thinner than active roles (9 lessons, 3 of 6 dimensions).
- Admin click-through of the learning-completion reporting with a seeded super-admin.
- Pre-existing `tsc --noEmit` errors in about 12 test files (ungated, optional cleanup).
