---
kind: overview
title: Portfolio overview
generated: 2026-07-28
---

## What this portfolio is

This is the tracked software output of one person, working AI-assisted, across everything in `~/_Dev` and `~/_PRJ`. Every working session ends with a `/wrapup`-style summary — what was done, what was decided, what remains — and those summaries are ingested into a database that this dashboard (and this copilot) sits on top of. The record covers 747 sessions across 152 active days, spanning 84 projects (93 including forks), 60 of which have recorded sessions. The dates run from December 2025 through 28 July 2026 — roughly eight months. (A lone 2025-02-25 session is a suspected typo for 2026-02-25.)

By category, the non-fork projects split into Developer Tooling (22), Enterprise Apps (21), Meetings & Speech (9), Infrastructure (7), Prototypes/POCs (6), Knowledge & RAG (5), AI Platform (5), plus smaller clusters in frameworks and standards, browser extensions, and analytics.

## The arc of the work

**December 2025 – January 2026: foundations.** The [RISE Framework](/projects/RISE) — a strategy repo for AI-era software execution — was written in a twelve-day December push, and the [AI Gateway](/projects/ai-dmz) went from PII-obfuscation prototype to working streaming gateway in two days. January produced the [Prediction Game](/projects/it_game), a real-time multiplayer game for leadership events, playable within ten days.

**February – March 2026: enterprise sprints.** February's centrepiece was [IT Asset Consolidator](/projects/it-assets) — roughly 110 sessions, most in a single ten-day sprint that rebuilt the matching engine deterministically, collapsed a 27-page frontend into one table workspace, and shipped v2.0 with desktop packaging. The AI Gateway reached v2.0 with full RBAC. March added [Summit](/projects/summit)'s v2.0 event-management milestone, the start of [NexusOS](/projects/nexusos), the [Parakeet](/projects/parakeet-diarized) transcription engine hitting 25x real-time, and the [TransMeet](/projects/transmeet) extension's audio-capture work.

**April – June 2026: platform building.** April bootstrapped [marvin-base](/projects/marvin-base) — the 4× L40S GPU box running k3s that now hosts LLM inference, speech-to-text, [Sovereign Translate](/projects/sovereign-translate), and about a dozen web apps. TransMeet split into a thin client backed by [transmeet-server](/projects/transmeet-server), and [AI Hub](/projects/ai-hub) became the portfolio's management surface. June was dense: the [M&A CRM](/projects/mama) went from prototype to Kubernetes deployment, its Cloudflare twin [ma-crm](/projects/ma-crm) was ported in a planned five-session single day, the [AI Registry](/projects/ai-registry) was built in a two-day seven-session roadmap, and [CollabMD](/projects/collabmd)'s desktop coordinator went from transcript to working prototype in one day.

**July 2026: current focus.** The most intense month on record. [House Rules](/projects/pokeriment) — a multiplayer poker platform with a deterministic event-sourced engine, verifiable RNG, a double-entry economy, and a built-in experimentation platform — executed a 50-session roadmap through milestones M0–M3 in three weeks. [RISE Interactive](/projects/RISE-interactive) went through an eight-session Pluto Silver production-hardening roadmap while its [TWS deployment line](/projects/RISE-TWS) onboarded ~50 non-technical staff. [ADJAICENT](/projects/adjaicent), a company-AI browser extension, went from broken fork to store-ready v1.0.3 with realtime streaming voice input. NexusOS ran its O2A alignment sprint to v0.76.0 with an embedded sovereign copilot, and marvin-base turned its gateway into a governed service with per-user API keys.

## What the work demonstrates

**Breadth.** Enterprise applications with real users ([NexusOS](/projects/nexusos) at ~197 nodes and ~4,000 contracts in production; [it-assets](/projects/it-assets); [Summit](/projects/summit); [mama](/projects/mama)); AI and GPU infrastructure ([marvin-base](/projects/marvin-base), [ai-dmz](/projects/ai-dmz)); a complete speech pipeline (extension → server → GPU ASR); a game platform with formal fairness guarantees ([pokeriment](/projects/pokeriment)); developer tooling ([TLS-setup](/projects/TLS-setup), [auto-conf](/projects/auto-conf)); and corporate AI-adoption programmes (the RISE family, [JEH-Insights](/projects/JEH-Insights)).

**Practices.** Projects ship: to Kubernetes clusters, Cloudflare Workers, Docker hosts, the Chrome Web Store, and desktop packages. Observability is routine — Prometheus metrics with SLO histograms, Grafana dashboards, synthetic probes, alerting with SOPs. Test discipline shows in the numbers (579 tests on RISE Interactive, 489 on the TWS line, 307 on Summit, 205 on transmeet-server), and security work is recurrent: RBAC with default-deny, PII redaction, cross-org enumeration defences, privacy-by-design in Sovereign Translate.

**Speed with rigor.** The same period contains one-day builds (ma-crm's full serverless port, CollabMD's coordinator) and multi-month platforms, typically driven by phased, session-sized roadmaps with verification gates — the working method the session record itself documents.
