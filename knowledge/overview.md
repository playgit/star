---
kind: overview
title: Portfolio overview
generated: 2026-09-21
---

## What this portfolio is

This is the tracked software output of one person, working AI-assisted, across everything in `~/_Dev` and `~/_PRJ`. Every working session ends with a `/wrapup`-style summary and those summaries are ingested into a database that this dashboard and this copilot sit on top of. The record covers 1,158 sessions across 195 active days, spanning 106 non-fork projects, 66 of which have recorded sessions. The dates run from December 2025 through 20 September 2026.

By category, the non-fork projects split into Developer Tooling (31), Enterprise Apps (21), Infrastructure (11), Meetings & Speech (10), Prototypes/POCs (8), AI Platform (7), Knowledge & RAG (6), plus smaller clusters in frameworks and standards, browser extensions and analytics. The recurring stack is Docker (56 projects), Node.js (48), TypeScript (40), Python (38) and React (36), with FastAPI and Next.js as the two dominant application frames and SQLite or PostgreSQL behind them.

## The arc of the work

**December 2025 – January 2026: foundations.** The [RISE Framework](/projects/RISE) — a strategy repo for AI-era software execution — was written in a twelve-day December push, and the [AI Gateway](/projects/ai-dmz) went from PII-obfuscation prototype to working streaming gateway in two days. January produced the [Prediction Game](/projects/it_game), a real-time multiplayer game for leadership events, playable within ten days.

**February – March 2026: enterprise sprints.** February's centrepiece was [IT Asset Consolidator](/projects/it-assets) — roughly 110 sessions, most in a single ten-day sprint that rebuilt the matching engine and shipped v2.0. The AI Gateway reached v2.0 with full RBAC. March added [Summit](/projects/summit)'s v2.0 event-management milestone, the start of [NexusOS](/projects/nexusos), the [Parakeet](/projects/parakeet-diarized) transcription engine, and the [TransMeet](/projects/transmeet) extension's audio-capture work.

**April – June 2026: platform building.** April bootstrapped [marvin-base](/projects/marvin-base) — the 4× L40S GPU box running k3s that now hosts LLM inference, speech-to-text, [Sovereign Translate](/projects/sovereign-translate) and about a dozen web apps. TransMeet split into a thin client backed by [transmeet-server](/projects/transmeet-server), and [AI Hub](/projects/ai-hub) became the portfolio's management surface. June was dense: the [M&A CRM](/projects/mama) went from prototype to Kubernetes deployment, its Cloudflare twin [ma-crm](/projects/ma-crm) was ported in a planned five-session single day, the [AI Registry](/projects/ai-registry) was built in a two-day seven-session roadmap, and [CollabMD](/projects/collabmd) went from transcript to working prototype in one day.

**July – August 2026: games, demos and a second GPU box.** The busiest stretch in the record: 179 sessions in July and 183 in August. [House Rules](/projects/pokeriment) built a poker platform where game rules are declarative YAML run by one deterministic engine. [Capacity Crunch](/projects/sls-2026) turned a leadership-programme afternoon into a real playable system. [Astrolabe](/projects/astrolabe-demo) staged an AI roadmap as 35 deterministic offline scenes so a demo can never fail live. In parallel a second machine arrived: [gx10-platform](/projects/gx10-platform) gave the DGX Spark box a front door, an always-on gateway and a GPU memory budget, and [gx10-meet](/projects/gx10-meet) and [FasterPPT](/projects/pptx-harness) became the apps that plug into it. FasterPPT, 70 sessions in under a month, turns source documents into brand-compliant PowerPoint decks on local hardware.

**September 2026: measurement and hardening.** September was busier still, with 212 sessions in twenty days, and most of them measured or hardened existing work. gx10-platform ran two back-to-back roadmaps: model aliases, so an app names a role rather than a model, and a long-context benchmark that measured three engines out to 256k tokens and then shipped all of them at 64k, because no caller needs more. [Star](/projects/star), this dashboard, became a 15-session course in retrieval (embeddings, hybrid search, an atlas, a knowledge graph, a LoRA lab), each layer with an eval, then gained hostname redaction that let it index itself. Capacity Crunch shipped a simplified v4 as self-run rooms and added YODA Day 1, an LLM-coached case-study room. [RISE Interactive](/projects/RISE-interactive) split a client's "DevOps role" request into two Build-versus-Run roles. [transmeet-server](/projects/transmeet-server) gained paste-a-transcript.

## What the body of work demonstrates

Three things recur strongly enough to be called a position rather than a habit.

**The work runs on owned hardware.** Two GPU boxes, a k3s cluster, an LLM gateway, a TLS gateway, transcription, translation and OCR — all self-hosted, with sensitive content kept on the LAN.

**Problems are root-caused against real artefacts, not guessed at.** The clearest examples sit in [Sovereign Translate](/projects/sovereign-translate), where a garbled overlay was traced to PDFs emitting one rectangle per glyph.

**Delivery is planned in sessions.** Large builds are broken into roadmaps where each session fits one context window and ends at a verification gate, such as the AI Registry (seven sessions over two days) and the ma-crm port (five sessions in one day). That practice was then extracted into [cc-star-skills](/projects/cc-star-skills), a plugin marketplace shipping the planning skills themselves. It includes an autopilot loop that runs a roadmap unattended and, since September, a calibration step that gives each session its own model and effort. Several gx10 benchmark sessions ran that way, unattended, on the GPU box.

**Claims come with numbers, including the unflattering ones.** Star's eval records that hybrid search could not be separated from semantic search, that graph expansion hurt ranking and that fine-tuning added no knowledge. gx10's benchmarks traced a vendor's speed claim to a different model than advertised.

## Current focus

In September 2026 the work centres on Star, gx10-platform, Capacity Crunch (with YODA Day 1), RISE Interactive and the TransMeet pair. Most open threads are releases waiting on a human, not unbuilt features. transmeet-server's production deploy is waiting for a go-ahead. TransMeet v3.21.0 and ADJAICENT v1.0.8 are packed but not uploaded to the Web Store. RISE Interactive's infrastructure-roles branch is waiting for review. YODA's AI-settings page is waiting for keys.
