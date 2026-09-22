---
kind: project-brief
title: cc-star-skills
project: cc-star-skills
sessions_through: 2026-09-17
generated: 2026-09-21
---

## What it is

cc-star-skills is a Claude Code plugin marketplace. Adding the marketplace registers a
catalogue, and each plugin installs or disables on its own. It ships two plugins: `planning`, a
set of seven multi-session build-planning skills (`/roadmap`, `/calibrate-roadmap`, `/session`,
`/wrapup`, `/handoff`, `/autopilot`, `/archive-roadmap`) plus the `autopilot.sh` runner, and
`copilot`, a single wizard skill (`/build-copilot`) that embeds a tool-calling AI copilot into an
existing web app.

## Evolution

The work began with one problem: each roadmap session needs a fresh context window, so
something outside Claude has to drive them. The first session added autopilot, a bash loop
relaunching `claude -p "/planning:session <plan-dir>"` until the tracker is clean, with
subscription-limit handling and a companion `/autopilot` skill. The next sessions widened it
with a `--branch` flag, full option documentation and an interactive option-picker. The
marketplace then grew sideways with the `copilot` plugin, packaged separately because Claude
Code toggles plugins, not individual skills. Autopilot gained an `--effort` passthrough in the
v1.3.0 release, and `/archive-roadmap` closed the roadmap lifecycle in v1.5.0. The latest
session, v1.6.0, made autopilot smarter about cost and failure: `/calibrate-roadmap` rates each
session's model and effort, and autopilot now classifies a no-progress run before deciding
whether to retry, stop for a human or escalate, based on a real autopilot log.

## Key decisions

- An outer bash loop rather than an in-Claude loop, because a skill cannot outlive its
  process and a fresh `claude -p` per session is exactly what the roadmap format wants.
- The TRACKER.md emoji column as the loop's only signal (⬜/🟡 pending, ✅ done, ⛔ stop),
  since the session skill guarantees no stdout sentinel or exit code. Later features kept this
  contract intact: runtime profiles live as YAML frontmatter on the session prompt files rather
  than a tracker column, and a new `Needs decision:` convention reuses ⛔.
- `copilot` as a standalone plugin rather than another planning skill, since marketplace
  toggle granularity is per-plugin.
- Archiving into a nested `.planning/archive/<slug>/` rather than a status flag: the depth-1
  discovery glob shared by `/session`, `/autopilot` and `autopilot.sh` stops matching, so one
  move hides the roadmap from all three with no code change.
- Classify a stalled run before escalating it, because the real no-progress runs that survived
  were non-model failures (a run cut off at a tool call, one that yielded early), where a bigger
  model would only have cost more. Experiments showed `AskUserQuestion` is not offered headless
  and a hook deny does not end a run, so needs-human detection keys on the final message.

## Current state

The planning plugin is at v1.6.0: per-session runtime profiles resolve flag > frontmatter >
default, and the no-progress ladder handles needs-human (exit 4 with a `--resume` hint),
environment failures, early yields and genuine stalls. It was verified against a stub `claude`
(51 unit and 78 end-to-end assertions plus a parser regression over real run files), but those
tests live outside the repo. `main` and the tags `planning--v1.6.0`, `planning--v1.4.0` and
`copilot--v1.0.1` are pushed to both remotes; v1.5.0 was never tagged. Users pick up changes
with `/plugin update`.

## Open threads

- Autopilot follow-ups: auto-resume of yielded or needs-human runs via `claude -p --resume`
  (needs a stale-context policy first), a "too big — split it" hint from `compact_boundary`
  counting, and a `--max-budget-usd` passthrough.
- Retrofit the live roadmaps in other projects with `/calibrate-roadmap` after updating.
- `/archive-roadmap` has still not been exercised end-to-end against a real finished roadmap.
- The `copilot` plugin's install and wizard flow have no recorded interactive smoke test, and
  its bundled design guide is a point-in-time copy with no link back to its source.
