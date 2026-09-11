---
kind: project-brief
title: marvin-base
project: marvin-base
sessions_through: 2026-09-08
generated: 2026-09-11
---

## What it is

marvin-base is the platform-configuration and operational-runbook repository for `wanda-gpu-2`, a single 4× NVIDIA L40S server (184 GB VRAM, no NVLink) running k3s. Every service on that box — meeting transcription and summarisation, Ukrainian→English translation and OCR, chat, speech-to-text, and several internal web apps — lives in its own repo but is deployed, routed, monitored and recovered from here. It serves staff over LAN/VPN behind one FQDN plus a public alias.

## Evolution

It began in April 2026 as an empty repo: a shared multi-tenant box was cleaned up, the NVIDIA driver went 565→580, and parakeet-diarized (ASR + pyannote diarization) was stood up as the priority meeting workload. A summarisation model and a LiteLLM gateway followed, then an organisation-trusted TLS certificate replacing Traefik's self-signed default, plus a heavily iterated Chainlit chat UI. From late April the centre of gravity shifted to operations: a disk-pressure eviction storm forced image digest-pinning and a Docker data-root migration, a disaster-recovery audit produced runbooks and validation scripts, and a seven-wave observability initiative added Prometheus, Grafana dashboards, blackbox probes and Alertmanager→Mattermost delivery. Mid-2026 brought networking work — a dual-VRF asymmetric-routing fault pinned all client traffic to 1 GbE until connmark policy routing fixed it box-side. Through summer it became a general hosting platform: transmeet-server, it-assets, NexusOS, an OnlyOffice document workspace, Whisper STT, a landing page, a self-service API-key dashboard, and LiteLLM key auth with usage tracking. The chat brain was swapped Qwen3.5 → 3.6 → 3.8, with vision enabled. The history ends mid-way through a FasterPPT migration that landed embedding and rerank models — half of the long-deferred RAG phase.

## Key decisions

- **Single-card dense 27B over the planned 80B tensor-parallel pair** — GPUs 0+1 were already committed to translation, and on a no-NVLink box tensor parallelism pays a PCIe tax; output testing also preferred dense quality over the MoE alternative.
- **Digest-pin container images and move Docker's data-root off `/`** — a rebuild filled the root LV, kubelet evicted the vLLM pods, and containerd's GC reaped `vllm-openai:latest`, leaving `imagePullPolicy: Never` deployments stuck on `ErrImageNeverPull`. Digest pins let kubelet refetch the identical bits.
- **Connmark policy routing over destination routes for the 25 GbE return path** — the client base is org-wide, so a per-subnet route list is unmaintainable and would break management access; keying on the ingress interface works per connection.
- **Env-var GPU UUID pinning for co-tenant pods** — all four device-plugin slots were exclusively allocated, so a `nvidia.example/gpu` request would pend forever, and time-slicing is node-wide and non-deterministic. UUID pinning is deterministic and touches no existing tenant.
- **CLI and dashboard key management instead of LiteLLM's Admin UI, usage counted in tokens** — the Admin UI's `/ui` and `/health` paths collide with sovereign-translate's routes, and local models cost nothing, so pricing would be fiction.

## Current state

Live and in daily organisational use: roughly twenty pods across model serving, web apps and monitoring, a landing page indexing every surface, Grafana as the status home page, alerts as Mattermost DMs, a model-canary watchdog that self-heals a known corruption mode, a weekly containerd prune timer, and a 7-day retention policy. Disaster recovery is documented and script-validated, not rehearsed on hardware.

## Open threads

- FasterPPT is deliberately unadvertised — no landing-page card or `llms.txt` entry until asked.
- FasterPPT's golden quality baseline was abandoned mid-run and remains unmeasured; the manual PowerPoint verification pass is also outstanding.
- k3s containerd still sits on the root LV; the weekly prune bounds growth but the structural risk stands.
- `qwen3.6-35b-a3b` has streamed gibberish while the model-canary reported green; its prompt and thresholds need review.
