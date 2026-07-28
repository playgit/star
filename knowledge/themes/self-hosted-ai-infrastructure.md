---
kind: theme
title: Self-hosted AI infrastructure
generated: 2026-07-28
---

A defining thread of the portfolio is running AI on owned hardware rather than sending data to commercial APIs. The centre is [marvin-base](/projects/marvin-base): the platform configuration and runbooks for `wanda-gpu-2`, a single 4× NVIDIA L40S box (184 GB VRAM) running k3s. Bootstrapped in April 2026 with meeting transcription as the first priority, it grew into a full internal platform — vLLM inference behind a LiteLLM gateway, Parakeet and Whisper speech-to-text, translation and OCR, a Chainlit chat UI, and roughly a dozen hosted web apps behind Traefik with org-trusted TLS. By July it was a governed service: per-user API keys with usage tracking, a self-service key-request portal with Mattermost approval, and a published metadata-retention policy.

The workloads on and around it are the proof. [Sovereign Translate](/projects/sovereign-translate) is a privacy-hardened alternative to commercial translation APIs — no user text ever lands on disk — running against a remote vLLM backend on the same cluster. [Parakeet Whisper-Compatible API](/projects/parakeet-diarized) replaces OpenAI's Whisper API with a GPU service reaching ~25x real-time throughput plus diarization. [AI Gateway](/projects/ai-dmz) is the enterprise-side complement: centralized LLM access with automatic PII obfuscation, default-deny RBAC, LDAP integration, and Prometheus/Grafana observability, at v2.0.3.

Applications then consume the sovereign stack rather than cloud keys: [NexusOS](/projects/nexusos)'s copilot runs native tool calling against self-hosted LLMs with read tools scoped to the caller's permissions; [AI Hub](/projects/ai-hub)'s chat and [RISE Interactive](/projects/RISE-interactive)'s lesson assistant both authenticate against the internal GPU endpoint. The recurring position — visible in decisions across these briefs — is that privacy, cost, and control justify owning the inference layer, and that a single well-operated GPU box can serve an organization's worth of AI workloads.
