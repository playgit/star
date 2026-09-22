---
kind: theme
title: Rapid prototyping
generated: 2026-09-21
---

A striking amount of this portfolio was built in days rather than months, and the record is precise enough to show how.

The clearest cases are the single-day builds. [ma-crm](/projects/ma-crm) ported an entire deal-pipeline CRM from Fastify and SQLite to Cloudflare Workers, D1, KV and R2 — including re-implementing TOTP auth crypto on WebCrypto — across five planned sessions in one day, ending with a live deploy and the auth flow verified end to end. [CollabMD](/projects/collabmd) turned a recorded product discussion into a design, a seven-session roadmap, and the first three milestones of a working macOS menu-bar coordinator in a single day. [AI Registry](/projects/ai-registry) built a complete system of record — intake, triage board, browse and detail, four-gate reviews, a full lifecycle state machine, auth and RBAC — over two days and seven gated sessions.

Others compress differently. [AI Gateway](/projects/ai-dmz) had PII obfuscation, de-obfuscation and streaming working within two days of starting. The [Prediction Game](/projects/it_game) went from domain research to a facilitator-ready real-time multiplayer game in ten days. [Astrolabe](/projects/astrolabe-demo) reached 35 scripted scenes and 355 passing acceptance tests in ten days. [FasterPPT](/projects/pptx-harness) accumulated 70 sessions in under a month. [Star](/projects/star) itself went from nothing to a parsed, enriched, searchable dashboard over 526 sessions in a single day.

What makes the speed repeatable is visible in the decisions. Scope is cut explicitly and recorded as cut, not quietly dropped — rasterising text-layer PDFs in overlay mode, deferring a Cloudflare tunnel in favour of a LAN link, shipping a fixed archetype set before a general one. Prototypes start deliberately cheap — browser-only with localStorage, a client-side shell with mocked responses — and the pivot to a real backend is planned as its own phase rather than discovered. And verification is folded in as a gate at the end of each session, so speed does not silently accrue debt that a later session has to pay.
