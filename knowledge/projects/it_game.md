---
kind: project-brief
title: Prediction Game
project: it_game
sessions_through: 2026-01-28
generated: 2026-07-28
---

**What it is** — Prediction Game is a real-time multiplayer mobile web game in which leaders make predictions about AI's impact and see how their perspectives align with their peers — a facilitated, gamified format for leadership events. It is a TypeScript monorepo (client, server, shared types) built with React and Node.js.

**Evolution** — The whole project spans ten days in January 2026 and its session records are commit roll-ups rather than narrative summaries. The first two days were the heavy build: 35 commits on 2026-01-19 laid down domain research, v1 requirements, a four-phase roadmap, the monorepo structure, and the real-time multiplayer engine; 30 more on 2026-01-20 delivered phase 3 — scoring types and calculation utilities, score tracking in the session store, a QuestionImport component with JSON validation, and a QuestionSelector with checkbox selection and drag-to-reorder — plus production-hardening work. The remaining four sessions were short refinement passes: look-and-feel improvements and a changelog (2026-01-22), fixes for stuck player input and text responses not displaying (2026-01-23), question loading and more versatile input options (2026-01-26), and finally a fix to the event data export (2026-01-28).

**Key decisions** — No `decisions` fields were captured for this project's sessions, so rationale is not recorded; the commit history does document the choices themselves:
- A monorepo with client, server, and shared type packages, so the real-time client and server share one set of game/player types.
- A docs-first, phased build: domain research, v1 requirements, and a four-phase roadmap were committed before feature code, and each phase got its own research and plan documents.
- Question management built around facilitator tooling — JSON-validated question import and a drag-reorderable selector — rather than hardcoded question sets.
- Score tracking folded into the existing SessionStore with dedicated calculation utilities, keeping scoring server-side with the session state.

**Current state** — The game reached a playable, facilitator-ready state within its ten-day build: real-time multiplayer sessions, question loading and selection, player predictions with scoring, charts for revealing results, and event data export for downstream analysis. The last recorded work (2026-01-28) fixed that export, which suggests the game was actually being used for events. No deployment details are recorded in the sessions.

**Open threads**
- No `remaining_work` was recorded in any session, so there are no documented open items; activity simply stops after the export fix.
- The roadmap defined four phases and the recorded commits cover through phase 3 plus hardening — whether a phase 4 remained planned or was folded into the polish sessions is not captured in the data.
