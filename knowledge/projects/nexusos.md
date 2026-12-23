---
kind: project-brief
title: NexusOS
project: nexusos
sessions_through: 2026-12-15
generated: 2026-12-23
---

## What it is

NexusOS is an enterprise operating-model platform: a web application where an organisation records
its structure, what each part offers and the contracts between those parts, then reasons about what
a change would cost. It serves executives, position owners and admins in a business of roughly 200
positions and 4,700 contracts. It is a FastAPI and PostgreSQL backend with a React frontend, running
on the corporate Kubernetes platform (DLCP), with an AI copilot on a locally hosted model.

## Evolution

NexusOS began in March 2026 as a data problem: migrations and a script loading 155 teams, about
5,300 connections and 10,000 cross-reference claims from a CSV export and 45 survey responses. A
backend and frontend followed in one pass, and the next two months were experience work: the node
intake page, a validation workflow, dashboards, a network map, password sign-in, security audits and
a deployment for beta testers. In May free-text boxes gave way to a typed service catalogue.

From June the work turned conceptual. Aligning with the Open Organization Alliance standard led to
three long roadmaps back to back: micro-enterprises with hierarchy and planes; eighteen sessions
turning connections into contracts with terms, provenance, budgets and change cascades; and a
taxonomy rework that collapsed a six-rung ladder into one tree of Groups and Nodes. A copilot was
added and hardened along the way.

In December it left the GPU box, in a roadmap logged in [marvin-base](/projects/marvin-base). Its
admin backup was rebuilt to carry all 35 tables exactly, a rehearsal export of 26,190 rows matched
by checksum, and on 15 December it moved to DLCP. The old address shows a notice and then forwards.

## Key decisions

- **Rebuilt the taxonomy rather than patch 31 audit findings** — the level ladder itself was the
  defect: two parallel containment systems whose order nothing enforced.
- **Containment and ownership rules live in a table, not in code** — so adding a unit type, or
  letting Groups own offerings and sign contracts, is configuration.
- **A contract's lifecycle state is derived when read, never stored** — so it cannot drift from its
  confirmation flags.
- **The copilot only writes drafts** — structural proposals need a server-enforced plan and
  confirmation across two turns, after an audit showed that prompt instructions alone let a
  confident request reshape the tree.
- **Cut over on proof that nothing was being written** — the next transaction number moves with
  every write but not with an export, so equal readings showed that the freeze held. The old copy
  had not been written to since 19 November, so Kam chose no final import over work already done on
  the new one.

## Current state

Release 1.2.0 runs in production on DLCP, and the copilot calls the GPU box's gateway with a key of
its own. The app covers a structure editor, network map, offerings catalogue, contract registry,
budgets, change proposals with cascade analysis, an annual planning view and a help corpus with its
own retrieval tests. The old copy is scaled to zero as a rollback.

## Open threads

- From 29 December, with Kam's go-ahead: take a last dump of the old copy, then delete it.
- Three tests of help-text ranking fail at the deployed commit; fixing or dropping them is Kam's
  choice.
- A weekly in-app backup and the platform's registration details are still to be set up.
- Retiring the co-lead role waits on a stakeholder decision, because it doubles as the
  delegated-editor permission.
