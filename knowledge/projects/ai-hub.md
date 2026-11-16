---
kind: project-brief
title: AI Hub
project: ai-hub
sessions_through: 2026-11-10
generated: 2026-11-16
---

## What it is

AI Hub is an internal learning and portfolio platform: a lesson reader over RISE-interactive
content with a floating AI chat, a runnable prompt-template engine, and a Grid/Board/List
portfolio explorer with admin editing. It is a Vite + React SPA with a bundled Express +
better-sqlite3 server, and its HTML demo uploads now also host the team's surveys and sign-up
forms.

## Evolution

It began on 5 April 2026 as a client-only shell mapping 56 repos to the products in the
orchestration briefs, with mocked AI tools. The same day it became the portfolio's admin tool,
lifting the kanban board from [poc-show](/projects/poc-show). April added public endpoints in
[RISE-interactive](/projects/RISE-interactive), an embedded lesson reader with "Try in Chat"
buttons, a redesign and a role-based training catalog. By late April the chat streamed from an
internal LiteLLM/Qwen3 endpoint, grounded in the open lesson through its system prompt, and the
Experiment page was a template engine with typed fields and `{{variable}}` placeholders.

On 1 May the poc-show backend was absorbed, retiring that service. June added HTML demos with an
injected `window.storage` bridge; the SLS survey ran on it, with a hidden admin panel, CSV export
and a real wipe. In July the endpoint began requiring a key, and a real one was wired in.

Four quiet months followed. In November the work moved from the app to tooling around its demo
path: a `/survey` project skill that builds every survey from a JSON definition through one shared
`engine.html`, a git-tracked but undeployed `surveys/` folder and the repo's first `CLAUDE.md`.
The next day the first engine-built form went live: a registration form for the Wanda-2-GPU show
& tell on 18 November.

## Key decisions

- **Single admin tool, not a read-only shell** — the old edit UX was poor and one place to manage
  the portfolio was wanted; porting poc-show's proven kanban saved a rebuild.
- **better-sqlite3 over poc-show's sql.js** — the synchronous API removes the flush-after-write
  pattern, and the identical file format let the existing database boot without a migration.
- **Demo storage by direct `fetch` from a same-origin iframe** — simpler than a `postMessage`
  bridge; letting uploaded HTML reach any `/api` route was accepted because uploads are admin-only.
- **Browser-side key over a backend proxy** — the site is LAN-only and the key low-value, so an
  SSE proxy wasn't justified.
- **One survey engine with a live lock over forked forms** — each earlier form was an
  800–1,600-line bespoke copy; option numbers and append-only options protect stored answers.

## Current state

It runs as one container on the devserver, deployed through `DEPLOY.md`, and owns the database
and demo files poc-show once held. Explore admin covers create, edit, archive, delete, featured
and highlight text, behind a `localStorage` flag and a password prompt; no session built the
planned identity phase. Chat works in the lesson reader and template runner. The four SLS forms
sit unchanged in `surveys/`, and the live show & tell form is byte-identical to its build. The
survey selftest passes 37/37. The history records no app code change after July.

## Open threads

- Set `"live": true` in `surveys/wanda-show-and-tell-2026.json` once the link is shared, rebuild,
  `cmp`, commit; and wipe test registrations before the announcement.
- After the 18 November event, download the CSV first: deleting the project or running
  `/api/import` removes the `demo_storage` rows.
- Confirm the production build picked up the LLM key; no session after July records it.
