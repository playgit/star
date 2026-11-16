---
kind: theme
title: Self-hosted AI infrastructure
generated: 2026-11-16
---

The most consistent commitment across this portfolio is that AI runs on hardware the organisation
owns, with a gateway in front of it and the runbook kept as a tracked artefact.

The anchor is [marvin-base](/projects/marvin-base), the configuration and runbook repository for the
GPU platform (Wanda): one k3s server with four NVIDIA L40S cards. Services keep their own repos but
are deployed, routed, monitored and recovered from it. Over 75 sessions it grew from a meeting
transcription box into a general platform: a keyed model gateway that stores no prompts, a chat UI,
translation, speech-to-text, deck generation and internal web apps. Its model operations include a
canary that restarts a CPU model that corrupts silently, GPU pinning for co-tenant pods, and a
bake-off that kept a translation model for literal fidelity. In October a retired meeting platform
let transcription drop to one worker, and a second copy of the 27B model took the spare memory on
its card.

A second machine got its own layer in August. [gx10-platform](/projects/gx10-platform) fronts a DGX
Spark with 128 GB of unified memory, where one shared ceiling made a memory budget and a normative
app contract the central idea. Apps ask the gateway for a role such as `meet-summariser` rather
than a model, and one command makes a model resident and points the role at it. In September its
panel was rebuilt in plain words after Kam could not tell what its controls meant, and it gained
image generation, a model hub, a chat and a Python client.

The workloads are local too: translation in [Sovereign Translate](/projects/sovereign-translate),
transcription in [Parakeet](/projects/parakeet-diarized) and [gx10-meet](/projects/gx10-meet), decks in
[FasterPPT](/projects/pptx-harness), and the model calls behind [Clarity](/projects/action-tracker),
[RISE Interactive](/projects/RISE-interactive)'s lesson chat, [Compass](/projects/gods-eye) and
[Star](/projects/star). In November [auto-ontology](/projects/auto-ontology) began porting a fork of
NVIDIA's Auto-Ontology onto the internal models, after first measuring the unchanged project on
NVIDIA's own cloud and harness. [AI Gateway](/projects/ai-dmz) is the governance counterpart,
obfuscating personal data before a prompt reaches any provider.

Commercial services appear only where the venue or the job requires it. [SLS 2026](/projects/sls-2026)
ran its summit from a Cloudflare host that cannot reach the GPU platform, so its AI coach used a
provider profile for that week, and the narrated product films use a commercial text-to-speech
voice.
