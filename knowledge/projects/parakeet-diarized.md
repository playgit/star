---
kind: project-brief
title: Parakeet Whisper-Compatible API
project: parakeet-diarized
sessions_through: 2026-06-18
generated: 2026-07-28
---

## What it is

Parakeet Whisper-Compatible API is a drop-in replacement for OpenAI's Whisper API built on NVIDIA's Parakeet-TDT 0.6B V2 model, serving all standard Whisper response formats (json, text, srt, vtt, verbose_json) with word- and segment-level timestamps and optional speaker diarization via Pyannote.audio. It is the GPU transcription engine behind the meeting stack: [transmeet-server](/projects/transmeet-server) submits audio and polls it through its async job API, on behalf of recordings made by the [TransMeet](/projects/transmeet) extension.

## Evolution

The project moved fast in March 2026: within three days of the first recorded session it went from bug-fixing and a first front-end to "everything works", then speed optimisation, hitting 25x real-time transcription throughput and getting dockerized. April broadened it beyond pure ASR: entity extraction over transcripts using a local LLM (Qwen 3.5), initially served via Ollama and then replaced with a llama.cpp server running under Docker with CUDA. April also wired it into the meeting stack — an async job queue API (`POST`/`GET /v1/jobs`) was added explicitly for TransMeet polling, along with audio logging — and fixed a consequential correctness bug: the Lhotse dataloader was silently producing empty transcriptions and was bypassed with an alternative loading path (a fix the TransMeet sessions reference as unblocking their silent-audio debugging). After a quiet spell, a June session added an admission gate and a status-aware job reaper for resilience under launch bursts.

## Key decisions

The session records for this project are commit-derived and carry no explicit decision logs, so rationale below is limited to what the commits themselves state:

- **Async job queue API instead of synchronous transcription calls** — added specifically so TransMeet-side callers could submit and poll long-running jobs rather than hold an HTTP request open for the duration of ASR.
- **Bypass the Lhotse dataloader** — the standard loading path was returning empty transcriptions for valid audio; an alternative data-loading mechanism restored consistent output.
- **Replace Ollama with a llama.cpp server (Docker + CUDA) for entity extraction** — moved the local-LLM serving layer to a dedicated GPU-backed llama.cpp container.
- **Dockerized deployment** — containerised early (mid-March) alongside the 25x real-time milestone, making it deployable as a service rather than a script.
- **Admission gate plus status-aware reaper** — added to keep the API stable under sudden traffic spikes ("launch-burst resilience"), gating new work and reclaiming stale jobs by status.

## Current state

A dockerized, GPU-accelerated transcription service that reaches roughly 25x real-time throughput, exposes Whisper-compatible endpoints plus an async job queue, supports optional diarization, performs local-LLM entity extraction, and has burst-resilience controls (admission gate, reaper) as of June 2026. It is in production use as the ASR backend that transmeet-server polls; that stack's sessions confirm live traffic flowing through it.

## Open threads

The sessions record no explicit remaining-work items, so these are inferred from the surrounding stack rather than stated backlog:

- Long-recording throughput is the acknowledged real constraint for transmeet-server's multi-hour-meeting support; no validated numbers for it exist in the session data.
- The entity-extraction pipeline (Qwen 3.5 via llama.cpp) has no recorded evaluation or downstream consumer in these sessions.
- The June admission-gate/reaper work has no recorded follow-up verifying behaviour under a real launch burst.
