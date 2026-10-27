---
kind: theme
title: AI-assisted development
generated: 2026-10-27
---

This portfolio is itself evidence about how AI-assisted software gets built, because every session
in it was recorded by the practice it documents.

The method is session-based. A large build becomes a roadmap where each session fits one context
window, states its own verification gate and ends with a written summary of what was done, what
was decided and why, and what remains. [cc-star-skills](/projects/cc-star-skills) ships that
practice as a Claude Code plugin: `/roadmap`, `/session`, `/wrapup`, `/handoff`, `/archive-roadmap`,
`/calibrate-roadmap` (which gives each session its own model and effort), and `/autopilot`, an outer
loop that runs a roadmap's remaining sessions unattended, one fresh process per session. Autopilot
stops by design at anything only a person can do, such as typing a sign-in code, approving a
storyboard or a palette, or a deploy that restarts a shared box. Those rows end ⛔ "Needs decision"
and are picked up interactively.

The record shows what that buys. [Action Tracker](/projects/action-tracker)'s 18-session first
version ran in one day, much of it headless. [Runsheet](/projects/runsheet)'s nine-session MVP was
built in a day, [Compass](/projects/gods-eye)'s 24-session roadmap in two, and
[findserver](/projects/findserver) in thirteen sessions on one day. Earlier, [ma-crm](/projects/ma-crm)
was ported to Cloudflare in five planned sessions in a day, [AI Registry](/projects/ai-registry)
took two days and seven gated sessions, and [Star](/projects/star) went from nothing to a parsed,
enriched dashboard over 526 sessions in a single day. [RISE Interactive](/projects/RISE-interactive)
shows the calibration in use: its design-spine sessions got the heaviest runtime and its
lesson-writing sessions the lightest, with parallel writers working from one brief and the review
kept central.

Speed stays repeatable because of the discipline around it. Scope is cut explicitly and recorded
as cut. Prototypes start cheap, and the move to a real backend is planned as its own phase.
Verification is part of each session: Action Tracker's sessions routinely ran an independent review
of the finished code before calling the gate, and its fix roadmaps wrote each regression test
first and watched it fail on the old code. When a later session finds an earlier one wrong, it
corrects the record rather than leaving a trap.

Star closes the loop by reading the summaries back: it ingests every `/wrapup` file into a
searchable database, and this knowledge base is written from that record.
