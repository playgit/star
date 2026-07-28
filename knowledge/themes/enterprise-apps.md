---
kind: theme
title: Enterprise applications
generated: 2026-07-28
---

Enterprise apps — 21 non-fork projects by category — are the portfolio's largest serious-software cluster, and several are deployed with real users. [NexusOS](/projects/nexusos) is the flagship: an AI-integrated service management platform modelling an organization as a graph of nodes, contracts, and service offerings. It grew from a March 2026 data-migration exercise (155 nodes, ~10,600 cross-reference claims ingested) through security hardening and a typed service catalogue to the July O2A-alignment sprint, ending at v0.76.0 with an embedded sovereign copilot and ~197 nodes and ~4,000 contracts in production.

[IT Asset Consolidator](/projects/it-assets) shows a different shape: ~110 sessions, mostly one intense February sprint, producing a v2 that replaced a non-deterministic matcher with a deterministic engine ("200 matches one run, 15 the next" became same-input-same-output), collapsed 27 pages into a single table workspace, and packaged as both Docker and a standalone Windows desktop app — later extended with Lansweeper SQL export. [Summit](/projects/summit) (with its staging copy [pluto-summit-staging](/projects/pluto-summit-staging)) replaced a fragmented email-and-spreadsheet event workflow with one platform, driven to a v2.0 milestone with dual SMTP/EWS email transports, delivery observability, and 307 passing tests.

[M&A CRM](/projects/mama) replaced an emailed Excel sheet with a shared deal pipeline: React 19 over Fastify/SQLite, TOTP auth with admin-managed users, two independent security reviews, and live deployment on the company Kubernetes cluster — plus a serverless twin in [ma-crm](/projects/ma-crm). [AI Registry](/projects/ai-registry) is the governance layer for AI work itself: a system of record with a four-gate review model and lifecycle state machine, built gate-verified in two days on the PLUTO stack.

Common threads: role-based access done carefully (default-deny, enumeration-resistant errors), audit logs, soft deletes, real email integration against corporate Exchange, and documentation suites written for operators, not just developers.
