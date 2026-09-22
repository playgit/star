---
kind: theme
title: AI-assisted development
generated: 2026-09-21
---

This portfolio is itself evidence about how AI-assisted software gets built, because every session in it was recorded by the practice it documents.

The method is session-based. Large builds are decomposed into roadmaps where each session fits one context window, states its own verification gate, and ends with a written summary of what was done, what was decided and why, and what remains open. The results are visible in the record: the [AI Registry](/projects/ai-registry) built across seven gated sessions in two days; the [ma-crm](/projects/ma-crm) Cloudflare port executed as five planned sessions in a single day; [gx10-platform](/projects/gx10-platform) reaching production through a seven-session roadmap ending in a planned-outage cutover; [House Rules](/projects/pokeriment) following an audited fifty-session plan.

That practice was then extracted into tooling. [cc-star-skills](/projects/cc-star-skills) is a Claude Code plugin marketplace whose `planning` plugin ships the skills themselves — `/roadmap`, `/session`, `/wrapup`, `/handoff`, `/archive-roadmap` — plus `/autopilot`, a loop that runs a roadmap's remaining sessions unattended, one fresh process per session, until the tracker completes or a gate fails. Version 1.6.0 added `/calibrate-roadmap`, which gives each session its own model and effort, and taught autopilot to classify a stalled run before retrying or escalating, because the real stalls were cut-off or early-yielding runs that a bigger model would not have fixed. The loop is used in anger: three sessions of the [gx10-platform](/projects/gx10-platform) long-context benchmark ran unattended under autopilot on the GPU box. Its `copilot` plugin does the same for a different repeated task: embedding a tool-calling assistant into an existing web app.

[Star](/projects/star) — this dashboard — closes the loop by reading the session summaries back. It ingests every `/wrapup` file across both source trees into SQLite, enriches them with a local model, and serves a dashboard and copilot over the result. It excluded itself until September 2026, when hostname redaction in the write path made its own sessions safe to index; the knowledge base you are reading now is written by that pipeline's laptop-side half.

A consistent discipline shows up in the session records themselves: verification is treated as part of the work rather than a follow-up. Multiple sessions are entirely audit passes — one ran parallel agents doing AST-normalised, function-by-function equivalence checks of a refactor against its pre-refactor baseline, which caught a wiring bug that had silently disabled an entire feature. Fixes get regression tests proven to fail against the pre-fix code by temporary revert.
