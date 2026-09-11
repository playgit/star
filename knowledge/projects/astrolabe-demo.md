---
kind: project-brief
title: Astrolabe
project: astrolabe-demo
sessions_through: 2026-08-26
generated: 2026-09-11
---

## What it is

Astrolabe is a staged, deterministic demo platform for a gaming group's AI roadmap: four instruments (Ask the Data, The Reporting Factory, Knowledge and Agentic Context, Sovereign AI Workbench) in one shell, played against Meridian Play Group, a fictional group shaped like the real one. Nothing is live — no models, no real data, no network at runtime — so a presenter can walk a room through 35 scenes that behave identically every time. A second surface, the programme, carries the real roadmap, backlog and priorities the fictional scenes illustrate.

## Evolution

It began as a 22-session roadmap over a frozen written brief: a Vite, React and TypeScript single-file bundle with tokens and world facts typed from the pack, then a scene engine, a presenter kit and the four modules' hero scenes to a showable milestone. Full scene coverage followed, then a depth pass that turned governance from prose into machinery — an entitlement matrix, a session ledger, trust drawers, boundary scenes, hands-free tours and a notes API — closing at `v1` behind a whole-platform acceptance and accessibility gate. Using that release one to one, the owner found it convoluted, so the roadmap reopened for "conversation first": warm openings on each scene's payoff, a stepper, per-persona briefings and a find-a-moment field, layered over the engine and shipped as `v1.1-conversation-first`. Work then moved to the programme, which went from hand-typed TypeScript to a SQLite documents store with an in-place editor and a zero-diff export round trip.

## Key decisions

- A static single-file bundle with an optional Express container, rather than a Postgres and Next.js stack, because nothing is stored and a server-backed app could not run from `file://`.
- Facts live only in the brief pack and `src/world/`, with a lint failing the build on a rule sentence in a component, so every rendering follows one edit and refusals cannot drift from the matrix stating them.
- The automatic run holds at the sign-off bar instead of approving its own draft, because the scene's argument is that a person approves.
- The programme became a sibling surface rather than a fifth door in the demo: the demo is fictional by contract and the programme is real, while one repo keeps tokens, server and test gate shared.
- The edit password moved from an `EDIT_TOKEN` environment variable into the store itself as a salted scrypt hash, so rotating write access no longer means editing a host file and restarting a container.

## Current state

Tagged `v1.1-conversation-first`. All 35 scenes walk, and `npm run check` is green at 355 Playwright tests alongside typecheck, copy and world lint, a reconciler asserting every fixture's arithmetic, a canary over forbidden names, and axe. One Express server serves both surfaces from one container, backed by SQLite on a volume, and the programme is editable in place behind a password. Both bundles open from a file with no network requests.

## Open threads

- Deploying the editable programme to the devserver and proving persistence across restart and rebuild has never run: the laptop has no Docker daemon.
- The owner's scoring pass with lane owners is outstanding: 69 of 116 items want a value and 72 a complexity, and the Now placements need confirming.
- The `--ink-faint` tone reads at 3.13:1 where the frozen brief mandates it for the disclaimer and the LATER outline; fixing it means amending the pack.
- The projector check on real hardware cannot be automated, and the real group and operator names still need adding to the local canary list before a showing.
