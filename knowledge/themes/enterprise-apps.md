---
kind: theme
title: Enterprise applications
generated: 2026-09-11
---

Twenty-one non-fork projects are enterprise applications, and they share a shape: replace a spreadsheet, an inbox thread or an undocumented process with one system that holds the truth and records how it changed.

[NexusOS](/projects/nexusos) is the largest single body of work in the portfolio at 181 sessions. An organisation records its structure as one tree of container Groups and leaf Nodes, declares what each part offers, and models the contracts between them — with terms, provenance, budgets and milestones — against roughly 200 positions and 4,700 contracts. Its distinguishing feature is the change-cascade analyser, which answers what breaks if a given part changes. It began as a one-off CSV-and-survey data migration and became a deployed production system with a network map, contract registry, annual planning view and a locally hosted AI copilot.

[IT Asset Consolidator](/projects/it-assets) is the portfolio's other heavyweight at 110 sessions, merging dozens of site-level asset spreadsheets into one deduplicated dataset with review control, change tracking, and export back out — including direct Lansweeper SQL. [Summit](/projects/summit) replaces the emails, wikis and chat groups around a corporate event with one platform for admins, organisers, bookers and delegates. The [M&A CRM](/projects/mama) replaces an emailed Excel sheet with a shared deal pipeline, and exists twice — once on Kubernetes, once ported to Cloudflare Workers as [ma-crm](/projects/ma-crm) — deliberately deployed in parallel rather than migrated.

[AI Registry](/projects/ai-registry) applies the same instinct reflexively, becoming the system of record for AI work itself: every app, agent, integration, vendor and shadow-AI item under a four-gate review model and a Proposed → Active → Productised → Sustained → Retired lifecycle.

Recurring decisions across this cluster favour auditability over convenience: lookup tables rather than database enums so pick-lists can evolve without a type migration; stage changes routed through a dedicated endpoint so history is always recorded; append-only action logs kept alongside denormalised status fields for cheap queries.
