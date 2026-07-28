---
kind: faq
title: Portfolio FAQ
generated: 2026-07-28
---

## What is this portfolio, in one paragraph?

It is the tracked output of one person working AI-assisted from December 2025 through July 2026: 747 recorded sessions across 152 active days and 84 projects (60 with session history). The work spans production enterprise apps, self-hosted AI/GPU infrastructure, a complete meeting-transcription pipeline, a multiplayer game platform, developer tooling, and corporate AI-adoption programmes. Every session ends in a written wrap-up, which is what makes this record — and this copilot — possible.

## What are the flagship projects?

[NexusOS](/projects/nexusos), a production service-management platform with ~197 nodes and ~4,000 contracts live; [IT Asset Consolidator](/projects/it-assets), a mature v2.2 data-consolidation product with ~110 sessions behind it; [House Rules](/projects/pokeriment), a poker platform with a deterministic engine and verifiable RNG built through a 50-session roadmap; [marvin-base](/projects/marvin-base), the GPU platform serving the whole organization; and the TransMeet stack ([extension](/projects/transmeet), [server](/projects/transmeet-server), [ASR engine](/projects/parakeet-diarized)) in daily production use.

## What are the hardest problems that were solved?

Chrome MV3 audio capture in [TransMeet](/projects/transmeet) — a chain of silent-audio bugs through offscreen documents and suspended AudioContexts, resolved via `tabCapture` and port-based RPC. [marvin-base](/projects/marvin-base)'s 25 GbE asymmetric-routing investigation, ended by a connmark-based fix that scales org-wide. [pokeriment](/projects/pokeriment)'s fairness stack: commit-reveal verifiable RNG, bit-identical event replay, and a ledger conservation invariant checked by gates. And [it-assets](/projects/it-assets)' non-deterministic matcher ("200 matches one run, 15 the next"), replaced wholesale by a zero-hidden-state engine.

## How is AI used in the workflow?

All development is AI-assisted, structured as session-sized phases with verification gates — [ai-registry](/projects/ai-registry) built seven gated sessions in two days; [pokeriment](/projects/pokeriment) executed a 50-session roadmap in three weeks. Parallel subagents author content and audit code ([RISE-TWS](/projects/RISE-TWS)'s training roles, [sovereign-translate](/projects/sovereign-translate)'s refactor verification), and deep-research prompts feed briefing decks in [JEH-Insights](/projects/JEH-Insights). The session wrap-ups themselves are enriched by a local LLM to build this dashboard.

## What is the philosophy on self-hosted vs cloud AI?

Own the inference layer where privacy and control matter: [marvin-base](/projects/marvin-base) runs vLLM, speech-to-text, and translation on a 4× L40S box; [sovereign-translate](/projects/sovereign-translate) guarantees no user text touches disk; [ai-dmz](/projects/ai-dmz) adds PII obfuscation and RBAC in front of any external provider. Cloud is used deliberately where it fits — [ma-crm](/projects/ma-crm) on Cloudflare Workers, [rise-mini](/projects/rise-mini)'s static site on Cloudflare Pages — but user data and LLM prompts stay on infrastructure the organization controls.

## What does the typical stack look like?

TypeScript/React on the front (Next.js or Vite), with backends split between Node (Fastify, Express, Hono) and Python (FastAPI). SQLite is the default store for single-service apps ([mama](/projects/mama), [transmeet-server](/projects/transmeet-server), [it-assets](/projects/it-assets)), PostgreSQL for multi-user platforms ([nexusos](/projects/nexusos), [RISE-interactive](/projects/RISE-interactive), [ai-registry](/projects/ai-registry)). Docker everywhere, k3s/Kubernetes for platforms, Prisma or Liquibase for migrations depending on the stack.

## How do projects get deployed?

To whatever target fits: the company Kubernetes cluster ([mama](/projects/mama), validated against live RBAC and quotas), the k3s GPU box behind Traefik ([marvin-base](/projects/marvin-base) owns the manifests), Cloudflare Workers with D1/KV/R2 ([ma-crm](/projects/ma-crm)), Docker Compose behind a shared [TLS gateway](/projects/TLS-setup), the Chrome Web Store ([adjaicent](/projects/adjaicent), [transmeet](/projects/transmeet)), and even a PyInstaller Windows desktop build ([it-assets](/projects/it-assets)). The July 2026 [RISE-interactive](/projects/RISE-interactive) work adds the full corporate path: Helm, Prometheus alerts with SOPs, and a GitLab CDP pipeline.

