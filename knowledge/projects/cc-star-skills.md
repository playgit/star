---
kind: project-brief
title: cc-star-skills
project: cc-star-skills
sessions_through: 2026-10-11
generated: 2026-10-27
---

## What it is

cc-star-skills is Kam's Claude Code plugin marketplace, public on GitHub; each plugin installs and toggles on its own. It ships three: `planning`, seven skills for multi-session build plans (`/roadmap`, `/calibrate-roadmap`, `/session`, `/wrapup`, `/handoff`, `/autopilot`, `/archive-roadmap`) plus the `autopilot.sh` runner; `copilot`, a `/build-copilot` wizard that embeds a tool-calling AI copilot into a web app; and `showcase`, which turns a scripted, narrated tour of a web app into a film, a live demo and an in-app tour.

## Evolution

It began in July 2026 with one problem: each roadmap session needs a fresh context window, so something outside Claude has to drive them. The first session built autopilot, a bash loop that relaunches `claude -p "/planning:session <plan-dir>"` until the tracker shows nothing pending. July and August added `--branch` and `--effort` flags (v1.3.0) and the `copilot` plugin, built around a design guide from NexusOS. In September `/archive-roadmap` retired finished roadmaps (v1.5.0), and v1.6.0 made autopilot cost-aware, with per-session model and effort profiles from `/calibrate-roadmap` and a classifier for runs that make no progress. Opus 5.5 broke nothing, but v1.8.0 moved the rubric's `opus` effort one step lower.

October was `showcase`, a thirteen-session roadmap run mostly under autopilot, which stopped at its by-hand checkpoints as designed. It built a Node/TypeScript toolkit: a tour format with narrative rules, an in-page runtime ported from gods-eye's Compass, a text-to-speech voice pipeline, screencast capture with mixdown and captions, and an in-app path. Star was the proving ground (a pitch film, a live demo, an in-app tour), and the six plugin bugs it surfaced were fixed in the plugin. Showcase 1.0.0 shipped on 11 October.

## Key decisions

- **An outer bash loop, not an in-Claude loop**: a skill cannot outlive its process, and a fresh `claude -p` per session gives each one a clean context window.
- **The TRACKER.md emoji column is the loop's only signal** (⬜/🟡 pending, ✅ done, ⛔ stop), because the session skill guarantees no sentinel or exit code. Later features kept it: profiles live in prompt frontmatter, `Needs decision:` reuses ⛔, and archiving hides a roadmap by moving it below the depth-1 discovery glob.
- **Classify a stalled run before escalating it**: the real no-progress runs were non-model failures (cut off at a tool call, yielded early), where a bigger model only costs more.
- **Effort ratings belong to a model; aliases do not**: on Opus 5.5, `medium` matches or beats Opus 5's `high` on repo work in about half the tokens.
- **One plugin per toggle**: marketplace toggles are per plugin, so `copilot` shipped as its own plugin rather than a skill inside `planning`; `showcase` ships disabled, opt-in per project.

## Current state

`planning` is at v1.8.0, `showcase` at 1.0.0 (its first published version), and `copilot` is unchanged. `main` and the tags are on GitHub; the second (GitLab) remote is still at planning v1.7.0. Autopilot takes each session's runtime from flag, frontmatter or default; a run that needs a human exits 4 with a `--resume` hint, and a genuine stall climbs to `max`, then the next model. Showcase's suite last counted 243 tests, and its four plugin evals pass.

## Open threads

- Push to the GitLab remote once it is reachable, then `/archive-roadmap` the showcase plan.
- Re-rate live roadmaps with `/calibrate-roadmap`: profiles calibrated for Opus 5 over-spend on Opus 5.5.
- Autopilot follow-ups since v1.6.0: auto-resume of yielded or needs-human runs, a "too big, split it" hint, and a `--max-budget-usd` passthrough.
- Showcase's motion-gap check reacts to host load, so films and tests need a quiet machine.
