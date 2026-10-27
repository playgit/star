---
kind: project-brief
title: gx10-platform
project: gx10-platform
sessions_through: 2026-09-23
generated: 2026-10-27
---

## What it is

gx10-platform is the shared infrastructure for the gx10 box, a DGX Spark GB10 with 128 GB of unified memory. It pairs a Caddy front door and an always-on LiteLLM gateway with a single-file Python CLI (`bin/gx10`) that loads and unloads GPU-heavy apps within a declared 121 GiB budget. Apps plug in through a manifest and the normative `docs/CONTRACT.md`; a control panel, public front page, chat and Python client sit on top.

## Evolution

It began in August 2026 from a plan approved in gx10-meet, until then the box's owner. A seven-session roadmap wrote the contract, CLI, installer and runbook, cut meet over in a planned outage, and handed boot to systemd, proved by a hands-off reboot. A second moved meet to Qwen3.8-27B (declaring 55 GiB, not 70) and added `gx10 status --json`, the panel and a harness guide.

In September atlas-bind added model aliases (`gx10 bind`, later `gx10 use`): meet asks for `meet-summariser`, and its byte-frozen gate passed unchanged on three backends. It also registered Atlas, a Rust non-vLLM engine. longctx-bench, largely under autopilot, measured three models to 256k: decode speed here tracks active parameters more than the engine, and Atlas's advertised 120+ tok/s came from an NVFP4 checkpoint the box does not run.

Then the work turned to users. On 22 September Kam could not tell what the panel's enable, park and gate meant, so it was rebuilt model-first in plain words, with a picker that runs `gx10 use`, reversing the earlier display-only stance. On 23 September image-app added ComfyUI image generation, and model-hub added per-model readiness, a public front page, a chat at `/chat/`, `docs/USING-MODELS.md` and a stdlib client.

## Key decisions

- **A single-file Python CLI over shell**, because budget arithmetic, state and manifest parsing are testable in pytest.
- **The panel is a face on the CLI**: it mutates only through one whitelisted call to `bin/gx10`, previews are the real dry-run, and the "fits now" sentence comes from the CLI, so the dashboard cannot contradict a refusal.
- **Aliases are platform-owned state**, so apps name a role, not a model; a dangling alias warns and skips, because the render runs at boot.
- **Budgets follow one rule, `ceil(gmu × 121)`**, even where Atlas over-declares by ~6–7 GiB, because over-declaring is the safe direction and one rule is worth more than the GiB.
- **Ship 64k context, not the free 256k**: no caller sends over ~51K tokens, and meet's 180 s client timeout cannot use 128K+ (the 27B takes 314 s to first token at 256K).

## Current state

Live, with `gx10-platform.service` owning boot. The panel sits behind basic auth; the front page, `/models.json`, `/llms.txt` and `/ca.crt` are public and fail closed with it. Six apps are registered (meet, pptx, Flash-Next, Atlas, a lab model, image), with capability info on all nine gateway entries. pytest reached 310 and smoke passes 10/10; `docs/MODEL-BENCHMARKS.md` holds every measurement with its evidence. All six roadmaps are complete. There is no baseline residency; the last session left pptx's four models ready and meet disabled.

## Open threads

- The catalog reads `parked` for ~6¾ minutes of pptx's serial Load, because `cmd_switch` saves the ledger only after `compose up` returns.
- Hard rule 7 (`start_period: 600s`) is still wrong both ways: Flash-Next boots in 642–872 s and reads `down` late in each boot; Atlas starts in ~40 s.
- `/srv/pptx-harness` is two weeks behind the Mac, a gap left to pptx-harness; meet's reasoning, tools and `json_schema` support are unverified live.
- Nothing caps ComfyUI's memory, so the image app's 40 GiB declaration covers single 1K–2K images only.
