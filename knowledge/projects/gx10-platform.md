---
kind: project-brief
title: gx10-platform
project: gx10-platform
sessions_through: 2026-08-30
generated: 2026-09-11
---

## What it is

gx10-platform is the shared infrastructure layer for the gx10 box, a DGX Spark GB10 with 128 GB of
unified memory: one Caddy in front on 80/443, one always-on LiteLLM gateway behind it, and a
single-file Python CLI (`bin/gx10`) that turns GPU-heavy apps on and off without them contending for
memory. gx10-meet and pptx-harness are *apps* that plug in through a manifest; this repo owns the
front door, the gateway, the budget ledger, the
app contract (`docs/CONTRACT.md`), the installer and systemd unit, and a browser control panel.
It is not the marvin-base GPU platform work, and holds no app code of its own.

## Evolution

The work began as a roadmap scaffold over an approved plan, then ran seven sessions in order:
repo skeleton plus the normative contract, the `gx10` CLI with a dry-run test suite, the installer
and ops scripts with meet as the worked example, the gateway brought up side-by-side while gx10-meet
still owned boot, gx10-meet reshaped into a platform app in git only, a planned-outage cutover, and
the systemd handover with a reboot test and a park/unpark drill. A second roadmap followed: a
Qwen3.8-27B spike, meet's model cutover, `gx10 status --json`, a control panel built local-first then
wired onto the box behind basicauth, and a harness guide proved by scaffolding a throwaway app
against it. The last two sessions moved the root URL to the panel dashboard and gave each app a
path-scoped route.

## Key decisions

- **Python single-file CLI over shell**, because budget arithmetic, state and manifest parsing are
  far more testable in pytest; the plan's "shellcheck clean" gate was narrowed to the shell scripts.
- **rsync the repo to the box rather than git clone**, because the box's SSH key is a deploy key
  scoped to gx10-meet and a second credential was out of scope. The cost: redeploy is re-rsync,
  not `git pull` — still open as convention debt.
- **`register` rolls back rather than validating first**, because a fragment must be on disk before
  `caddy validate` can judge the assembled config; a failure restores the old bytes and writes no
  state.
- **The control panel is a face on the CLI**, shelling out through one choke point and never
  building a compose argv or touching `state/apps.json`, so the hard rules stay enforced in one
  place instead of being reimplemented untested.
- **meet's `gpu_gb.llm` set to 55, not 70**, because `ceil(0.45 × 121)` is what the contract's own
  rounding rule asks for; it handed 15 GiB back to the shared budget.

## Current state

Live on the box. `gx10-platform.service` owns boot and replayed state unaided through a real
reboot; `gx10-meet.service` stays installed-but-disabled as the rollback path.
`https://gx10/` lands on the control panel behind basicauth (fail-closed to 404 without a password
file), with meet at `/meet/` and pptx-harness at `/pptx/`, no hostname baked in. Both roadmaps are
complete, all gates green, with CLI, status, panel and contract test suites in place.

## Open threads

- `gx10 boot` still runs `docker compose -f <app root>/…` per enabled app, so an app whose root
  moved fails the boot there; the gateway half was fixed, this half wants a decision, not a patch.
- Adding the box's SSH key as a deploy key, which would drop the rsync exception and restore the
  normal `git pull --ff-only` deploy convention.
- v2 `llm_variants` — per-app model switching, specified in the tracker and deliberately not built.
- A stale illustrative line in `CONTRACT.md` §3.8 naming the pre-cutover model, plus a human read
  of the harness guide's budget and refusal tables.
