---
kind: overview
title: Portfolio overview
generated: 2026-12-23
---

## What this portfolio is

This is the tracked software output of one person, Kam, working AI-assisted across everything in
`~/_Dev` and `~/_PRJ`. Every working session ends with a `/wrapup`-style summary, and those
summaries are ingested into the database this dashboard and its copilot sit on. The record holds
2,109 sessions over 264 active days, from December 2025 to 23 December 2026, across 137 non-fork
projects, 82 of which have recorded sessions. The dashboard's raw count is 2,194, because two copied
repositories repeat logs that belong to others.

By category the projects split into Developer Tooling (39), Enterprise Apps (31), Infrastructure
(14), Prototypes/POCs (13), Meetings & Speech (10), AI Platform (9) and Knowledge & RAG (7), with
smaller clusters elsewhere. The recurring stack is Docker (72 projects), Node.js (63), TypeScript
(52), Python (50) and React (45), with Next.js, Express and FastAPI as the main application frames
and SQLite or PostgreSQL behind them.

## The arc of the work

**December 2025 – March 2026: foundations and sprints.** The [RISE Framework](/projects/RISE), a
strategy repo for AI-era software execution, came first. [IT Asset
Consolidator](/projects/it-assets) and [Summit](/projects/summit) each reached v2.0,
[NexusOS](/projects/nexusos) began, and the speech work started with
[Parakeet](/projects/parakeet-diarized) and [TransMeet](/projects/transmeet).

**April – June 2026: platform building.** [marvin-base](/projects/marvin-base) brought up the
four-GPU platform (Wanda). [transmeet-server](/projects/transmeet-server) split from its extension,
[AI Hub](/projects/ai-hub) became the internal shop window, and June added the [M&A
CRM](/projects/mama) and the [AI Registry](/projects/ai-registry).

**July – August 2026: games, demos and a second GPU box.** [House Rules](/projects/pokeriment) built
a poker platform on one deterministic engine and [Astrolabe](/projects/astrolabe-demo) staged an AI
roadmap as 35 offline scenes. [gx10-platform](/projects/gx10-platform) gave a DGX Spark a front
door, [Star](/projects/star), this dashboard, was built in a day, and
[cc-star-skills](/projects/cc-star-skills) began with its autopilot loop.

**September 2026: measurement and hardening.** The busiest month, at 367 sessions. Star became a
15-session course in retrieval, then redacted hostnames and people's names, and
[Compass](/projects/gods-eye) was built in two days.

**October 2026: real rooms and real platforms.** 309 sessions, as the work met its users. [SLS
2026](/projects/sls-2026) ran a five-day senior-leadership summit.
[Clarity](/projects/action-tracker), an inbox-to-actions app, went from first version to a release
on the corporate Kubernetes platform (DLCP) within the month, and [RISE
Interactive](/projects/RISE-interactive) piloted its CIO rollout.

**November 2026: the platform pays off.** 258 sessions. The [Campaign briefing
tool](/projects/campaign-brief) cloned Clarity's platform and reached DLCP on its first day. Compass
gained the Vitals harness, which turns recorded weekly meetings into a record checked against the
team's wiki, and [ArtisanX](/projects/artisan) set out the group's enterprise stack.

**December 2026: in weekly use.** 231 sessions by the 23rd, 55 of them on the 10th, the busiest day
on record. Clarity went beyond email with a browser side panel, the Campaign briefing tool began
making its Jira tickets itself, and Compass's harness became an app that runs the real weekly
routine. Applications left the GPU box for DLCP while the models stayed, starting with
[Translate](/projects/translate), and [wanda-gpu-2](/projects/wanda-gpu-2) ran three evaluation
rounds before changing the model behind it. The second GPU box, [gx10](/projects/gx10), became the
test bench: four new models since November, the latest running three days after its release. Two
projects were about how others should build: the [PLUTO v2](/projects/pluto-v2) proposal and [Kill
the vibe](/projects/kill-the-vibe), a training hour for new Claude users.

## What the body of work demonstrates

**The work runs on owned hardware.** Two GPU boxes, a model gateway, transcription and translation
are self-hosted; commercial services appear only where a venue or a job requires them.

**Users' words drive the releases.** Most of the Campaign briefing tool's twelve follow-on roadmaps
answered the teams who use it, and 183 comments from meeting owners became the test for Compass's
drafts.

**Passing the gate is not the end of checking.** Clarity's side panel passed every test, then a code
review and a walk in a real browser found 26 more defects.

**Rebuilds are proven against what they replace.** The Campaign briefing tool compared every engine
result byte for byte with its prototype's, and Translate's remote OCR returned a scanned bill with
125 of 125 lines unchanged.

**Claims come with numbers, including unflattering ones.** Star records that hybrid search could not
beat semantic search alone, and that fine-tuning added no knowledge. The report behind the new
translation model says that it missed the bar by 0.01.

**Privacy is built into the mechanism.** Clarity treats a database administrator as the adversary,
RISE Interactive's snapshot emails use words rather than scores, and Star redacts names in its write
path.

## Current focus

In late December much of the work waits on a person or a date. RISE Interactive's 4.9.0 and 4.10.0
are finished but not released. The Campaign briefing tool has its next release planned in eight
sessions, some of them waiting for answers. The watch on the new translation model ends on 25
December at the earliest, and the old model is switched off after it. Compass's last usability
session needs Kam, and no session records the outcome of its 1 December checkpoint. The skills
marketplace from PLUTO v2 waits for its maintainers. On the devserver, which came through a server
move intact, no routine backup has run since 17 August.
