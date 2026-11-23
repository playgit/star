---
kind: project-brief
title: cc-star-skills
project: cc-star-skills
sessions_through: 2026-11-21
generated: 2026-11-23
---

## What it is

cc-star-skills is Kam's Claude Code plugin marketplace, public on GitHub; each plugin installs and toggles on its own. It ships four: `planning` (seven skills for multi-session build plans plus the `autopilot.sh` runner), `copilot` (a `/build-copilot` wizard for embedding a tool-calling AI copilot in a web app), `showcase` (scripted, narrated tours turned into a film, a live demo and an in-app tour) and `user-guides` (end-user guides written from a walk of the running app, illustrated and published to Confluence or HTML).

## Evolution

It began in July 2026 with autopilot, a bash loop that relaunches `claude -p "/planning:session <plan-dir>"` until the tracker shows nothing pending. Summer added `--branch` and `--effort`, the `copilot` plugin, `/archive-roadmap` (v1.5.0) and cost-aware per-session profiles from `/calibrate-roadmap` (v1.6.0); v1.8.0 moved the `opus` effort one step lower for Opus 5.5.

October was `showcase`, a thirteen-session roadmap run mostly under autopilot, with Star as the proving ground; 1.0.0 shipped on 11 October.

November was `user-guides`, a twelve-session roadmap run on 20–21 November. It began with a shared `guides.json` contract and a spike showing eval-format runs cannot reach a local server, so walk cases became scripted `claude -p --plugin-dir` runs. `write-guides` (interview, walk, refresh, adopt) came next, then `wiki-guides`: a per-project screenshot script, a converter to Confluence storage format and HTML, and a publisher proved against a local mock of Confluence Data Center. Both skills scored 1.00 in their evals against no-skill baselines of roughly 0.25–0.67. Autopilot stopped at the by-hand checkpoints as designed. Clarity's six guides then went to a real Data Center wiki, which showed two things the mock had not: fixed image widths are never shrunk, and the banner was unwanted. Release 1.0.0 followed, and campaign-brief's adopted guides (38 retaken pictures, republished in place) produced the 1.0.1 patch.

## Key decisions

- **An outer bash loop, not an in-Claude loop**: a skill cannot outlive its process, and a fresh `claude -p` per session gives each one a clean context window. The TRACKER emoji column stays the loop's only signal, because the session skill guarantees no exit code.
- **Effort ratings belong to a model, not an alias**: on Opus 5.5, `medium` matches Opus 5's `high` in about half the tokens.
- **One HTML reader for both walk modes and the shots**, rather than a DOM script plus a parser, so outlines and fingerprints agree by construction and a retake fires only for screens that changed.
- **Detect "untouched" pages from the publisher's own version message, not a new contract field**: any wiki edit creates a version without it, and it also recovers a publish whose report was never recorded. The publisher refuses Cloud and unidentified wikis and writes nothing before every foreign or edited page is confirmed.
- **One plugin per toggle**: marketplace toggles are per plugin, so `copilot`, `showcase` and `user-guides` each ship separately.

## Current state

`planning` is at v1.8.0, `showcase` at 1.0.0, `copilot` unchanged, and `user-guides` at 1.0.1 locally (1.0.0 is tagged, pushed to both remotes and enabled by default in the marketplace). Clarity's and campaign-brief's guides are published on a real wiki, each with a republish that sends nothing.

## Open threads

- Push `main` and the `user-guides--v1.0.1` tag, then `/archive-roadmap` the user-guides and showcase plans.
- Known `user-guides` limits: the crawl counts each id or query variant as its own screen, `--record` is code-path only, `checked` status can go stale, and Confluence sorts guide pages alphabetically.
- Autopilot follow-ups: auto-resume of yielded or needs-human runs, a "too big, split it" hint, a `--max-budget-usd` passthrough, and re-rating older roadmaps for Opus 5.5.
- The plugin has no icon; `claude plugin validate` warns but does not block.
