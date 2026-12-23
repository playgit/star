---
kind: project-brief
title: AI Hub
project: ai-hub
sessions_through: 2026-12-03
generated: 2026-12-23
---

## What it is

AI Hub is an internal learning and portfolio platform: a lesson reader over RISE Interactive content
with a floating AI chat, a runnable prompt-template engine, and a Grid/Board/List portfolio explorer
with admin editing. It is a Vite + React SPA with a bundled Express + better-sqlite3 server, and its
HTML demo uploads now also host the team's surveys and sign-up forms.

## Evolution

It began on 5 April 2026 as a client-only shell mapping 56 repos to the products in the
orchestration briefs, with mocked AI tools. The same day it became the portfolio's admin tool,
lifting the kanban board from [poc-show](/projects/poc-show). April added an embedded reader for
[RISE Interactive](/projects/RISE-interactive) lessons with "Try in Chat" buttons, a redesign and a
role-based training catalogue. By late April the chat streamed from the internal model gateway,
grounded in the open lesson, and the Experiment page ran prompt templates with typed fields.

On 1 May the poc-show backend was absorbed, which let one container serve the app and its data. June
added HTML demos with an injected `window.storage` bridge, and a leadership-summit survey ran on it.

Four quiet months followed. Since November the work has been in the tooling around the demo path: a
`/survey` project skill that builds each survey from a short JSON definition through one shared
engine. Every real survey since has taught the engine something it could not do. A sign-up form for
a GPU show and tell brought email checks and one-click lists; an office awards ballot brought a
type-ahead picker for up to 500 names; and a communications survey in December brought "please
specify" boxes and options that clear the others.

## Key decisions

- **Single admin tool, not a read-only shell** — the old edit UX was poor and one place to manage
  the portfolio was wanted; porting poc-show's proven kanban saved a rebuild.
- **better-sqlite3 over poc-show's sql.js** — the synchronous API removes the flush-after-write
  pattern, and the identical file format let the existing database boot without a migration.
- **One survey engine with a live lock, over forked forms** — each earlier form was an
  800–1,600-line bespoke copy that had to be re-checked by hand. Answers are stored as option
  numbers and lists only grow at the end, so rewording never breaks what people already sent.
- **New survey features are options, not new question types** — a type would need its own panel, CSV
  and report code, and the live lock refuses type changes.
- **The test restates the engine's rules instead of importing them** — a bug in either then fails
  loudly, where shared code would agree with itself.

## Current state

It runs as one container on the devserver and owns the database and demo files poc-show once held.
No session has built the identity phase planned in April, and none records a change to the app
itself after July. The survey engine's self-test passes all 63 checks. The GPU sign-up form was
uploaded in November; the awards ballot and the communications survey were built and checked, but
not uploaded when their sessions ended. The ballot's staff list keeps it out of git, so its only
copy is local.

## Open threads

- Upload the communications survey once its wording is agreed, then mark it live so the lock
  protects its answers.
- The awards ballot: upload it, and download its results before the project is ever deleted.
- Mark the GPU sign-up form as live. The engine has changed since, so rebuilding it would no longer
  match the uploaded file.
- Confirm that the production build picked up the model key; no session after July records it.
