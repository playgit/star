---
kind: overview
title: Portfolio overview
generated: 2026-09-11
---

## What this portfolio is

This is the tracked software output of one person, working AI-assisted, across everything in `~/_Dev` and `~/_PRJ`. Every working session ends with a `/wrapup`-style summary — what was done, what was decided, what remains open — and those summaries are ingested into a database that this dashboard and this copilot sit on top of. The record covers 1,045 sessions across 186 active days, spanning 102 non-fork projects, 64 of which have recorded sessions. The dates run from December 2025 through 11 September 2026 — roughly nine months of dense work. (A lone 2025-02-25 session is a suspected typo for 2026-02-25.)

By category, the non-fork projects split into Developer Tooling (29), Enterprise Apps (21), Meetings & Speech (10), Infrastructure (10), Prototypes/POCs (8), Knowledge & RAG (6), AI Platform (6), plus smaller clusters in frameworks and standards, browser extensions and analytics. The recurring stack is Docker (53 projects), Node.js (46), TypeScript (38), Python (36) and React (34), with FastAPI and Next.js as the two dominant application frames and SQLite or PostgreSQL behind them.

## The arc of the work

**December 2025 – January 2026: foundations.** The [RISE Framework](/projects/RISE) — a strategy repo for AI-era software execution — was written in a twelve-day December push, and the [AI Gateway](/projects/ai-dmz) went from PII-obfuscation prototype to working streaming gateway in two days. January produced the [Prediction Game](/projects/it_game), a real-time multiplayer game for leadership events, playable within ten days.

**February – March 2026: enterprise sprints.** February's centrepiece was [IT Asset Consolidator](/projects/it-assets) — roughly 110 sessions, most in a single ten-day sprint that rebuilt the matching engine deterministically, collapsed a 27-page frontend into one table workspace, and shipped v2.0 with desktop packaging. The AI Gateway reached v2.0 with full RBAC. March added [Summit](/projects/summit)'s v2.0 event-management milestone, the start of [NexusOS](/projects/nexusos), the [Parakeet](/projects/parakeet-diarized) transcription engine, and the [TransMeet](/projects/transmeet) extension's audio-capture work.

**April – June 2026: platform building.** April bootstrapped [marvin-base](/projects/marvin-base) — the 4× L40S GPU box running k3s that now hosts LLM inference, speech-to-text, [Sovereign Translate](/projects/sovereign-translate) and about a dozen web apps. TransMeet split into a thin client backed by [transmeet-server](/projects/transmeet-server), and [AI Hub](/projects/ai-hub) became the portfolio's management surface. June was dense: the [M&A CRM](/projects/mama) went from prototype to Kubernetes deployment, its Cloudflare twin [ma-crm](/projects/ma-crm) was ported in a planned five-session single day, the [AI Registry](/projects/ai-registry) was built in a two-day seven-session roadmap, and [CollabMD](/projects/collabmd)'s desktop coordinator went from transcript to working prototype in one day.

**July – September 2026: games, demos and a second GPU box.** The most recent stretch is the busiest in the record — 170 sessions in July, 182 in August. [House Rules](/projects/pokeriment) built a poker platform as an experimentation engine, where game rules are declarative YAML executed by one deterministic shared engine. [Capacity Crunch](/projects/sls-2026) turned a leadership-programme afternoon into a real playable system across four synchronised surfaces. [Astrolabe](/projects/astrolabe-demo) staged an AI roadmap as 35 deterministic offline scenes so a demo can never fail live. In parallel a second machine arrived: [gx10-platform](/projects/gx10-platform) gave the DGX Spark box a front door, an always-on gateway and a GPU memory budget, and [gx10-meet](/projects/gx10-meet) and [FasterPPT](/projects/pptx-harness) became the apps that plug into it. FasterPPT — 70 sessions in under a month — turns a pack of source documents into a brand-compliant PowerPoint deck entirely on local hardware.

## What the body of work demonstrates

Three things recur strongly enough to be called a position rather than a habit.

**The work runs on owned hardware.** Two GPU boxes, a k3s cluster, an LLM gateway, a TLS gateway, transcription, translation and OCR — all self-hosted, with the data-sensitive projects built so that user content never leaves the LAN or touches disk. Where a cloud service would have been easier, the brief was usually the opposite.

**Problems are root-caused against real artefacts, not guessed at.** The clearest examples sit in [Sovereign Translate](/projects/sovereign-translate): a hybrid PDF whose filled-in values were inline images was diagnosed by ruling out AcroForm fields, annotations and font encoding one at a time against the actual file; a garbled overlay was traced to PDFs emitting one rectangle per glyph. Fixes are chosen with their cost measured — compositing OCR regions onto synthetic sheets was picked over per-strip OCR because the latter measured ~1,560 recognition calls against ~2–32.

**Delivery is planned in sessions.** Large builds are broken into roadmaps where each session fits one context window and ends at a verification gate — the AI Registry (seven sessions over two days), the ma-crm port (five sessions in one day), the gx10 platform build (seven sessions to a planned-outage cutover). That practice was then extracted into [cc-star-skills](/projects/cc-star-skills), a plugin marketplace shipping the planning skills themselves, including an autopilot loop that runs a roadmap unattended.

## Current focus

Active work in August and September centres on FasterPPT, Capacity Crunch, Astrolabe, NexusOS and the gx10 box. The open threads across the portfolio are mostly deployment and verification rather than unbuilt features: Sovereign Translate's v0.3.19 is committed but not rolled out, the AI Registry's delivery session remains outstanding, and several projects are waiting on end-to-end checks that need GPU hardware the laptop does not have.
