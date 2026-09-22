---
kind: theme
title: Speech and meetings
generated: 2026-09-21
---

Meeting capture is the portfolio's longest-running application thread, and the one where the architecture visibly matured through splitting.

It starts with [Parakeet Whisper-Compatible API](/projects/parakeet-diarized), a drop-in replacement for OpenAI's Whisper API built on NVIDIA's Parakeet-TDT 0.6B V2, serving every standard Whisper response format with word- and segment-level timestamps and optional Pyannote speaker diarization. It is the GPU engine the rest of the stack submits work to.

[TransMeet](/projects/transmeet) began as the whole product: a Chrome MV3 extension recording browser-tab and microphone audio from Cisco Meeting Server web meetings on two on-prem deployments. The decisive move was narrowing it. Everything except record-and-upload was lifted out into [transmeet-server](/projects/transmeet-server), leaving the extension a thin client (now v3.21.0) and giving the backend ownership of ASR orchestration, the meeting page, speaker renaming, LLM summarisation with templates, Mattermost DM delivery and retention sweeps. The access model there is worth noting: there is no login at all — the capability link in the Mattermost DM is the permission, and everything ages out after a retention window, which is a deliberate trade of convenience against a login system nobody wanted to run. In September the server gained a second way in: paste or upload a transcript exported by another meeting tool and get the same rename and summary workflow, with no recording at all.

[gx10-meet](/projects/gx10-meet) is the thread's second generation, rebuilt for different hardware. Forked from the TransMeet dashboard but deliberately decoupled from Mattermost, it packages the whole stack — Parakeet-TDT with pyannote diarization, 27B summarisation on vLLM (reached through the platform's `meet-summariser` alias since September), a FastAPI/SQLite dashboard with a live streaming transcript — onto the gx10 DGX Spark box, where ARM64 and Blackwell support meant the dependency stack itself was much of the work.

The theme's through-line is that transcription quality was never the hard part. The hard parts were audio capture inside a managed browser, keeping a GPU engine fed without serialising everything behind one lock, and deciding who may read a transcript once it exists.
