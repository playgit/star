---
slug: basics
title: What Star is
order: 1
inject: basics
---

## What Star is

Star is a locally-hosted portfolio dashboard that tracks everything worked on across the
`_Dev` and `_PRJ` folders. It reads `/wrapup`-style session summaries from each project's
`.planning/sessions/` directory, plus git history, into a SQLite database, then enriches each
project and session with value-language copy using a local LLM. It is a single-user, read-only
view of delivered work — there is nothing to edit inside Star itself.

## Core concepts

- **Project** — one repository (or grouped set of repos). Has a name, tagline, overview,
  category, technologies, and a count of work sessions.
- **Session** — one unit of work on a project, on a date. Has a headline (a one-line value
  statement), value bullets, a summary, and a list of changes. Sessions come from either a
  written wrap-up summary (`source: wrapup`) or synthesized from git commits (`source: git`).
- **Technology** — a tag derived from projects and sessions; the Technologies page aggregates
  usage counts. Tech is not a table, it is computed from tags.
- **Category** — a fixed bucket assigned to each project by the enrichment pass
  (AI Platform, Analytics, Developer Tooling, Enterprise App, Infrastructure, Knowledge & RAG,
  and so on).

## Pages

The **Overview** (`/`) shows headline stats and a contribution graph. **Projects**
(`/projects`) lists and filters projects. **Technologies** (`/tech`) ranks tools by usage.
**Search** (`/search`) finds sessions, projects and knowledge docs by keyword and by meaning.
The **Atlas** (`/atlas`) maps all of them by meaning, in named regions. Every project, session, and date has its own detail page; session and project pages also list
the most similar work.
