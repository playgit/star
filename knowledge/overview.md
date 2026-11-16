---
kind: overview
title: Portfolio overview
generated: 2026-11-16
---

## What this portfolio is

This is the tracked software output of one person, Kam, working AI-assisted across everything in
`~/_Dev` and `~/_PRJ`. Every working session ends with a `/wrapup`-style summary, and those
summaries are ingested into the database this dashboard and its copilot sit on. The record holds
1,700 sessions over 236 active days, from December 2025 to 16 November 2026, across 121 non-fork
projects, 74 of which have recorded sessions.

By category the non-fork projects split into Developer Tooling (34), Enterprise Apps (28),
Infrastructure (13), Meetings & Speech (10), Prototypes/POCs (9), AI Platform (8) and Knowledge &
RAG (7), with smaller clusters in standards, browser extensions and analytics. The recurring stack
is Docker (64 projects), Node.js (58), TypeScript (47), Python (42) and React (42), with Next.js,
Express and FastAPI as the main application frames and SQLite or PostgreSQL behind them.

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

**September 2026: measurement and hardening.** The busiest month, at 367 sessions. Star became a
15-session course in retrieval, then redacted hostnames and people's names. SLS 2026's game reached
v5, and [Runsheet](/projects/runsheet) and [Compass](/projects/gods-eye) were each built in a day or
two.

**October 2026: real rooms and real platforms.** 291 sessions, as the work met its users.
[Clarity](/projects/action-tracker), the inbox-to-actions app first called Action Tracker, logged all
118 of its sessions in the month: a first version in a day, then a deploy to the corporate
Kubernetes platform (DLCP), a pilot, a UX roadmap and a readiness review. SLS 2026 ran a five-day
senior-leadership summit from 19 to 23 October. [RISE Interactive](/projects/RISE-interactive) took
its CIO rollout through a pilot and reached 29 roles, and at the month's end
[ArtisanX](/projects/artisan) opened as the planning workspace for the group's enterprise stack.

**November 2026: the platform pays off.** 96 sessions by the 16th. The [Campaign briefing
tool](/projects/campaign-brief) logged 49 sessions in five days: it cloned Clarity's platform, web
shell and chart, reached DLCP on its first day, and had 1.5.0 live by the fourth. Compass gained the
Vitals harness, which turns an executive team's recorded meetings into a reviewed, line-grounded
record. RISE Interactive built assessment rounds with snapshot emails and began a content refresh.
ArtisanX turned conversations with the CEO and the CIO into a Commander's Intent, and
[auto-ontology](/projects/auto-ontology) started moving a fork of NVIDIA's Auto-Ontology onto the
on-prem models.

## What the body of work demonstrates

**The work runs on owned hardware.** Two GPU boxes, a model gateway, transcription, translation and
deck generation are self-hosted; commercial services appear only where a venue or a job requires
them.

**Problems are root-caused against real artefacts.** [Sovereign Translate](/projects/sovereign-translate)
traced blank values to a hybrid PDF whose filled-in fields were images, Clarity's first deploys
fixed what only DLCP could show, and Star traced 305 lost sessions to a prune that treated a moved
file as deleted.

**Rebuilds are proven against what they replace.** The Campaign briefing tool compares every engine
result byte for byte with the prototype's recorded output, and checked its 144 translated field
conditions with 62,871 differential comparisons. Compass's
harness grounds each extracted meeting item in a transcript line: 99.8% of 3,777 items on its last
run.

**Claims come with numbers, including unflattering ones.** Star records that hybrid search could
not beat semantic search alone, that graph expansion hurt ranking and that fine-tuning added no
knowledge. Compass's harness gave its own verdict as "not yet".

**Privacy is built into the mechanism.** Clarity treats a database administrator as the adversary,
RISE Interactive's snapshot emails use words rather than scores and suppress groups under five, and
Star redacts names in its write path.

## Current focus

In mid-November most fronts wait on a release or a person. RISE Interactive's 4.6.0 is cut but not
pushed. Clarity's post-1.4.0 work waits on a push and its real-model evaluation. The Campaign
briefing tool's live smoke test needs a second person. Compass has a conferencing roadmap next and a
date in the room on 7 December. ArtisanX's proposed decisions go to the CEO and the CIO in the week of 16 November,
and its review site needs a redeploy. On the devserver, the backup timer was never installed, so
nothing has been backed up since 17 August.
