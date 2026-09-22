---
kind: project-brief
title: Astrolabe
project: astrolabe-demo
sessions_through: 2026-09-12
generated: 2026-09-21
---

## What it is

Astrolabe is a staged, deterministic demo platform for a gaming group's AI roadmap: four
instruments (Ask the Data, The Reporting Factory, Knowledge and Agentic Context, Sovereign AI
Workbench) in one shell, played against Meridian Play Group, a fictional group shaped like the
real one. Nothing is live — no models, no real data, no network at runtime — so a presenter can
walk a room through 35 scenes that behave identically every time. Beside it sit the programme,
the real roadmap and backlog, and a documents-only pack mapping its 116 asks to harnesses.

## Evolution

It began as a 22-session roadmap over a frozen written brief: a Vite, React and TypeScript
single-file bundle with tokens and world facts typed from the pack, then a scene engine, a
presenter kit and hero scenes. A depth pass turned governance from prose into machinery — an
entitlement matrix, a session ledger, trust drawers, boundary scenes and tours — closing at `v1`.
The owner found that release convoluted, so the roadmap reopened for "conversation first": warm
openings, a stepper, per-persona briefings, shipped as `v1.1-conversation-first`. Work then
moved to the programme, which went from hand-typed TypeScript to a SQLite documents store with
an in-place editor, a zero-diff export round trip and shareable view state in URLs. The latest
turn followed the sponsor's steer not to prioritise the 116 asks yet but to understand them:
an enablers track clustered them into twelve harnesses plus a not-a-harness list.

## Key decisions

- A static single-file bundle with an optional Express container, rather than Postgres and
  Next.js, because a server-backed app could not run from `file://`.
- Facts live only in the brief pack and `src/world/`, with a lint failing the build on a rule
  sentence in a component, so refusals cannot drift from the matrix stating them.
- The programme became a sibling surface rather than a fifth door in the demo: the demo is
  fictional by contract and the programme is real, while one repo keeps tokens, server and
  test gate shared.
- The edit password moved from an environment variable into the store as a salted scrypt hash,
  so rotating write access no longer means editing a host file and restarting a container.
- The harness map uses twelve harnesses rather than an earlier attempt's nine, each item placed
  exactly once, so the counts are honest and the map checkable; it stays off the programme
  surface until the harnesses settle.

## Current state

Tagged `v1.1-conversation-first`. All 35 scenes walk, and `npm run check` is green at 355
Playwright tests alongside typecheck, copy and world lint, a fixture reconciler, a canary over
forbidden names, and axe. One Express server serves both surfaces from one container, backed by
SQLite on a volume, and the programme is editable in place behind a password. The `docs/` pack
places 95 items in twelve harnesses and 21 outside them, as a meeting page that opens from a
file, a machine-readable map, design briefs and a deck prompt; it sits outside the check gate.

## Open threads

- The harness meeting's choices are unanswered (does the review agent fold into the workbench;
  is intake and catalog a harness), and the deck is not yet produced.
- Once harnesses settle, any of it reaching the programme must go through the documents store
  and its export, never hand-edited data files.
- Deploying the editable programme to the devserver and proving persistence across restart and
  rebuild has never run: the laptop has no Docker daemon.
- The `--ink-faint` tone reads at 3.13:1 where the frozen brief mandates it; fixing it means
  amending the pack.
