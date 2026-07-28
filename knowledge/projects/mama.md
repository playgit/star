---
kind: project-brief
title: M&A CRM
project: mama
sessions_through: 2026-06-24
generated: 2026-07-28
---

**What it is** — M&A CRM is a multi-user deal-pipeline CRM for Angular Advisory that replaces an emailed Excel sheet with one shared pipeline. It is a React 19 SPA backed by a Fastify + SQLite server, shipped as a single non-root container with TOTP authentication, and self-hosted on the company Kubernetes cluster. A sister Cloudflare port lives in the separate `ma-crm` repo (see that brief); features flow between the two.

**Evolution** — The project began on 2026-05-20 as a browser-only prototype: all state in localStorage, seeded from the real Excel workbook, with a grid and Kanban view. A short polish phase followed (resizable columns, dark mode, an xlsx CVE remediation, and a round of column amendments including a computed "Δ vs last month" against monthly snapshots). On 2026-06-05 the project pivoted to a real on-prem build: an 8-session plan reconciled three earlier planning docs, and in quick succession the sessions stood up the Fastify server skeleton with shared domain logic, made SQLite the authoritative pipeline store, and added full TOTP auth (admin-managed users, enrollment invite links, sliding cookie sessions, audit log). Two independent security reviews and a QA/responsiveness pass hardened it. On 2026-06-08 it was containerized and Kubernetes manifests were validated against the live cluster, surfacing real Gatekeeper/quota constraints. The final sessions ported admin user-lifecycle features back from the `ma-crm` Cloudflare repo (re-enable, resend login link, permanent delete) and added promote/demote-admin with a last-admin lockout guard.

**Key decisions**
- Fastify chosen for the server (the spec left it open) because first-class TypeScript and pino JSON-to-stdout matched the logging requirement.
- httpOnly sliding 30-day cookie auth over bearer tokens, because the newer TOTP plan explicitly specified it and superseded the older Phase 2 doc.
- Per-row JSON tables in SQLite rather than a single pipeline blob — SQL-native, cheap per-deal writes, while reassembling the exact wire contract the old Durable Object exposed.
- `stage` excluded from the PATCH whitelist so all stage changes go through the dedicated endpoint and history is always recorded.
- In-memory lockout/IP-throttle counters instead of SQLite because the single-replica deployment makes them safe and keeps the hot path write-free.
- Target namespace `crm`, not the kubeconfig default `latitc` — probing live RBAC and ResourceQuota showed the service account can only create workloads in `crm`.

**Current state** — Deployed and live on the internal cluster (released tag v0.1.3) with working TOTP auth, the full pipeline API, backups, and a complete admin user-lifecycle UI. The promote/demote-admin feature (2026-06-24) is committed locally but not yet deployed.

**Open threads**
- Ship v0.1.4 via `deploy/deploy.sh` to release the promote/demote feature, then commit the bumped kustomization.
- Deferred Session 5 of the build plan: in-process snapshot scheduler, full `/metrics`, finalized probes — flagged to revisit before live use.
- Session 8 (GitLab CI deploy pipeline and Cloudflare cutover/retirement) was never run.
- Manual UI verification of the ported user-management flows (resend link, disable → re-enable, disable → delete) is still pending.
