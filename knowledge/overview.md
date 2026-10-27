---
kind: overview
title: Portfolio overview
generated: 2026-10-27
---

## What this portfolio is

This is the tracked software output of one person, Kam, working AI-assisted across everything in
`~/_Dev` and `~/_PRJ`. Every working session ends with a `/wrapup`-style summary, and those
summaries are ingested into the database this dashboard and its copilot sit on. The record holds
1,571 sessions over 224 active days, from December 2025 to 26 October 2026, across 113 non-fork
projects, 70 of which have recorded sessions.

By category the non-fork projects split into Developer Tooling (31), Enterprise Apps (26),
Infrastructure (12), Meetings & Speech (10), Prototypes/POCs (8), AI Platform (8) and Knowledge &
RAG (6), with smaller clusters in standards, browser extensions and analytics. The recurring stack
is Docker (59 projects), Node.js (54), TypeScript (44), Python (40) and React (40), with Next.js and
FastAPI as the main application frames and SQLite or PostgreSQL behind them.

## The arc of the work

**December 2025 – January 2026: foundations.** The [RISE Framework](/projects/RISE), a strategy repo
for AI-era software execution, was written in December, and the [AI Gateway](/projects/ai-dmz) went
from a PII-obfuscation prototype to a streaming gateway in two days. January produced the
[Prediction Game](/projects/it_game) for leadership events.

**February – March 2026: enterprise sprints.** [IT Asset Consolidator](/projects/it-assets) rebuilt
its matching engine and shipped v2.0 in a ten-day sprint. [Summit](/projects/summit) reached v2.0,
[NexusOS](/projects/nexusos) began, and the speech work started with [Parakeet](/projects/parakeet-diarized)
and [TransMeet](/projects/transmeet).

**April – June 2026: platform building.** [marvin-base](/projects/marvin-base) brought up the
four-GPU platform (Wanda) that now hosts the models, transcription, translation and a dozen internal
apps. TransMeet split into a thin extension and [transmeet-server](/projects/transmeet-server),
[AI Hub](/projects/ai-hub) became the internal shop window, and June added the
[M&A CRM](/projects/mama), its Cloudflare twin [ma-crm](/projects/ma-crm) and the
[AI Registry](/projects/ai-registry).

**July – August 2026: games, demos and a second GPU box.** [House Rules](/projects/pokeriment) built
a poker platform on one deterministic engine, [Astrolabe](/projects/astrolabe-demo) staged an AI
roadmap as 35 offline scenes, and the leadership-summit tools in [SLS 2026](/projects/sls-2026) began.
[gx10-platform](/projects/gx10-platform) gave a DGX Spark a front door and a memory budget for
[gx10-meet](/projects/gx10-meet) and [FasterPPT](/projects/pptx-harness). [Star](/projects/star), this
dashboard, was built in a day, and [cc-star-skills](/projects/cc-star-skills) began with its autopilot
loop.

**September 2026: measurement and hardening.** The busiest month, at 367 sessions. gx10-platform
added model aliases and a long-context benchmark. Star became a 15-session course in retrieval,
then redacted hostnames and people's names. SLS 2026's game reached v5, and its AI coach, YODA,
gained a case-diagnosis room. [RISE Interactive](/projects/RISE-interactive) split a "DevOps role"
request into Build and Run roles and added analytics and data-science roles. transmeet-server
released paste-a-transcript, and [Runsheet](/projects/runsheet) and [Compass](/projects/gods-eye) were
each built in a day or two.

**October 2026: real rooms and real platforms.** 258 sessions by the 26th, as the work met its
users. [Action Tracker](/projects/action-tracker), 91 sessions in the month, built its first version
in a day, then hardened, deployed to the corporate Kubernetes platform (DLCP) and took a pilot's
feedback. SLS 2026 ran a five-day senior-leadership summit from 19 to 23 October. RISE Interactive
took its CIO rollout through a pilot, fixed its admin figures and reached 29 roles. Star became
move-aware after an archived-roadmap bug deleted sessions, cc-star-skills shipped `showcase`, which
turns a scripted tour into a film, a live demo and an in-app tour, and [findserver](/projects/findserver)
was built in a day.

## What the body of work demonstrates

**The work runs on owned hardware.** Two GPU boxes, a model gateway, transcription, translation and
deck generation are self-hosted; commercial services appear only where a venue or a job requires
them.

**Problems are root-caused against real artefacts.** [Sovereign Translate](/projects/sovereign-translate)
traced blank values to a hybrid PDF whose filled-in fields were images. Action Tracker's first
deploys fixed what only DLCP could show, and Star traced 305 lost sessions to a prune that treated a
moved file as deleted.

**Delivery is planned in gated sessions.** Builds become roadmaps of one-context sessions, each
with a verification gate, and the practice ships as tooling, with an autopilot that runs sessions
unattended and stops wherever a person must decide.

**Claims come with numbers, including unflattering ones.** Star records that hybrid search could
not beat semantic search alone, that graph expansion hurt ranking and that fine-tuning added no
knowledge; RISE Interactive fixed its figures before explaining them.

**Privacy is built into the mechanism.** Action Tracker treats a database administrator as the
adversary and proves its confidentiality with a check that must catch a planted string, and Star
redacts names in its write path.

## Current focus

At the end of October the work centres on getting finished things into use. Action Tracker's pilot
release waits on one real-model evaluation. RISE Interactive's next phase is assessment rounds with
a private results email, and its recent work waits to be pushed and deployed. SLS 2026's summit is
over, with the week's synthesis still to become slides. Compass's proposal and capture-first
rollout, Runsheet's production click-throughs and findserver's acceptance run, blocked by endpoint
security software on the build machine, are the other open fronts.
