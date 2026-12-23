---
kind: theme
title: AI-assisted development
generated: 2026-12-23
---

This portfolio is itself evidence about how AI-assisted software gets built, because every session
in it was recorded by the practice it documents.

The method is session-based. A large build becomes a roadmap where each session fits one context
window, states its own verification gate and ends with a written summary of what was done, what was
decided and why, and what remains. [cc-star-skills](/projects/cc-star-skills) ships that practice as
Claude Code plugins. `planning` writes the roadmap, gives each session its own model and effort, and
can run the rest unattended, one fresh process per session. The others embed a copilot in an app,
film a product tour, write user guides, audit a web platform read-only, and take an idea to tested
code.

The record shows what that buys. [Clarity](/projects/action-tracker)'s 18-session first version ran
in one day in October, and a 20-session roadmap gave it a browser side panel in two days in
December. The [Campaign briefing tool](/projects/campaign-brief) started from Clarity's platform,
was on the corporate one the same day, and finished thirteen roadmaps in a month. Most of the [PLUTO
v2](/projects/pluto-v2) proposal was written in a day, and [Compass](/projects/gods-eye)'s harness
app in two.

It also shows the limits. Autopilot stops at anything only a person can do, such as a sign-off, a
production push or posting to a wiki, and writes down what it needs. In one real log 8 of 42 runs
had moved nothing while reporting success, so runs are now classified before a stronger model is
tried. And Clarity's side panel passed every gate before a code review and a walk in a real browser
found 26 more defects.

Context became something to manage in its own right. `/tidy-up` measures what every session loads
before it starts, and cut [marvin-base](/projects/marvin-base)'s root instructions from 46 KB to 20
KB by moving rules into files that load only where they apply.

In December the practice was taught. [Kill the vibe](/projects/kill-the-vibe), a training hour for
new Claude users, shows one app going through six steps: Idea, Show, Spec, Plan, Build, Keep.
[Star](/projects/star) closes the loop by reading the summaries back into a searchable database, and
this knowledge base is written from that record.
