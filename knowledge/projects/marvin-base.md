---
kind: project-brief
title: marvin-base
project: marvin-base
sessions_through: 2026-07-24
generated: 2026-07-28
---

## What it is

marvin-base is the platform configuration and operational runbooks for the multi-model AI serving stack on `wanda-gpu-2` — a single 4× NVIDIA L40S box (184 GB VRAM total, no NVLink) running k3s. Every service lives in its own upstream repo and is deployed into the `platform` namespace from here: LLM inference (vLLM behind a LiteLLM gateway), speech-to-text (Parakeet, Whisper via speaches), translation/OCR, a chat UI, and a growing set of hosted web apps.

## Evolution

Work started 2026-04-20 with a bootstrap that prioritized meeting transcription and diarization over coding workloads, then quickly added a Qwen summariser, the LiteLLM gateway, organization-trusted TLS, and a Chainlit chat UI with thinking-toggle and attachments. Late April was ops hardening: migrating Docker's data-root off the root partition, a disaster-recovery audit, and image digest pinning after a disk-pressure eviction broke vLLM. May added public routing — the `tm.client-a.example` alias, path-prefix deployment of other apps, and transmeet-server plumbing for its Chrome extension. June was dominated by observability (blackbox synthetic probes, TLS-expiry alerts, tiered Grafana dashboards, TransMeet instrumentation) and a long 25 GbE network investigation that ended in a connmark-based asymmetric-routing fix, plus an Ollama-compatible API shim, a 3-worker Parakeet pool, and upload-timeout fixes for hour-long audio. July turned the gateway into a governed service: per-user API keys with usage tracking, a self-service `/apikey` request portal with Mattermost approval, and a published 7-day metadata retention policy — alongside deploying NexusOS and an office suite, a Grafana home-page redesign, and moving Whisper STT onto GPU1 with a realtime websocket fix.

## Key decisions

- **Chainlit over Open WebUI for the chat UI**, because Open WebUI hard-codes root paths (confirmed upstream issues) and a subdomain would have required the org CA to re-issue the TLS cert with a new SAN; Chainlit's `--root-path` ships supported.
- **Pin images to the registry manifest-list digest, not the post-import OCI digest**, after a disk-pressure eviction: the post-import digest exists only locally, so pinning it would brick recovery from the registry on a future eviction.
- **connmark/fwmark routing (Option B) over per-destination routes** for the 25 GbE return path, because the client base is org-wide — destination lists are unmaintainable and would break management-network access, while keying on ingress interface scales to everyone.
- **In-house FastAPI shim for Ollama compatibility, not LiteLLM**, since LiteLLM speaks only the OpenAI wire format; the shim is ConfigMap-mounted so translator edits need no image rebuild on the shared box.
- **Env-var UUID pinning to place speaches on GPU1** over device-plugin requests or time-slicing: all four GPUs are exclusively allocated, so a `nvidia.example/gpu` request would Pending forever, and time-slicing is a node-wide, non-deterministic change.

## Current state

The box is a live, in-production internal platform: LiteLLM gateway with authenticated per-key usage, chat UI, Parakeet ASR and realtime Whisper STT, sovereign-translate, and roughly a dozen hosted web apps behind Traefik with org-trusted TLS and a public `tm.client-a.example` alias. Grafana provides an all-encompassing Platform Status home dashboard; DR deliverables and runbooks are staged in-repo. It is operational maintenance mode: sessions are now deploys, fixes, and doc sweeps rather than build-out.

## Open threads

- Full refresh of `docs/disaster-recovery.md` and `docs/architecture-diagram.md` — both are April snapshots missing every post-April service, and a rebuild following the DR doc today would silently skip them.
- A Traefik PodMonitor (declined for now) would light up per-app request rate, status codes, and latency for all 12 web apps.
- The realtime STT websocket was verified to connect but a full mic-streaming session hasn't been exercised; GPU1 memory bears watching now that Whisper shares the card with OCR spikes.
- The Grafana dashboard generator script lives only in a session scratchpad — commit it before cleanup, and push main (ahead of origin).
