---
kind: theme
title: Self-hosted AI infrastructure
generated: 2026-12-23
---

The most consistent commitment across this portfolio is that AI runs on hardware the organisation
owns, with a gateway in front of it and the runbook kept as a tracked artefact.

The anchor is Wanda, one k3s server with four NVIDIA L40S cards.
[marvin-base](/projects/marvin-base) built it from April 2026, growing a meeting-transcription box
into a general platform: a keyed model gateway that stores no prompts, a chat UI, translation,
speech-to-text and internal web apps. Since September [wanda-gpu-2](/projects/wanda-gpu-2) has been
the source of truth for what runs there. It caps each key's parallel requests, because a few agents
sending long prompts could starve everyone else, and records what every model name really serves
from the live pods.

In December the platform narrowed on purpose. Translation, the chat UI and NexusOS moved to the
corporate Kubernetes platform, which has no GPUs, and now call back to Wanda for their models. What
stays is the inference layer: two copies of a 27B general model, speech, OCR, embeddings and
reranking. The specialist translation model, kept in August because legal and bank documents need
literal fidelity, was replaced on 22 December by the general model with a tuned prompt, after three
evaluation rounds.

A second machine got its own layer in August. [gx10-platform](/projects/gx10-platform) fronts a DGX
Spark with 128 GB of unified memory, where one shared ceiling made a memory budget and a normative
app contract the central idea. Apps ask the gateway for a role such as `meet-summariser` rather than
a model, so a model swap changes no app. Since October its work is logged in [gx10](/projects/gx10),
and it has become the place to try new models: each is measured in a throwaway container, then
admitted by name with its worst memory draw as its budget. Four have joined since November.

The workloads are local too: [Translate](/projects/translate), transcription in
[Parakeet](/projects/parakeet-diarized) and [gx10-meet](/projects/gx10-meet), decks in
[FasterPPT](/projects/pptx-harness) until it was retired from Wanda in December, and the model calls
behind [Clarity](/projects/action-tracker), [RISE Interactive](/projects/RISE-interactive)'s lesson
chat, [Compass](/projects/gods-eye) and [Star](/projects/star).
[auto-ontology](/projects/auto-ontology) began porting a fork of NVIDIA's Auto-Ontology onto the
internal models in November.

Commercial services appear only where the venue or the job requires it. [SLS
2026](/projects/sls-2026) ran its summit from a cloud host that cannot reach the GPU platform, the
narrated product films use a commercial voice, and Compass uses a cloud model to referee its trials,
while Kam ruled one out for the extraction itself.
