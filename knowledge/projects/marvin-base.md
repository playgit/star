---
kind: project-brief
title: marvin-base
project: marvin-base
sessions_through: 2026-12-15
generated: 2026-12-23
---

## What it is

marvin-base is the platform repository for Wanda, a single k3s server with four NVIDIA L40S cards
(184 GB of VRAM) that serves models and internal services to staff over the LAN and VPN. Since the
September 2026 handover a sibling repository, wanda-gpu-2, has been the source of truth for the live
manifests, and shared changes are mirrored here. marvin-base keeps the history, the operating rules
and the roadmaps that moved three applications off the box.

## Evolution

Work began on 20 April 2026. Within four days the box had meeting transcription with speaker
diarization, a Qwen 27B summariser behind a LiteLLM gateway, organisation-trusted TLS and a chat UI.
A disk-pressure eviction later that month took the language models down, and led to digest-pinned
images and a disaster-recovery runbook.

June added observability and a fix for replies leaving by the wrong network interface. July made it
a general platform: a landing page, self-service API keys, NexusOS, an office workspace and Whisper
on a shared GPU. August and September were model operations: Qwen3.8-27B with vision, FasterPPT's
move onto the box, a canary for a CPU model that silently corrupted its output (September's relapses
were traced to clients re-sending long prompts), and a bake-off that kept Tower-Plus for
translation, 93.96 against the 27B's 87.88, because bank and legal documents need literal fidelity;
wanda-gpu-2 reopened that question in December.

In October, with the Webbridge meeting platform retired, transcription dropped to one worker and a
second copy of the 27B took the freed memory behind an nginx balancer.

December reversed the direction: applications left and the models stayed. Two roadmaps moved
translation (8 December), then the chat UI and NexusOS (15 December), to Pluto on the corporate
Kubernetes platform (DLCP).

## Key decisions

- **One dense 27B on one card, not an 80B across two** — two cards already served translation,
  splitting a model costs PCIe traffic without NVLink, and Kam's tests preferred the dense output to
  a mixture-of-experts'.
- **Images pinned by digest** — a garbage-collected image had stranded pods not allowed to pull; a
  digest lets the node fetch the same bits. Locally built images cannot be re-pulled, so clean-ups
  delete by explicit ID, never by prune.
- **Co-tenants pinned to a GPU by UUID** — all four device-plugin slots were taken, and time-slicing
  is node-wide with unpredictable placement.
- **Meetings first** — the 27B keeps priority scheduling so TransMeet's summaries jump the queue,
  accepting a vLLM bug that zeroes prefix-cache hits.
- **Cut over on evidence, and tell people** — NexusOS's next transaction ID was compared before and
  after the final export, because every write moves it and the export does not. Old addresses show
  browsers a notice, because a cached permanent redirect would never teach users the new one.

## Current state

The box runs the meeting pipeline, two copies of Qwen3.8-27B, embeddings and reranking, Whisper and
OCR; FasterPPT was retired from it on 23 December. The 27B took about 24,000 requests a week before
its second copy. The gateway needs a key, stores no prompts or responses and keeps usage metadata
for seven days. The moved apps call the box with gateway keys of their own. Its chat UI and NexusOS
are scaled to zero as a rollback, and the translation pod stays as the OCR backend.

## Open threads

- From 29 December, with Kam's go-ahead: dump the NexusOS volume, delete the box's old chat and
  NexusOS objects, then archive the roadmap.
- Run the restore drill on the 15 December backup bundle.
- Scrape Traefik's metrics, so an error in front of the gateway becomes visible.
- Kam's registration items for the moved apps: identity fields, tiering and a weekly in-app NexusOS
  backup.
