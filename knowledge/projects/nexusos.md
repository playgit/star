---
kind: project-brief
title: NexusOS
project: nexusos
sessions_through: 2026-07-16
generated: 2026-07-28
---

## What it is

NexusOS is an AI-integrated service management platform that models an organization as a graph of nodes (teams), contracts (formerly "connections"), and service offerings, with executive dashboards, a network map, and claim/validation workflows on top. It is a FastAPI + React + PostgreSQL 16 application (Liquibase migrations, Docker for the database only) serving admins, executives, and team leads. As of v0.76.0 it aligns with the Open Organization Alliance (O2A) standard and embeds a sovereign AI copilot.

## Evolution

The project began in late March 2026 as a data-migration exercise: CSVs and 45 team-survey markdown files were ingested into PostgreSQL (155 nodes, ~5,300 connections, ~10,600 cross-reference claims), and a full backend (13 routers) plus 10-page frontend followed within days. Spring was rapid product iteration — node intake, network map, exec dashboards, feedback system, beta-tester access — then hardening: role-based access audits, username/password auth (v0.11.0), and the 0.13.0 security milestone. May pivoted the free-text connection model toward a typed service catalogue and a service-centric workspace, with production-readiness QA walkthroughs through 0.34.x. The June O2A Alignment Blueprint set the direction for July's sprint: an eight-session VIP Micro-Enterprise roadmap (hierarchy, contract semantics, value flows, activities, milestones; v0.45–0.50), then a "next iteration" that made offerings first-class, added a contract registry, provenance/review queue, budgets, templates, change-proposal cascade analysis, contract versioning, a terminology layer, and the AI copilot (v0.63–0.64), ending at the v0.76.0 network-map Overview.

## Key decisions

- **O2A alignment "structural, stop before money"** — adopted Node archetypes, Offerings, Contracts, Milestones, and Evidence, but deferred Wallet/Ledger and financial views; schema/API speak O2A exactly while the UI keeps plain words via a glossary bridge, so the system becomes interoperable without confusing existing users.
- **Connection → Contract by reuse, not rebuild** — the existing dual-confirm and claim-respond flows became contract lifecycle; `lifecycle_state` is a derived Python property (not a column) so it can never drift from the confirm flags.
- **Login links became setup-links, never silent logins** — chosen over gating buttons because the `password_hash` check could not distinguish "chose a password" from "had one set for them"; admin actions now null the hash so the existing set-password gate does the work.
- **Sovereign copilot on self-hosted LLMs** — native tool calling (qwen3.6-27b via LM Studio in dev), read tools scoped to the caller's accessible-node slice so a restricted token genuinely cannot retrieve privileged data, and AI proposals are drafts only (`provenance=ai_draft`, never owner-confirmed).
- **Docker for database + migrations only** — backend and frontend run natively in dev for simplicity; production runs behind an nginx proxy with no exposed backend/DB ports.

## Current state

Production-deployed and actively released (two releases on the final recorded day alone). Live data is ~197 nodes and ~4,000 contracts. Auth, contracts, catalogue, exec dashboards, terminology layer, and the network map's Overview default all work; v0.73.0 prepared path-prefix deployment for a Kubernetes target. The copilot is fully working in dev; production enablement is config-only, pending model details on the GPU host.

## Open threads

- Network map follow-ups the user prioritized: verified/pending edge styling and filter, an offering lens, and a claims overlay.
- Production copilot config on the GPU box (model id, context length, API key) — code is provider-agnostic.
- Terminology-layer bypasses: hardcoded map header/stats copy and the catalogue offering drawer's local `t` identifier collision.
- Budget resource types beyond headcount; templates lack a delete endpoint.
