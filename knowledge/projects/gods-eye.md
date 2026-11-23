---
kind: project-brief
title: Compass (with Vitals)
project: gods-eye
sessions_through: 2026-11-23
generated: 2026-11-23
---

## What it is

Compass is a demo-grade prototype of three ways to run an iGaming operator's weekly management
rhythm: The Rhythm (meeting-led), Command Centre (map-led) and The Analyst (chat-led), one Next.js
app on a shared core. The repo also holds the Vitals harness (`pnpm vitals`), which turns the
organisation's weekly meetings (Vitals) into a record checked against the team's wiki write-ups,
and which now feeds the 1 December go-or-not-yet checkpoint.

## Evolution

Compass was built on 23–24 September 2026 from a 24-session roadmap, mostly by autopilot,
and later given presenter mode and tours. In October a dry run of a new meeting format reshaped the
rollout into one capture-first plan, and observation began with recordings from 26 October.

From 5 to 12 November the observation tooling became the harness: four grounded extraction passes,
pairing with the wiki, reviewed sheets, action lists, views and the meeting numbers. Mid-November
the team agreed a 66-metric canon through an aliases sheet written for them.

A checkpoint roadmap then made review optional: every meeting now lands in an automatic record
checked against the wiki, and `checkpoint` writes the December pack and a build brief,
each claim citing items. A five-session conferencing roadmap connected the meeting tool's API: an
admin-approved app plus the user's sign-in, a catch-up that saved 72 meetings before the tool's
30-day window closed, and attendance and speaker labels from its transcripts.

A steady-state roadmap (21 November) removed the demo's film, voice and rehearsal tooling and made
bare `pnpm vitals` a safe Monday routine: pre-flight checks, a single-writer lock, snapshots with
byte-exact restore, honest exit codes and a short read-out. On 23 November the December deck and
two wiki pages were rewritten.

## Key decisions

- **One app, three concepts on a shared core**: separate prototypes would drift, and one core keeps
  insights and figures the same in all three.
- **Scripted, grounded AI behind a model seam, cached at the model boundary**: the demo runs
  offline, the on-prem model swaps in with no UI change, and the harness reuses the replay cache
  so a re-run asks nothing.
- **The wiki as the check, not a reviewer**: an automatic record over every meeting, with reviewed
  rows winning per item, because the review backlog would otherwise leave most meetings uncounted.
- **Settle from the evidence rather than walk `confirm`**: meeting codes, wiki cells and the tool's
  participant lists settle rows directly, each marked, so nothing holds a meeting back.
- **Outward steps stay with Kam**: posting to the wiki needs `COMPASS_WIKI_WRITE=1`, and
  unattended sessions leave live runs and deletions as open items for Kam.

## Current state

The demo still deploys as one Docker container on the devserver. The harness's checkpoint and
conferencing roadmaps are done, and steady-state Sessions 1–7 have passed; `pnpm verify` passes
at 1,561 tests. The pack's condition 1 stands at 56 of 87
sessions recorded and written up (64 %, 5 short of 70 %); condition 3 is met, condition 4 not
yet. Steady-state Session 8, a real Monday run, is blocked until Kam runs it, and it gates
the next roadmap, a harness app.

## Open threads

- **Kam's live runs:** W48 by bare `pnpm vitals`, W49 arriving by itself, and the checkpoint
  re-run on 30 November or 1 December with the go or not-yet call.
- **Posting switched on:** set the wiki write switch and confirm a second run sends nothing.
- **The December deck and wiki pages:** bracketed figures and gaps wait on the 30 November pack.
- **Loose data items:** two moved-header re-extractions on the VPN, the hand-backups snapshot, and
  five canon definitions still with the team.