## What testing and quality practices show up?

Test suites are maintained and cited as gates: 579 tests on [RISE-interactive](/projects/RISE-interactive), 489 on [RISE-TWS](/projects/RISE-TWS), 307 on [summit](/projects/summit), 205 on [transmeet-server](/projects/transmeet-server), 58 on [ma-crm](/projects/ma-crm). Playwright drives UAT rounds ([it-assets](/projects/it-assets)) and live walkthroughs before deploys. Dedicated audit sessions fix verified issue lists, independent security reviews preceded [mama](/projects/mama)'s deployment, and roadmap sessions end in explicit verification gates.

## How fast does work ship?

Both modes are on record. One-day builds: [ma-crm](/projects/ma-crm)'s complete five-session Cloudflare port and [collabmd](/projects/collabmd)'s transcript-to-working-prototype day. Ten days for a playable multiplayer game ([it_game](/projects/it_game)), two days for a governance platform ([ai-registry](/projects/ai-registry)) — alongside multi-month platforms like [nexusos](/projects/nexusos) (March to July, v0.76.0) and [it-assets](/projects/it-assets). Speed comes from the same structure either way: phased plans, session-sized scope, gates.

## Is this breadth at the expense of depth?

The categories are broad — enterprise apps, GPU infrastructure, speech, games, tooling — but the deep projects go genuinely deep: [pokeriment](/projects/pokeriment)'s event-sourced engine and double-entry economy, [sovereign-translate](/projects/sovereign-translate)'s OCR pipeline surviving rotated phone photos and hybrid PDFs, [marvin-base](/projects/marvin-base)'s network-layer debugging. The breadth is also connective: the same GPU platform, gateway, and TLS tooling serve many of the apps, so infrastructure work compounds instead of fragmenting.

## What security work is in the portfolio?

[ai-dmz](/projects/ai-dmz) enforces default-deny RBAC with LDAP role mapping and PII compartmentalization. [RISE-TWS](/projects/RISE-TWS) returns 404 (not 403) on cross-org admin actions to prevent enumeration; [RISE-interactive](/projects/RISE-interactive) passed a multi-agent review for cross-tenant leaks and redacts PII from logs. [mama](/projects/mama) shipped TOTP auth after two independent security reviews; [collabmd](/projects/collabmd) keeps per-session secrets out of the Electron renderer entirely; [nexusos](/projects/nexusos) scopes its copilot's read tools to the caller's permissions.

## What is the session-tracking system itself?

Every working session ends with a `/wrapup` that writes a structured Markdown summary — accomplishments, decisions, remaining work — into the project's `.planning/sessions/` directory. The Star dashboard ingests all of these into SQLite with full-text search, enriches them with a local LLM (headlines, taglines, category assignments), and serves them as the site and copilot you are using. It is both a portfolio and a demonstration of the knowledge-pipeline approach used elsewhere in the work.

## Which projects have real users right now?

[NexusOS](/projects/nexusos) (production, ~197 nodes), the TransMeet stack (live meeting traffic through [transmeet-server](/projects/transmeet-server) and [parakeet-diarized](/projects/parakeet-diarized)), [marvin-base](/projects/marvin-base)'s platform services including [sovereign-translate](/projects/sovereign-translate) (the Risk & Fraud team is a named user), [mama](/projects/mama) and [ma-crm](/projects/ma-crm) for the advisory deal pipeline, [RISE-TWS](/projects/RISE-TWS) with ~50 onboarded staff, [ai-hub](/projects/ai-hub) on the internal devserver, and [it-assets](/projects/it-assets) for IT asset consolidation.

## What was being worked on most recently?

July 2026 was the busiest month recorded: [pokeriment](/projects/pokeriment)'s milestone push and design overhaul (sessions through 28 July), [RISE-interactive](/projects/RISE-interactive)'s Silver production-hardening and public landing page, [RISE-TWS](/projects/RISE-TWS)'s workshop deploy, [adjaicent](/projects/adjaicent)'s v1.0.3 store release with realtime voice, [nexusos](/projects/nexusos)'s O2A sprint to v0.76.0, [marvin-base](/projects/marvin-base)'s API-key governance, and the Star dashboard itself.

## What distinguishes this body of work overall?

Consistency of method across wildly different domains: plan in phases, verify at gates, instrument what ships, write the wrap-up. The result is that eight months of AI-assisted work produced not just prototypes but deployed systems with users, metrics, runbooks, and audit trails — and a complete written record of how every one of them was built.
