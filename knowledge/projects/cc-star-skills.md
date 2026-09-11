---
kind: project-brief
title: cc-star-skills
project: cc-star-skills
sessions_through: 2026-09-11
generated: 2026-09-11
---

## What it is

cc-star-skills is a Claude Code plugin marketplace — adding the marketplace registers a
catalogue, and each plugin installs or disables on its own. It currently ships two plugins:
`planning`, a set of six multi-session build-planning skills (`/roadmap`, `/session`,
`/wrapup`, `/handoff`, `/autopilot`, `/archive-roadmap`), and `copilot`, a single wizard
skill (`/build-copilot`) that embeds a tool-calling AI copilot into an existing web app.

## Evolution

The work began with one problem: each roadmap session needs a fresh context window, so
something outside Claude has to drive them. The first session added autopilot — a bash loop
relaunching `claude -p "/planning:session <plan-dir>"` until the tracker is clean — plus
subscription-limit handling and a companion `/autopilot` skill. The next two sessions widened
it with a `--branch` flag, full option documentation, and an interactive option-picker. The
marketplace then grew sideways with the `copilot` plugin, packaged separately because Claude
Code toggles plugins, not individual skills. Attention returned to autopilot for an `--effort`
passthrough and the overdue v1.3.0 release, and the latest session closed the roadmap
lifecycle with `/archive-roadmap`, shipped as planning v1.5.0.

## Key decisions

- An outer bash loop rather than an in-Claude loop, because a skill cannot outlive its
  process and a fresh `claude -p` per session is exactly what the roadmap format wants.
- The TRACKER.md emoji column as the loop's only signal (⬜/🟡 pending, ✅ done, ⛔ stop),
  since the session skill guarantees no stdout sentinel or exit code to read.
- Reactive usage-limit handling always on, `--usage-check` opt-in, because the usage
  endpoint it queries is undocumented and reads the user's own OAuth token.
- `copilot` as a standalone plugin rather than a sixth planning skill, since marketplace
  toggle granularity is per-plugin — the only way to enable it independently.
- Archiving into a nested `.planning/archive/<slug>/` rather than a status flag: the depth-1
  discovery glob shared by `/session`, `/autopilot` and `autopilot.sh` simply stops matching,
  so one move hides the roadmap from all three with no code change.

## Current state

The planning plugin is at v1.5.0 with all six skills committed; autopilot is verified by
fixture and loop tests plus a real end-to-end run of a toy two-session roadmap. The copilot
plugin is committed but never smoke-tested through a live `/plugin install`. Distribution is
the marketplace itself — users pick up changes via `/plugin update`.

## Open threads

- Planning v1.5.0 is committed but untagged; the release needs
  `claude plugin tag plugins/planning`.
- `/archive-roadmap` has not been exercised end-to-end — this repo has no local
  `<slug>/TRACKER.md` to dry-run against.
- The `copilot` plugin's install and wizard flow still need an interactive smoke test; its
  bundled design guide is a point-in-time copy of the nexusos source with no link back.
- Whether `/handoff` should also carry the `**Roadmap:**` header field — it shares the
  `wrapup` template but its SKILL.md was not touched.
