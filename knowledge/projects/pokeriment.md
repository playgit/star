---
kind: project-brief
title: House Rules
project: pokeriment
sessions_through: 2026-07-31
generated: 2026-09-11
---

## What it is

House Rules (repo codename `pokeriment`) is a free-to-play, web-based multiplayer platform for poker and
poker-adjacent games, built on two ideas: game rules are declarative YAML data executed by one shared
engine, and the product is itself an experiment — a platform that varies UI, economy, presentation and the
rules, but never the shuffle. It serves players (cash tables, tournaments, clubs, a labelled "Lab" of
experimental variants) and an operator persona (control plane, metrics, scorecards), and is a 15-workspace
TypeScript monorepo.

## Evolution

The first session produced no code: four spec documents became an audited 50-session roadmap across eight
phases, executed one session at a time. Phase A built the deterministic engine, pot mathematics, hand
evaluation as ranking-table data, the YAML DSL, a frozen commit-reveal RNG module, the table actor, the
WebSocket protocol with its redaction projector, Postgres persistence and a React client.
Phase B added identity, a double-entry ledger, faucets, the social graph, private tables with house rules,
bots, a staging deployment and telemetry. Phase C built experimentation: deterministic
assignment, the control plane and `expctl`, a metric registry with cluster-robust statistics, table-level
randomisation and sandboxed hooks. Later phases added the catalogue (PLO, Short Deck, Crazy Pineapple, Lab
mutations, two non-poker titles), themes, tournaments, clubs, staking, moderation, integrity detection,
notifications, seasons and public fairness pages. When the founder called the client "absolutely dreadful",
a four-session interlude and then a separate 11-session design-overhaul roadmap rebuilt the visual system,
cards, chips, lobby and all eight theme packs.

## Key decisions

- **Rules are data, not code.** Variants ship as YAML compiled to one engine; when Crazy Pineapple forced a
  discard phase it landed as a generic phase type, not a variant branch, keeping engine code variant-free.
- **The shuffle is frozen and separately owned.** The RNG module has its own invariants file, CODEOWNERS
  entry and a CI check blocking unsigned edits; experiment bucketing and the bandit use separate PRNGs, so
  nothing can reach the deal.
- **Redaction is one structural choke point** — a single projector, enforced by eslint import bans and a
  path allowlist test, because a comment saying "don't leak" is no control.
- **A recovered table is recomputed, not restored.** Recovery folds the append-only Postgres log through the
  engine that wrote it and refuses a snapshot standing ahead of the log.
- **Chips move only through one idempotent double-entry ledger path**, behind an fsync barrier and with
  per-table escrow, so `escrow ≡ Σ table chips` holds exactly and conservation is provable.

## Current state

Forty-eight of the fifty roadmap sessions are complete and milestones M0–M3 have passed. A durable,
ledgered backend serves staging at `pkr.client-a.example`. Engine, ledger, persistence, experimentation and
catalogue are gate-proven at soak volume (10k–100k hands); the design overhaul is complete through S10.
Maturity is pre-launch: much of it is proven headlessly, with live UI mounting deferred.

## Open threads

- Session 48 (performance, load and operational hardening) is blocked — no run succeeded at the target of
  20,000 sockets / 3,000 tables. It is the next pending session, ahead of security/GDPR and launch.
- The per-hand seed is still persisted in plaintext; the cipher helpers exist but are unused. This is the
  standing security item, deferred to session 49.
- Design-overhaul S11 (real raster pack art) cannot start until an asset-source decision is signed, and the
  art-direction pick needs a funded Krea run — the API key works but the balance is zero.
- A recurring backlog of "mechanism done, live wiring deferred": web Clubs UI, moderation and integrity
  admin surfaces, the live MTT service, and moving dev/web tables onto the ledgered path.
