---
kind: project-brief
title: Compass (with Vitals)
project: gods-eye
sessions_through: 2026-11-12
generated: 2026-11-16
---

## What it is

Compass is a demo-grade prototype of three ways to run an iGaming operator's weekly management
rhythm, built from an executive brief asking for "Compass/Vitals" (Vitals is the organisation's
name for its weekly meeting and BI report). One Next.js app on a shared core carries The Rhythm
(meeting-led), Command Centre (map-led) and The Analyst (chat-led). Since November the repo also
holds the Vitals harness (`pnpm vitals`), which turns the organisation's recorded meetings into a
reviewed record.

## Evolution

Compass was built on 23–24 September 2026 from a 24-session roadmap, mostly by autopilot: the core
first, then the three concepts, each ending in its own monthly output (a board pack, an A3
one-pager, a memo). Live turns on Wanda were slow, so a hardening pass added a replay cache. A
second roadmap added presenter mode, tours and narration, and was archived at its first review
checkpoint.

In October, a dry run of a new meeting format found two cadences, so Compass's first users became
the scrum owners and the scribe, and the rollout proposal and deck were rewritten into one
capture-first plan.

Observation began with recordings from 26 October, and the kit's tooling became the Vitals
harness, built from 5 to 12 November. It extracts items in four model passes, each grounded in a
transcript line, pairs meetings with the team's wiki write-ups, and turns reviewed sheets into an
append-only `record.jsonl`. From that it builds returned pages, action lists, four views, the
meeting numbers D, U, C and M, and captioned stills of shared screens.

## Key decisions

- **One app, three concepts on a shared core** — separate prototypes would drift; one core keeps
  insights and figures the same in all three.
- **Scripted, grounded AI behind a model seam** — the scripted model sees only the prompt and tool
  results, so the demo runs offline and `qwen3.8-27b` swaps in with no UI change; an ungrounded
  figure falls back to the template.
- **Replies cached at the model boundary, not the turn** — tools and grounding still run live, so
  off-script questions stay correct; the harness reuses `replayTurn`, so a re-run asks nothing.
- **Observe first, then capture first** — the CEO named the risk of designing reporting before
  the meetings are understood, and the dry run's pain was memory, not numbers.
- **Drafts go only to wiki pages the harness owns** — ownership is enforced in code; uptake counts only rows new since a post.

## Current state

Each concept runs the whole loop to a published PDF and share link, deployed as one Docker
container on the devserver (port 3030); live turns on Wanda take 31 s to 3 minutes. The plan puts
Compass in the room on 7 December.

The harness is 10 of 12 sessions built. It re-extracted 41 meetings into 3,777 items at 99.8 %
grounding and recalled 21 of the proposal's 28 rules in calibration; `pnpm verify` last passed at
1,305 tests. Two meetings are reviewed and their action lists posted to the wiki as drafts
(87 % of the team's W45 rows covered, verdict "not yet").

## Open threads

- **The conferencing roadmap (five sessions) is next:** recordings and speaker-labelled transcripts
  through the tool's API; Vitals Sessions 11–12 follow.
- **The user's walks:** `confirm crops`, `confirm aliases` and approving the prompt set.
- **The review backlog:** about 40 sheets wait; the verdict needs two paired meetings at 80 %.
- **How D is measured:** extraction gives `minutes` on almost no dispute item, so D reads 0.
