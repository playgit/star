---
kind: project-brief
title: RISE Interactive
project: RISE-interactive
sessions_through: 2026-07-22
generated: 2026-07-28
---

## What it is

RISE Interactive is the web application for the [RISE Framework](/projects/RISE) (Rapid Innovation in Software Execution) — it lets an organization assess, track, and improve AI maturity across teams and roles through role-based assessments, scorecards, and training modules. It is a Next.js/React/Prisma app on PostgreSQL, restructured in July 2026 into a Pluto Silver monorepo (`apps/web/`) with Helm, Prometheus, and a GitLab CDP pipeline aimed at DLCP deployment. A parallel line of the same app lives in [RISE Interactive (TWS line)](/projects/RISE-TWS), with a one-way TWS-to-Silver feature flow.

## Evolution

Work from February to May 2026 was product iteration on the assessment app: role-filtered analytics with CSV metric exports, a Role × Dimension scorecard, fixes to assessment-save and role-change dead ends, and a new Business Process Management role with a full training curriculum. Along the way the project seeded its own ecosystem: a March workshop session produced the "RISE Mini" starter kit that became [RISE Mini](/projects/rise-mini), a public module catalog endpoint was built for the AI Hub team, and an April infrastructure session untangled Docker Compose and TLS-gateway conflicts on the kampoc devserver. July 2026 was dominated by an eight-session Silver adaptation roadmap — monorepo restructure, ECS logging with PII redaction, security headers and Zod validation, soft delete plus PostgreSQL upgrade, CA-secret Docker builds, Prometheus alerts with SOPs, a Helm chart, and a CDP pipeline (Session 8 blocked on corporate GitLab access). It closed with role ports from the TWS line, an EWS email transport, an 18-fix bug hunt, and a reworked foundation-first public landing page with a GPU-backed lesson chat assistant.

## Key decisions

- **Regenerate TWS roles from source instead of cherry-picking** — the TWS commit edits generated seed JSON that has diverged between repos, so a cherry-pick would conflict heavily; regeneration is the documented one-way TWS → Silver workflow.
- **Extend the existing SMTP email service for EWS rather than replace it** — keeping `sendEmail()` returning `Promise<boolean>` meant zero caller changes while preserving graceful-degradation behavior.
- **Body-size guard inside `withObservability`** rather than per-route helpers — every route is already wrapped, so the 1MB limit is enforced uniformly with metrics, logging, and request IDs for free.
- **Self-service account deletion soft-deletes** — SILVER-07 requires records archived, not destroyed; the same error message for deleted and unknown emails avoids account enumeration.
- **Lesson chat uses plain `fetch` + `ReadableStream` through a same-origin proxy**, not the OpenAI SDK — zero new dependencies and the server injects the API key, avoiding CORS and SSL-inspection issues.

## Current state

The app is feature-complete through the Silver roadmap Sessions 1–7 with 579/579 tests passing after the July deep-dive fixes; a multi-agent review confirmed no cross-tenant leaks in the org-scoping layer. The public landing page and anonymous lesson chat shipped 2026-07-22. Production DLCP deployment is not yet live: Session 8 (CDP pipeline + registration) is authored but blocked on corporate GitLab template access.

## Open threads

- DLCP deploy config for the chat: set `llmUpstream`/`llmApiKey` and open the NetworkPolicy egress rule to the GPU host in `helm/values/dlcp-values.yaml`.
- CDP pipeline blockers on the corporate side (GitLab template project access, registration).
- Content gaps flagged by the bug hunt: 30 missing project-management maturity cells and Business Analysis content parity.
- No rate limiting on the anonymous chat endpoint — acceptable while internal-network-only.
