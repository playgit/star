---
kind: theme
title: Speech and meetings
generated: 2026-07-28
---

The meeting stack is a complete, in-production pipeline built across three coordinated projects. [TransMeet](/projects/transmeet) is the Chrome MV3 extension that records corporate meetings (Cisco CMS/Momentum web bridges) by capturing tab audio plus microphone. Its first month was an audio-capture war — suspended AudioContexts, tab-audio muting, offscreen documents that cannot reliably capture the mic — resolved through `tabCapture` with port-based RPC. The v3.0.0 split deliberately made it a thin client: record and upload only.

Everything downstream lives in [transmeet-server](/projects/transmeet-server): ASR orchestration, the token-gated meeting page with speaker rename, LLM summarisation, Mattermost DM delivery, exports, retention, and deletion — 205 passing tests, Prometheus SLO histograms, and hard-won operational policy ("never reject an upload for a bad Mattermost username" came out of a real lost-recording incident). The GPU engine underneath is [Parakeet Whisper-Compatible API](/projects/parakeet-diarized), a drop-in Whisper replacement on NVIDIA's Parakeet-TDT model with ~25x real-time throughput, optional Pyannote diarization, and an async job queue added specifically so transmeet-server could submit and poll long recordings. All of it runs on the [marvin-base](/projects/marvin-base) GPU platform, which handled the routing, TLS, observability, and multi-hour-meeting timeout fixes.

The thread continues beyond meetings. [ADJAICENT](/projects/adjaicent) migrated its voice input from batch HTTP transcription (10–20 second waits) to a realtime speaches WebSocket streaming PCM from an AudioWorklet with server-side VAD — the same speech infrastructure reused for interactive dictation. [Sovereign Translate](/projects/sovereign-translate) shares the pattern from the document side: OCR and translation on owned GPUs. The through-line is that audio and language processing that would normally require SaaS vendors runs entirely on internal infrastructure, end to end.
