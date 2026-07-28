---
kind: project-brief
title: TLS Gateway for Docker Services
project: TLS-setup
sessions_through: 2026-04-30
generated: 2026-07-28
---

## What it is

TLS Gateway for Docker Services is a single Nginx reverse proxy that adds HTTPS to all Docker Compose services on a host: one container, one certificate, one place to manage. It replaces per-service SSL certificate handling with a centralized gateway plus Python/shell setup tooling, simplifying deployment and certificate rotation across many small services.

## Evolution

A short, utility-shaped project of seven sessions from February to April 2026. The first sessions (2026-02-17 to 2026-02-23) established the core: the TLS gateway itself, certificate-management automation, and configuration utilities. March added an operational tweak (configurable max upload size for the proxy). The April sessions matured the setup tool from a script into something more robust: support for `extra_networks` in `gateway.json` so the gateway can reach services on other projects' Docker networks, smarter compose-file discovery (prompting when multiple compose files exist and detecting variant filenames), and finally a "nuke" option for a full environment reset. The trajectory is initial-build → operational hardening → cross-project reach → lifecycle management.

## Key decisions

The sessions carry no recorded decision logs, but the commit-level record supports these choices:

- **One shared gateway container over per-service TLS** — the project's whole premise: centralizing certificates and HTTPS termination in a single Nginx proxy so individual Compose services stay plain HTTP internally.
- **Config-driven setup via `gateway.json`** rather than hand-edited Nginx config, extended in April to declare `extra_networks` so the gateway can join external Docker networks and front services in other Compose projects.
- **Interactive disambiguation over guessing** — when a project has multiple compose files (including variant filenames), the tool prompts instead of silently picking one.
- **Full-reset escape hatch** — a deliberate "nuke" option to tear the gateway environment down cleanly rather than leaving partial state to debug.

## Current state

Working operational tooling in active use rather than a product: the gateway fronts Docker Compose services with HTTPS, handles upload-size limits, spans cross-project networks, and can be set up, reconfigured, or fully reset from the CLI tool. Last touched 2026-04-30; the quiet period since suggests it has settled into a stable done-enough state.

## Open threads

The sessions record no explicit remaining-work items. Plausibly open given the shape of the work:

- No automated tests or CI are evident in the session record; correctness rests on manual use.
- Certificate rotation is automated per the early sessions, but no session confirms long-term renewal behavior in operation.
- Compose-file variant detection was added reactively (2026-04-15); further edge cases in project layouts may surface the same way.
