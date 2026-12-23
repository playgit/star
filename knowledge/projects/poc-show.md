---
kind: project-brief
title: Project Showcase
project: poc-show
sessions_through: 2026-12-01
generated: 2026-12-23
---

## What it is

Project Showcase was a locally-run web app for displaying and managing a portfolio of
proof-of-concept projects, demos, and training materials — an Express + React + SQLite app served
via Docker. It grew from a simple project-card grid into a kanban-style portfolio dashboard with a
public read-only board, a hidden admin view, and a "demos" system that serves self-contained JSX or
Markdown pages without rebuilds.

## Evolution

All 23 sessions landed in a five-week burst (late February to end of March 2026). Early work
polished the card-grid app: mobile responsiveness, lifecycle status tracking (status, version,
blocked state, screenshot uploads), card UX, and a Docker upload-persistence fix. Early March
brought the dynamic pages system — ad-hoc JSX files rendered in sandboxed iframes (React + Babel
from CDN) and Markdown pages, uploadable from the admin panel — followed by a bug-audit session that
fixed eight verified issues, and a "soft modern" UI refresh with tab navigation. The decisive turn
came in late March: the grid became a full kanban dashboard (@dnd-kit drag-and-drop, progressive
card disclosure), then a unification pass merged pages and projects into a single entity (a page is
just a project with a `pageFile`), collapsed six stages to four, split the app into a read-only `/`
and an admin `/manage`, merged the redundant status/stage fields, and replaced the emoji picker with
a Lucide icon picker. The final sessions renamed "pages" to "demos", polished the kanban cards, and
added a slot-machine easter egg at `/slots`. The demos system is where the family connects: [RISE
Mini](/projects/rise-mini)'s landing page was converted into a self-contained JSX demo specifically
for upload here.

In April 2026 [AI Hub](/projects/ai-hub) ported the kanban board and became the place to edit the
portfolio, and on 1 May it absorbed this project's backend.

## Key decisions

- **Iframe rendering for JSX demos** — a 60KB self-contained React app with its own theme would
  clash with the host app's styles and React instance; an iframe with CDN React + Babel standalone
  gives complete isolation.
- **Pages unified into projects via a `pageFile` field** — eliminated the separate pages system so
  everything lives on the one board, while keeping the simple file-upload workflow.
- **`status` survived the status/stage merge** — it already had six values covering the full
  lifecycle; `stage` was a four-value subset, so merging the other way would have lost
  on-hold/archived data.
- **Screenshots stored as files under `data/uploads/`, not base64 in SQLite** — avoids bloating the
  database, and the `data/` volume mount makes uploads survive container rebuilds (after a compose
  fix pinned `UPLOADS_PATH` inside the mount).
- **`/manage` as a hidden admin URL rather than a query param** — clean, bookmarkable, and doesn't
  leak into shared URLs; the public `/` board stays read-only with anonymous comments.

## Current state

Retired. [AI Hub](/projects/ai-hub) kept the API unchanged, opened the existing database without a
migration and took over the demo and screenshot files, so the board, the demos and the admin editing
live on there. By December 2026 this project's own container on the devserver was stopped.

## Open threads

- None that still matter here. The slot machine's unverified dark mode, a few orphaned components
  and URL checks in the admin form were left as they were when the project stopped.
