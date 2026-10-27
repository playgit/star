---
kind: project-brief
title: Compass (with Vitals)
project: gods-eye
sessions_through: 2026-10-12
generated: 2026-10-27
---

## What it is

Compass is a demo-grade prototype of three ways to run an iGaming operator's weekly management rhythm, built from an executive brief asking for "Compass/Vitals" (Vitals being the organisation's name for its weekly meeting and BI report). One Next.js app, over one generated data set, metric engine, story store and AI seam, carries three concepts: The Rhythm (meeting-led), Command Centre (map-led) and The Analyst (chat-led), all set in a fictional operator's scripted September 2026.

## Evolution

Compass was built in late September 2026 from a 24-session roadmap, mostly by autopilot, within two days. It went bottom-up (blueprint, data generator, metric engine, story store, charts, AI seam), then the three concepts, each with its own monthly output: a board pack, an A3 one-pager, a memo.

Live on the devserver a turn took a minute or more, so a hardening pass added a replay cache, a rehearsal run to fill it and a streamed Analyst brief. A second roadmap added presenter mode, a tour engine (Watch, Present and film) with four tours including a two-minute pitch, and narration, then stopped at its first review checkpoint.

In October the work turned to adoption: an 8 October dry run of a new weekly meeting format led to a proposal for the CEO, an observer's kit, a code-generated deck and a cover email. The dry run found two cadences, the squads' Monday scrum and a fortnightly leadership dashboard walk, so Compass's first users became the scrum owners and the scribe. On 12 October the documents were rewritten twice into one capture-first plan in plain words.

## Key decisions

- **One app, three concepts on a shared core**, each with its own primary object and AI role (thread and secretary, place and navigator, conversation and writer), because separate prototypes would drift.
- **Scripted, grounded AI behind a model seam.** The scripted model sees only the prompt and tool results and makes real tool calls, so the demo runs offline and Wanda's qwen3.8-27b swaps in without UI changes; an ungrounded figure falls back to the template.
- **Facts are generated at boot, never stored**: about a million values in ~120 ms, with only the story in the database and the same engine running in the browser for what-if.
- **Live replies are cached at the model boundary, not the turn**, so tools and grounding still run live and off-script questions stay correct, only slow.
- **Observe first, then capture first**: the CEO named the risk of designing reporting before the meetings are understood, and the dry run's pain was memory, not numbers.

## Current state

Each concept runs the whole loop, from weekly review and capture to a published PDF and share link. `pnpm verify` last ran 922 tests and the end-to-end chain 158. It was deployed in late September as one Docker container on the devserver (port 3030); against Wanda a live suite covers all nine AI operations, but turns take 31 s to 3 minutes. The rollout plan puts Compass in the room on 7 December, after a 1 December go-or-not-yet checkpoint.

## Open threads

- **Sending the proposal** (due around 23 October). Nothing was pushed yet; an on-hold plan in the repo holds personal and account details to review first.
- **Stage 0 tooling (to 30 October):** the extraction prompts, the record, the weekly measures and the returned page exist only as descriptions.
- **The Showcase roadmap waits at checkpoint R1** for Kam's review notes and a narrator choice.
- **Known defects:** four meeting items render decomposition blocks the chart kit refuses; `pnpm verify` fails on one formatting error.
