---
kind: project-brief
title: NexusOS
project: nexusos
sessions_through: 2026-08-28
generated: 2026-09-11
---

## What it is

NexusOS is an enterprise operating-model platform: a web application where an organisation records its structure, what each part offers, and the contracts between those parts, then reasons about what a change would cost. It serves executives, position owners and admins in a business of roughly 200 positions and ~4,700 contracts. It is a FastAPI/PostgreSQL backend with a React frontend, running on-premises with a locally hosted AI copilot.

## Evolution

NexusOS began in March 2026 as a data problem: Liquibase migrations and a Python script loading 155 teams, ~5,300 connections and ~10,000 cross-reference claims from a CSV export and 45 markdown survey responses. A FastAPI backend and React frontend were built on top in one pass, and the next two months were experience work: the node intake page, a validation workflow, executive dashboards, a canvas network map, magic-link then password auth, security audits and a Docker deployment for beta testers. In May the free-text "what they provide" boxes gave way to a typed service catalogue. From June the work turned conceptual: a blueprint for aligning with the Open Organization Alliance (O2A) standard led to three long roadmaps run back to back — micro-enterprises with hierarchy and planes; eighteen sessions turning connections into contracts carrying terms, provenance, a registry, budgets, templates and change cascades; then a taxonomy rework collapsing a six-rung level ladder into one tree of Groups and Nodes. A sovereign AI copilot was added and hardened along the way. The last releases were operational: performance, Group-level contracts, brand presence links, merge and collapse.

## Key decisions

- **Rebuilt the taxonomy rather than patch 31 QA-audit findings** — the level ladder itself was the defect: two parallel containment systems (an `exec_group_id` sidecar and a `parent_node_id` tree) with unenforced ordering. Migration 039 folded exec groups into the node tree.
- **Containment and offering-ownership rules live in the `unit_types` table as data**, not hardcoded against archetypes, so adding a unit type — or letting Groups own offerings and sign contracts (amendment A7) — is config, not code.
- **A contract's `lifecycle_state` is derived at read time from its confirmation flags, never stored**, so it cannot drift; RENEGOTIATING is likewise computed from an open amendment.
- **The copilot is sovereign** — a local OpenAI-compatible model, no vendor SDK and no external SaaS. It only writes reviewable drafts, and structural proposals need a server-enforced plan-then-confirm across two turns, after an audit showed prompt instructions alone let a confident request reshape the tree.
- **Login links became setup links that never silently sign anyone in**, because the "has a password" check could not tell a self-chosen password from one set for the user.

## Current state

Version 0.107.0. The app covers a structure editor, a network map with nested containers, an offerings catalogue, a contract registry, budgets, change proposals with cascade analysis, an annual planning view, a help corpus with a retrieval regression suite, and the copilot. The backend test suite is ~290 green. It runs in production: first Docker on a devserver, later Kubernetes under a `/nexusos/` path prefix; review sessions and demos drive recent work.

## Open threads

- Co-lead retirement is deferred pending a stakeholder decision: `co_lead` doubles as the delegated-editor permission, and 115 of 128 rows would lose access if simply dropped.
- v0.106.0 and v0.107.0 are committed but not deployed to production; migration 044 rides the backend initContainer.
- The copilot's tools do not know about brand presence links, so it can only answer "where does this brand appear" from the tree.
- A carried cleanup: backfilling `connection_catalogue_entries` for offering-anchored contracts, letting the frontend grouping fallback go.
