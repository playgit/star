---
kind: project-brief
title: marvin-base
project: marvin-base
sessions_through: 2026-11-17
generated: 2026-11-23
---

## What it is

marvin-base is the configuration and runbook repository for the GPU platform (Wanda): one k3s server with four NVIDIA L40S cards (184 GB VRAM). Services keep their own repos but are deployed, routed, monitored and recovered from here, serving staff over the LAN and VPN: TransMeet's meeting transcription and summarisation, Ukrainian→English translation, speech-to-text, a keyed model gateway, a chat UI, FasterPPT deck generation and internal web apps.

## Evolution

It began in April 2026 with parakeet (ASR plus diarization) as the priority meeting workload, then a Qwen 27B summariser behind a LiteLLM gateway, organisation-trusted TLS and a chat UI. A late-April disk-pressure eviction storm prompted digest pins and a disaster-recovery runbook. June built out observability in waves and designed a policy-routing fix for the 25 GbE return path. July broadened it into a general platform: a landing page, per-user LiteLLM keys with self-service requests, NexusOS, an OnlyOffice workspace and Whisper on a shared GPU. August turned to model operations: a canary for a CPU model that corrupts silently, Qwen3.8-27B with vision, and a bake-off that kept Tower-Plus for translation because the 27B paraphrased where bank and legal documents need literal fidelity. September moved FasterPPT onto the box and handed the landing page and monitoring to a separate repository. In October the Webbridge meeting platform's retirement let parakeet drop to one worker, and a second 27B copy took its card's spare VRAM behind an nginx balancer. In November the chat UI's in-app Readme was rewritten for non-technical staff (model choice, attachment limits, and not resending while a slow model works).

## Key decisions

- **A single-card dense 27B, not an 80B tensor-parallel pair:** two cards already served translation, tensor parallelism pays a PCIe tax without NVLink, and Kam's tests preferred its output to a MoE's.
- **Digest-pin images.** Under `imagePullPolicy: Never` a garbage-collected image stranded pods; a pinned digest lets kubelet re-fetch the same bits. Locally built images cannot be re-pulled, so cleanups delete by explicit ID, never `--prune`.
- **Pin co-tenant pods (Whisper, FasterPPT's models) to a GPU by UUID** through an environment variable: all four device-plugin slots were taken, and time-slicing is node-wide and non-deterministic.
- **Absorb change on the platform, not in clients:** LiteLLM's null `encoding_format`, which vLLM rejects, defaults to `float` in its config, and `chat` outlived the rename to `qwen3.8-27b` as an alias because scoped keys have no migration tooling.
- **Meetings first:** vLLM keeps priority scheduling so TransMeet's summaries jump the queue, accepting a bug that zeroes prefix-cache hits, and FasterPPT's move had to prove it would not starve them.

## Current state

Live and in daily use, with more than twenty platform pods. The 27B (vLLM 0.27.1) took about 24K requests a week before the second copy, nearly all through LiteLLM, which needs a key, stores no prompts or responses and keeps usage metadata seven days. Grafana is the status page, alerts arrive as Mattermost DMs, and a canary restarts a corrupted CPU model. The landing page carries a dated model-provenance record and asks people not to connect coding agents.

## Open threads

- The rewritten chat-ui Readme (17 November) is baked into the image, so it is live only after a rebuild, import and rollout; as of 30 September the image without SDK retries was also imported but not rolled out.
- Qwen3.8 invents fetch URLs in tool calls (an upstream training quirk): messages to the reporter, OpenCode key holders and IT (to block the hostnames) were drafts; three of those keys lack contact metadata.
- FasterPPT stays off the landing page until Kam asks; its 27B golden baseline and a manual PowerPoint pass are outstanding.
