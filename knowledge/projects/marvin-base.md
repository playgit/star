---
kind: project-brief
title: marvin-base
project: marvin-base
sessions_through: 2026-09-14
generated: 2026-09-21
---

## What it is

marvin-base is the platform-configuration and operational-runbook repository for Wanda, a single
4× NVIDIA L40S server (184 GB VRAM, no NVLink) running k3s. Every service on that box (meeting
transcription and summarisation, Ukrainian→English translation and OCR, chat, speech-to-text,
FasterPPT deck generation and several internal web apps) lives in its own repo but is deployed,
routed, monitored and recovered from here. It serves staff over LAN/VPN behind one FQDN.

## Evolution

It began in April 2026 as an empty repo: the box was cleaned up and parakeet-diarized (ASR +
pyannote) was stood up as the priority meeting workload. A summarisation model, a LiteLLM
gateway, trusted TLS and a Chainlit chat UI followed. From late April the focus shifted to
operations: a disk-pressure eviction storm forced image digest-pinning and a Docker data-root
migration, a disaster-recovery audit produced runbooks and validation scripts, and an
observability push added Prometheus, Grafana, blackbox probes and Alertmanager→Mattermost
alerts. Mid-2026 brought a dual-VRF asymmetric-routing fix, then summer turned the box into a
general hosting platform: transmeet-server, it-assets, NexusOS, OnlyOffice, Whisper STT, a
landing page and self-service LiteLLM keys with usage tracking. The chat model moved
Qwen3.5→3.6→3.8 with vision. In September a six-session migration moved FasterPPT onto the box:
a VLM critic plus embed and rerank models on shared GPUs, the app pod, a contention test
against TransMeet, then monitoring and docs. That half-landed the long-deferred RAG phase
(Qdrant is still deferred). The latest session published a dated model-provenance snapshot on
the landing page.

## Key decisions

- **Single-card dense 27B over the planned 80B tensor-parallel pair.** GPUs 0+1 were already
  committed to translation, tensor parallelism pays a PCIe tax without NVLink, and output tests
  preferred dense quality.
- **Digest-pin images and move Docker's data-root off `/`.** A full root LV led to evictions and
  containerd GC deleting `:latest` images that `imagePullPolicy: Never` could not recover.
  Pins let kubelet refetch identical bits. In September the cpu-moe pods were pinned to the
  digest already running, so behaviour did not change.
- **Connmark policy routing for the 25 GbE return path**, not per-subnet routes, because an
  org-wide route list would be unmaintainable and break management access.
- **Env-var GPU UUID pinning for co-tenant pods.** All device-plugin slots were already allocated
  and time-slicing is non-deterministic. FasterPPT's three model pods use the same mechanism.
- **Fix gateway defects at the gateway.** LiteLLM sends `encoding_format: null`, which vLLM
  rejects, so `pptx-embed` defaults it to `float` in the LiteLLM config instead of making clients
  change.

## Current state

Live and in daily use: roughly twenty pods across model serving, web apps and monitoring.
Grafana is the status page, alerts arrive as Mattermost DMs, a model-canary watchdog self-heals
a known corruption mode, and a weekly containerd prune caps disk growth. FasterPPT is live and
monitored; its five test decks scored above the old host's baseline. The landing page and
`llms.txt` now carry a model-provenance record (weights revision, engine version, precision, KV
dtype) read from the running pods. Disaster recovery is documented and checked by scripts, but
has never been rehearsed on hardware.

## Open threads

- FasterPPT is deliberately unadvertised (no landing card or `llms.txt` entry) until Kam asks.
  Its 27B golden baseline and the manual PowerPoint pass are still outstanding.
- `docs/model-provenance.md` is a snapshot. It has to be refreshed whenever weights or engine
  digests change, and the speaches release number has not been recorded yet.
- k3s containerd still sits on the root LV; the prune limits growth, not the risk.
- `qwen3.6-35b-a3b` has streamed gibberish while the model-canary reported green, so its
  prompt and thresholds need review.

