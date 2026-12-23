---
kind: project-brief
title: cc-star-skills
project: cc-star-skills
sessions_through: 2026-12-01
generated: 2026-12-23
---

## What it is

cc-star-skills is Kam's public marketplace of Claude Code plugins, each installed and toggled on its
own. `planning` splits a large goal into sessions that fit one context window and runs them,
unattended if wanted; `copilot` embeds a tool-calling AI copilot in a web app; `showcase` turns one
tour file into a narrated film, a live demo and an in-app tour. `user-guides` writes, illustrates
and publishes guides from a walk of the running app, `audit` walks a signed-in web platform
read-only and reports what it holds, and `flow` takes an idea to tested code.

## Evolution

The logs open on 9 July 2026, when `planning` gained autopilot, a bash loop that starts a fresh
`claude -p` for each session until the tracker shows nothing pending. `copilot` followed that month.
By late September `planning` could archive finished roadmaps, give each session its own model and
effort, and classify runs that make no progress; release 1.8.0 lowered its `opus` effort ratings for
Opus 5.5.

From October the larger additions were roadmaps run through `planning` itself, mostly by autopilot
with by-hand checkpoints. `showcase` took thirteen sessions (9–11 October) and was proved on Star,
which exposed six bugs. `user-guides` took twelve (20–21 November). Its skills scored 1.00 in their
evals, against 0.25–0.67 without them, and its publisher was proved on a mock Confluence before the
guides for Clarity and Campaign briefing tool went onto a real wiki.

`audit` took ten sessions on 27 November, including a trial in Chrome on an invented partner portal.
`/tidy-up`, the eighth `planning` skill, took nine, from 29 November to 1 December. It measures what
a project's sessions load, splits an overgrown `CLAUDE.md` into path-scoped rules and writes a
decision register. Replaying it against Campaign briefing tool's hand-made tidy-up showed that it
could not split hard-wrapped text, which was fixed before release 1.9.0. marvin-base and Compass
have since been tidied with it.

## Key decisions

- **An outer bash loop, not one inside Claude** — a skill cannot outlive its process, and a fresh
  process gives each session a clean context window. The tracker's status column is its only signal.
- **Classify a run before escalating it** — 8 of 42 runs in one real log moved nothing while
  reporting success, and the two that could still be examined had not failed because of the model,
  so a stronger one would only have cost more.
- **One plugin per toggle** — the marketplace switches whole plugins, not skills, so each job ships
  separately; `showcase` installs switched off.
- **Stop rather than guess** — a headless run that reaches a by-hand checkpoint records
  `Needs decision:` and ends, and headless archiving moves nothing, because with nobody to ask it
  could act on a default answer.
- **Cut text by script, never retype it** — `/tidy-up` moves rules by a checked map, then confirms
  that every name and rule is either kept or on a drop list, so nothing is lost silently.

## Current state

The logs stop at `planning` 1.9.0 on 1 December, and the repository is ahead of them: its manifest
lists `planning` 1.10.0, `copilot` 1.0.1, `showcase` 1.1.2, `user-guides` 1.0.1, `audit` 1.0.0 and
`flow` 0.1.0, all on GitHub. On 8 December three of them installed from there into a clean home
folder.

## Open threads

- The evals for `audit`, `/tidy-up` and batch archiving are written but have not been run.
- `audit` has been tried only on its own fixture: no real audit is logged yet, and its fallback for
  sites that refuse the code download is unproven in Chrome.
- Undecided: whether `/session` should read only the parts of a plan that its prompt cites.
