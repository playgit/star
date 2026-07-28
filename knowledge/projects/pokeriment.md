---
kind: project-brief
title: "House Rules (codename: pokeriment)"
project: pokeriment
sessions_through: 2026-07-28
generated: 2026-07-28
---

## What it is

House Rules is a free-to-play, web-based multiplayer platform for poker and poker-adjacent games, built on two ideas: game rules are data (every game is a declarative definition executed by one shared engine) and the product is an experiment (a first-class experimentation platform varies UI, economy, presentation, and the rules themselves — never the shuffle). Today it is a full stack: deterministic engine, double-entry play-money economy, experiment control plane, eight-plus game variants, tournaments, clubs, and a freshly redesigned web client.

## Evolution

The project began on 2026-07-08 with a 50-session audited roadmap, then executed it at pace. Phase A built the foundations: a deterministic event-sourced engine core, a verified betting/pot engine, data-driven hand evaluation, the game-definition DSL, event-sourced persistence with crash recovery, a redacting real-time protocol, and commit-reveal verifiable RNG — capped by a working web client (M0). Mid-July added the platform layer: accounts and guest claim, the double-entry ledger with per-table escrow, bots and matchmaking, faucet economy, social graph, private tables, then staging plus a telemetry pipeline (M1). The experimentation platform followed — deterministic flag assignment, a control plane with kill switches, a metrics registry with SQL and in-memory backends, CUPED/factorial stats — alongside sandboxed rule hooks, a six-step validation gate, and a variant catalogue (PLO, Short Deck, Crazy Pineapple, Lab mutations, non-poker Lab titles). Later sessions delivered Sit & Go and multi-table tournaments, clubs and treasuries, staking, spectating and public fairness verification, moderation and collusion detection, theme packs, progression/ratings (M3), and a client-experience interlude that turned the debug UI into a playable table. On 2026-07-27 an 11-session design-overhaul roadmap was scaffolded; by 2026-07-28 sessions S1–S10 (tokens, component kit, table, lobby, theme elevation) were complete and gated, plus a full bug sweep.

## Key decisions

- **Rejected engine events throw rather than return unchanged state**, so hand logs contain only accepted events and `state = fold(events)` gives bit-identical replay — the basis for recovery and verification.
- **SHA-256 counter-mode DRBG with commit-reveal** over ChaCha20, because the fairness claim ("anyone can recompute the deal") requires a construction re-implementable from one paragraph of prose in any language.
- **A single redaction choke point** that strips events but never drops them, keeping sequence numbers table-global so clients can distinguish redaction from packet loss and reconnect reliably.
- **Per-table escrow in the double-entry ledger, settlement posts only rake**, making `escrow ≡ Σ table chips` an exact conservation invariant checked by the gates.
- **`node:vm` sandbox for custom rule hooks** over isolated-vm, because the engine barrel must stay browser-safe and isolated-vm is a native addon; containment is structural (no host object crosses the boundary).

## Current state

Milestones M0–M3 have passed; a staging environment with a ledgered backend is live, and every design-overhaul session gate is green. Session 48 (performance/load hardening) is blocked on scale, and the platform has not shipped beyond staging. The most recent commits (design overhaul, 11+1) are unpushed to origin.

## Open threads

- Design-overhaul S11 (real raster pack art) is decision-gated: it needs an asset-source decision recorded in PLAN.md §3 plus a funded Krea run.
- Session 48 performance and load hardening remains blocked on scale.
- A pre-existing test failure: the theme kill-switch does not fall back to the neutral skin (likely a `theme.ts`/`applyActiveTheme` fix).
- Push the accumulated local commits to origin.
