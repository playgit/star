---
kind: project-brief
title: AI Gateway
project: ai-dmz
sessions_through: 2026-04-21
generated: 2026-07-28
---

**What it is**

AI Gateway is an enterprise gateway that centralizes LLM access with automatic PII protection: prompts are obfuscated before reaching providers and de-obfuscated on the way back, with streaming preserved. Around that core sit an admin UI for managing providers and PII recognizers, LDAP-backed authentication with role-based access control, and Prometheus/Grafana monitoring. It is the security and visibility layer for enterprise LLM use — the piece [AI Hub](/projects/ai-hub)'s early phases planned to route real inference through before a sandbox key existed.

**Evolution**

Work started mid-December 2025 with the core mechanism: PII obfuscation, then de-obfuscation with custom code, then streaming responses — a working gateway within two days. Late December added the management layer: multi-provider support through LiteLLM (LangDock, Requesty AI), an admin UI with LLM-provider and recognizer management services, hot-reload of PII entity/recognizer configuration, session-tracking metrics, and operational guides for backup/restore, deployment, and LDAP integration, plus email/webhook alerting. January brought an Analytics page, Grafana configuration endpoints, and docker-compose health checks. February shifted to structured milestones: a v1.0 security-hardening and production-readiness pass, then an intensive v2.0 milestone (roughly 100 commits over four days) delivering an RBAC data model with Alembic migrations, a default-deny posture on all API endpoints, LDAP group-to-role mapping with DB-first resolution, a permissions endpoint, role-aware audit logging, backup-schema support for role assignments, and test coverage — released as v2.0.3. The most recent work (April 2026) refined the model: LDAP roles now refresh on every login when group membership changes, and PII data access was compartmentalized to a dedicated `pii_manager` role.

**Key decisions**

This project's session history is reconstructed from commit messages, so rationale is thinner than for other briefs; the decisions below are those the commits themselves evidence.

- LiteLLM as the multi-provider layer — one gateway configuration covers multiple upstream providers (LangDock, Requesty AI) rather than per-provider integrations.
- Default-deny RBAC lockdown across all API endpoints (v2.0 phase 10) — endpoints require explicit permissions rather than being open by default.
- Roles resolved from LDAP groups with DB-first mapping, later hardened so the role refreshes on every login — keeping permissions accurate when directory groups change without waiting for token expiry.
- PII data compartmentalized behind a dedicated `pii_manager` role rather than general admin access — restricting who can see sensitive detection data.
- Hot-reload for PII entity/recognizer configuration — recognizer changes apply without restarting the gateway.

**Current state**

Versioned at v2.0.3 with RBAC enforced end to end, LDAP integration, audit logging, backup/restore, alerting, and Grafana/Prometheus observability. Dockerized with health checks and service-dependency conditions, and documented for production deployment (the v1.0/v1.1 milestone explicitly covered production readiness and handoff). Last touched April 2026 with targeted RBAC fixes.

**Open threads**

- The commit-derived history records no explicit remaining-work items; nothing is documented as outstanding.
- The trajectory of the latest sessions (login-time role refresh, PII compartmentalization) suggests RBAC refinement was the active front when work paused in April 2026.
