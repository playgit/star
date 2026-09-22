---
kind: theme
title: Self-hosted AI infrastructure
generated: 2026-09-21
---

The single most consistent commitment across this portfolio is that AI runs on hardware the organisation owns. Nothing in the AI stack depends on a commercial model API.

The anchor is [marvin-base](/projects/marvin-base), the configuration and runbook repository for Wanda — a 4× NVIDIA L40S server (184 GB VRAM, no NVLink) running k3s. It does not hold application code; every service on the box lives in its own repo and is deployed, routed, monitored and recovered from here. Over 70 sessions it grew from a phased model-serving build-out into a full operations practice: TLS, disaster recovery, seven waves of observability, GPU co-tenancy between competing models, network fault diagnosis, and API-key auth with usage tracking.

In August 2026 a second machine arrived and got its own layer. [gx10-platform](/projects/gx10-platform) fronts a DGX Spark GB10 (Grace ARM64, 128 GB unified memory) with one Caddy on 80/443, an always-on LiteLLM gateway, and a Python CLI that parks and unparks GPU-heavy apps against a declared memory budget. Because unified memory is a hard shared ceiling rather than per-card VRAM, the budget ledger and a normative app contract became the platform's central abstraction — apps plug in through a manifest rather than helping themselves. September added model aliases: an app asks the gateway for a platform-owned name such as `meet-summariser`, and one `gx10 use` command makes a model resident and points the alias at it. gx10-meet's frozen quality gate then passed unchanged against three different backends, including Atlas, a non-vLLM Rust engine that cold-starts in 43 seconds against vLLM's 14 minutes.

The workloads themselves are all local: [Sovereign Translate](/projects/sovereign-translate) serving Tower-Plus-9B through vLLM, [Parakeet](/projects/parakeet-diarized) transcribing at GPU speed, [gx10-meet](/projects/gx10-meet) running Parakeet-TDT and a 27B summariser side by side, [FasterPPT](/projects/pptx-harness) generating decks with no data leaving the LAN, and [ADJAICENT](/projects/adjaicent) pointing a browser extension at the internal gateway — which since September also accepts a user's own OpenAI-compatible endpoint, such as a local Ollama or LM Studio server.

[AI Gateway](/projects/ai-dmz) is the governance counterpart: an enterprise gateway that obfuscates PII before prompts reach a provider and de-obfuscates on the way back, with streaming preserved, LDAP-backed RBAC, and audit logging. Together the pattern is consistent — own the inference, put a gateway in front of it, and make the operational runbook a tracked artefact rather than tribal knowledge.
