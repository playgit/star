---
kind: project-brief
title: RISE Interactive
project: RISE-interactive
sessions_through: 2026-09-09
generated: 2026-09-11
---

## What it is

RISE Interactive is a web application for the RISE (Rapid Innovation in Software Execution) Framework, letting an organisation assess, track and improve AI maturity role by role. Each role carries behaviours across six dimensions and five levels, a maturity matrix, a training track, and analytics over the results. It holds 21 roles (20 active), 660 behaviours, 630 maturity cells and 726 lessons across 240 modules, on a Next.js + Prisma + PostgreSQL monorepo.

## Evolution

It entered this period already working, in feature-and-fix mode: analytics filters, CSV exports, a role × dimension scorecard, assessment bug fixes. In April it grew a public API so a sibling "AI Hub" app could consume the module catalogue, which dragged in Docker and TLS-gateway firefighting. The major turn was an eight-session "Silver adaptation" roadmap that moved the app into a monorepo and lifted it to the corporate platform standard: ECS logging, Prometheus metrics and alerts, security headers, Zod validation, soft delete, a Helm chart proved on k3d, and a GitLab CI/CDP pipeline that stalled on corporate access, not on code. In parallel the content roughly doubled — Business Process Management, Business Operations, People & Culture, three marketing roles from eight job descriptions, five HR roles from a competency framework — alongside an Exchange/EWS email transport and a foundation-first public landing page with GPU-backed lesson chat. The last stretch was a nine-session team-scoping roadmap: a team taxonomy, per-vertical scoped admin access, lesson feedback and a CSV round trip.

## Key decisions

- **Roles model functions, not job titles** — eight marketing job descriptions collapsed into three roles, an HR competency sheet into five; two JDs got no role because they mapped onto existing ones. Keeps the library coherent rather than near-duplicated.
- **Analytics scope is a ready-made `scope.userWhere` fragment handed to every calculator**, not a filter each route rebuilds, so a route cannot forget the team clause. It was left optional on the filter types so ~40 tests passed unmodified, with a source-text call-site guard test as the compensating control.
- **Users are soft-deleted, not destroyed**, and filtered from every analytics surface; deleted and unknown emails share one login error, so the form cannot enumerate accounts.
- **Email transport config layers database over environment field by field**, credentials encrypted and write-only, so an admin changes Exchange credentials without a redeploy and env-configured deployments behave as before.
- **The two-level team depth ceiling is enforced by a database trigger, not only CHECK constraints**, because a CHECK cannot see the parent row, so a grandchild storing `depth = 1` would slip through.

## Current state

The assessment engine, training hub, public landing, admin analytics with org and team scoping, exports and backup, lesson feedback triage, and team CRUD plus CSV import/export all work; 988 unit tests pass, lint and build are clean. It runs in Docker on an internal server and serves the AI Hub over a shared network. The Kubernetes/DLCP path is authored and locally verified but not deployed.

## Open threads

- The real CIO team taxonomy has not landed; `teams.json` seeds placeholders and the vertical leads' grants are unprovisioned.
- `scope` is still optional on the calculator filter types, so a new route can silently return organisation-wide data; tightening it needs an explicit global scope at ~40 test call sites.
- L4–L5 lesson content is zero across all 21 roles — the largest content gap, now stated openly in the L&D expansion guide.
- The CDP pipeline and DLCP deploy remain blocked on external access (template project, registration repo, kubeconfig, CA bundle, production secrets); the Exchange endpoint and GPU egress rule are still Helm placeholders.
