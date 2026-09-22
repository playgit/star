---
kind: project-brief
title: gx10-platform
project: gx10-platform
sessions_through: 2026-09-13
generated: 2026-09-21
---

## What it is

gx10-platform is the shared infrastructure layer for the gx10 box, a DGX Spark GB10 with 128 GB of
unified memory. It provides one Caddy front door, one always-on LiteLLM gateway, a single-file
Python CLI (`bin/gx10`) that turns GPU-heavy apps on and off within a memory budget, and a browser
control panel. Apps (gx10-meet, pptx-harness, gx10-llm, gx10-atlas) plug in through a manifest and
the normative contract in `docs/CONTRACT.md`; the platform holds no app code of its own.

## Evolution

It began as a roadmap over an approved plan: contract and skeleton, the CLI with dry-run tests,
installer and ops scripts, the gateway brought up beside gx10-meet, a planned-outage cutover and a
systemd handover proved by a real reboot. A second roadmap added `gx10 status --json`, a control
panel and a harness guide, then moved the root URL to the panel with path-scoped app routes.

September brought two more roadmaps. atlas-bind introduced model aliases — `gx10 bind` /
`unbind`, made normative in CONTRACT §5 — so meet asks for `meet-summariser` rather than a model
name, and proved it by passing meet's byte-frozen gate unchanged against three different backends.
The same roadmap closed the deploy-key gap (every repo now deploys by `git pull`), turned the panel
into a read-only model library with "fits now" sentences, registered Atlas (a Rust, non-vLLM engine)
as the fourth app after an eight-boot spike, and finished with `gx10 use`, switch-plus-bind in one
command. longctx-bench then measured Atlas, Flash-Next and the 27B out to 256k context, found that
concurrency is not a multiplier on Atlas and that vLLM preempts rather than fails when a request
outgrows its pool, and shipped every app at 64k.

## Key decisions

- **Python single-file CLI over shell**, because budget arithmetic, state and manifest parsing are
  testable in pytest; shellcheck applies only to the shell scripts.
- **Aliases as platform-owned state**, read with `.get` so an unbound box keeps no `aliases` key,
  and a dangling alias warns and skips rather than failing the boot-path render — decoupling apps
  from models without a state-version bump.
- **The panel stays a face on the CLI**: the fit sentence is computed once in `bin/gx10` and
  rendered verbatim, so the dashboard and the budget refusal cannot drift; a mutating bind/use in
  the panel was deliberately not taken.
- **Atlas at gmu 0.50 (`gpu_gb.llm: 61`) with `start_period: 180s`**, not the plan's 0.75 or the
  vLLM-sized 600 s, because the spike measured a 0.41 floor and 40–43 s cold starts; a sixth gate
  check sends a ~55K-token prompt because short checks go green on a box that cannot summarise a
  meeting.
- **Ship 64k everywhere, not the free 256k**, because no caller sends more than ~51K tokens and
  meet's 180 s client timeout cannot use 128K+ (the 27B takes 314 s to first token at 256K).

## Current state

Live on the box, with `gx10-platform.service` owning boot. Four apps are registered; meet's 27B is
resident with `meet-summariser → qwen3.8-27b`, and all three models remain in the library,
switchable with one `gx10 use`. Both September roadmaps are complete with gates green; platform
pytest stands at 158, and `MODEL-BENCHMARKS.md` records every measurement with its evidence.

## Open threads

- Hard rule 7 (`start_period: 600s`) is still wrong both ways — gx10-llm needs 655–872 s, Atlas
  about 43 s — and wants a per-runtime, worst-case rule.
- The `gx10 use` session falsified the claim that meet's pipeline is deterministic for its fixture,
  which undercuts parts of the three-way backend comparison.
- Named longctx-bench follow-ups: an NVFP4 run on Atlas, Flash-Next concurrency at the shipped
  limit, and pptx's four models, left to FasterPPT to measure.
- Both roadmaps await `/archive-roadmap`; v2 `llm_variants` remains specified and unbuilt.
