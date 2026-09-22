---
kind: theme
title: Facilitation and serious games
generated: 2026-09-21
---

A cluster of recent projects builds software whose purpose is to run a room — leadership programmes, demos and workshops — where the failure mode is not a bug report but an audience watching it happen.

[Capacity Crunch](/projects/sls-2026) is the fullest expression. It is the Day-3 afternoon of a five-day senior-leadership programme, built as a real playable system rather than slides: a deterministic TypeScript rules engine and authored card deck driving four synchronised surfaces — projector stage, per-table station laptops, a presenter control cockpit and a phone companion — for about six tables at once. It began as an event operating system for a whole summit and narrowed, through three full game rewrites, into one well-made afternoon that also ships a print-and-play paper kit generated from the same content. Version 4 simplified the rules again and split the game into up to six self-run rooms, each with undo and bells so a room can run without a presenter. The same repo now also holds YODA Day 1, a case-study diagnosis room where tables build a board and an LLM coach challenges it, with unreleased evidence redacted from the prompt before the model ever sees it.

[Astrolabe](/projects/astrolabe-demo) attacks the same risk from the opposite direction. It stages an AI roadmap as 35 scripted scenes across four instruments, played against a fictional operator group, with nothing live at runtime — no models, no real data, no network — so the demo behaves identically every time. A second surface carries the real roadmap the fictional scenes illustrate, now editable in place over a SQLite documents store.

[Prediction Game](/projects/it_game) is the earlier ancestor: a real-time multiplayer mobile web game where leaders predict AI's impact and see how their views align with peers, with facilitator tooling for importing and reordering questions. [RISE Mini](/projects/rise-mini) packages a workshop instead of a game — a deliberately buggy starter app that participants repair using AI tooling. [JEH Insights](/projects/JEH-Insights) serves the presentation half, with a shared in-browser engine providing presenter mode, timers, notes and cross-tab sync.

The shared engineering conviction is that a live audience justifies determinism. Capacity Crunch's AI advisor streams from an internal inference box but carries a scripted fallback so it cannot fail on stage; Astrolabe removes the network entirely; the poker engine in [House Rules](/projects/pokeriment) varies everything about the product except the shuffle.
