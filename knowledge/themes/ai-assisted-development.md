---
kind: theme
title: AI-assisted development
generated: 2026-11-23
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
storyboard, or a deploy that restarts a shared box. In November a fourth plugin, `user-guides`, wrote end-user
guides from a walk of the running app and published them to a Confluence wiki; Clarity's and the
Campaign briefing tool's guides were its first.

The record shows what that buys. [Clarity](/projects/action-tracker)'s 18-session first version ran
in one day in October, much of it headless, and was followed by an eleven-session fix roadmap and an
eleven-session UX roadmap within the month. In November the [Campaign briefing
tool](/projects/campaign-brief) logged 49 sessions in five days, mostly under autopilot, and reached
the corporate Kubernetes platform on its first day because it started from Clarity's platform, web
shell and chart rather than from scratch. [Compass](/projects/gods-eye)'s 24-session roadmap took two
days, and its Vitals harness ten sessions in a week. [Runsheet](/projects/runsheet)'s nine-session
MVP, [findserver](/projects/findserver)'s thirteen sessions and the [StackLink
demo](/projects/agent-poker-demo)'s seven-session sales prototype each took a day.
[RISE Interactive](/projects/RISE-interactive) shows the calibration in use: design-spine sessions got
the heaviest runtime and lesson-writing sessions the lightest, with parallel writers working from
one brief and the review kept central.

Speed stays repeatable because of the discipline around it. Scope is cut explicitly and recorded
as cut. Verification is part of each session: Clarity's sessions ran an independent review of the
finished code before calling the gate, and its fix roadmaps wrote each regression test first and
watched it fail on the old code. The Campaign briefing tool held its rebuild to a parity oracle that
replays the original prototype. When a later session finds an earlier one wrong, it corrects the
record rather than leaving a trap.

[Star](/projects/star) closes the loop by reading the summaries back: it ingests every `/wrapup` file
into a searchable database, and this knowledge base is written from that record.
