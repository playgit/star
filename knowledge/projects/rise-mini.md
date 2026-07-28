---
kind: project-brief
title: RISE Mini — AI Acceleration kit
project: rise-mini
sessions_through: 2026-06-23
generated: 2026-07-28
---

## What it is

RISE Mini is a self-contained kit for hands-on AI Acceleration workshop sessions: a deliberately buggy starter app participants fix with AI tooling, plus the supporting materials and websites around it. It was born inside [RISE Interactive](/projects/RISE-interactive) as a 2026-03-31 workshop session deliverable (a Next.js/SQLite app with five planted bugs and two feature gaps) and then split into its own project. Today it spans a multi-stack app (Next.js and Java/Spring Boot), a participant landing page on Cloudflare Pages, and a full Innovation Day site at innovation.client-a.example.

## Evolution

The first standalone session (April 2026) turned the single-stack kit into a monorepo with `/stacks/` directories — a Java/Spring Boot backend beside the Next.js one, sharing a React frontend, seed data, and an API contract — because the org's primary backend stack is Java/Spring. April also verified the Spring stack end-to-end (JDK setup, Hibernate naming-strategy fix, corporate CA in the Java truststore), built a zero-build-step landing page in `site/`, and converted that page into a self-contained JSX demo for [Project Showcase](/projects/poc-show). After a pause, June reoriented the project around a redesigned Innovation Day: instead of one competitive dev-centric session, two parallel multi-role 2-hour sessions (a tool-agnostic "Build a Skill" session for non-technical staff and a spec-first build for the whole product team), backed by an OpenAPI spec and runnable test harness. That drove a burst of site work: the landing page went live on Cloudflare Pages, then a new Astro 5 site (`site-innovation-day/`) was built and deployed to surface the whole kit, followed by a downloads/routing bug fix, a lint/type/accessibility hardening pass, a Dockerized nginx build of the site, and finally integration of the vendored corporate-standards repo so all 30 cited standard IDs deep-link to their definitions.

## Key decisions

- **Monorepo with `/stacks/` directories over separate repos** — keeps seed data, the API contract, and docs in sync so one change updates both stacks; SQLite in both stacks (over H2 for Java) keeps setup zero-install with identical data files.
- **Landing page as single HTML + Tailwind CDN, no framework** — zero build step means anyone can open the file or serve it trivially, and GitHub/Cloudflare Pages need no CI config.
- **Deploy only the static landing page to Cloudflare, not the app** — the app uses Prisma with SQLite-on-disk and is designed to run locally per participant; edge deployment would force a D1/adapter rework against the kit's whole design.
- **Two multi-role sessions, not one** — matches the planning meeting; a Skill is tool-agnostic because the org's tool estate is mixed (roughly 70% one tool, the rest OpenAI/Gemini).
- **Two physical content trees for the Innovation Day site, defaulting to facilitator** — spoiler bytes never reach participant routes; anything not allowlisted lands behind the facilitator side.

## Current state

The kit and both sites are built and deployed: the landing page on Cloudflare Pages, the Innovation Day site live at innovation.client-a.example with clean link audits (1201 links), lint/typecheck gates, and a 49MB Docker image (`innovation-day:latest`) built and smoke-tested as an alternative deployment path. Corporate standards render as first-class pages with working deep links.

## Open threads

- `src/config.ts` logistics remain TBC (date, AM/PM slots, rooms including Madrid, sign-up URL, facilitator names) — rendered as amber "TBC" chips until filled.
- The Docker image is built locally but not pushed to a registry; multi-arch build is optional.
- Cosmetic: markdown emphasis inside raw `data-cite` spans in the standards source renders as literal asterisks (needs `rehype-raw`; deferred).
