---
kind: project-brief
title: AI Registry — Enterprise System of Record for AI Work
project: ai-registry
sessions_through: 2026-06-18
generated: 2026-07-28
---

**What it is**

The AI Registry is the system of record for every piece of AI work across the network — apps, agents, model integrations, gateways, embedded/hardware AI, vendor AI, and shadow AI — with lifecycle governance, a four-gate review model, and a weekly triage workflow. [AI Hub](/projects/ai-hub) is positioned as the open, read-only front door; the registry is the source of truth behind it. It is a PLUTO-stack monorepo: Express API + Next.js web app over PostgreSQL with Liquibase migrations.

**Evolution**

The registry was built in a compressed two-day, seven-session roadmap (17–18 June 2026), each session ending in a verification gate. Session 1 laid the monorepo scaffold, a complete migration-first schema covering every core entity, and the observability baseline (health/ready/metrics, structured logs). Session 2 added the people directory, OIDC auth with an env-gated local fallback, and JWT-embedded RBAC. The product surfaces then landed in order: the intake one-pager (Surface 1) with binding validation and the R3 rule for production agents; the triage board (Surface 2) where the core trio sweeps new entries with gate chips, filters, and dedup hints; browse + per-entry detail with the four-gate review model and gate-authority enforcement (Surface 3); and Session 6's lifecycle layer — a Proposed → Active → Productised → Sustained → Retired state machine with binding-rule enforcement, staleness detection, bidirectional duplicate links, and the day-30 portfolio board view. Alongside the roadmap, an ADMIN-only data utility (export/import/reset) and small fixes (lifecycle-rail badge layout, a vertical rename) were shipped. Notably, everything after Session 1 was pure application code — no schema changes were needed.

**Key decisions**

- Lookup tables instead of Postgres enums for pick-lists — values get display labels and ordering and can evolve without a type migration, and `GET /api/verticals` becomes a genuine DB read.
- Permissions embedded in the JWT rather than read per-request — `requireAuth` stays DB-free and middleware tests are deterministic; role changes taking effect at next login is acceptable for 8-hour tokens.
- The full schema was seeded in Session 1, so Surfaces 1–3 and the lifecycle layer required no migrations — kept later sessions' scope tight and avoided schema churn.
- Triage decision denormalised onto the entry (`triage_decision_code`, NULL = awaiting) rather than derived from the action log — gives a trivial indexed queue filter while `triage_action` remains the append-only audit trail.
- Admin reset performs a real `TRUNCATE`, deliberately bypassing the product's soft-delete mandate — it is an out-of-band operator tool, not a product surface, and Liquibase-owned reference data is never touched.

**Current state**

Sessions 1–6 of 7 are complete and gate-verified: intake, triage, browse/detail, reviews, lifecycle, staleness, dedup, portfolio board, auth/RBAC, and admin data utilities all work on a local Docker stack (API and web verified responding). There is no live deployment; the roadmap explicitly scopes Session 7 to CI/Helm/Dockerfile delivery validated by lint and build only.

**Open threads**

- Session 7 (Delivery) is outstanding: GitLab CI, Helm charts for web and API, Prometheus infrastructure, Dockerfiles, final README and `.env.example`.
- OIDC `id_token` JWKS signature verification is a tracked post-v1 hardening item (currently back-channel-trusted).
- The live DB's `MARKOPS` vertical label is stale after the rename — seeds use `ON CONFLICT DO NOTHING`, so it needs a manual `UPDATE`, a volume reset, or the admin reset + re-seed path.
- A lifecycle-transition audit-log table is noted as a possible later addition if richer history is wanted.
