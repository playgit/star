---
kind: project-brief
title: TransMeet
project: transmeet
sessions_through: 2026-06-04
generated: 2026-07-28
---

## What it is

TransMeet is a Chrome MV3 extension that records corporate meetings (Cisco CMS/Momentum and related web-bridge platforms on the corp domains) by capturing tab audio plus the user's microphone, then uploads the recording for transcription and summarisation. Since the v3.0.0 split it is deliberately a thin client — record and upload only — with everything downstream (ASR orchestration, transcript view, speaker rename, LLM summary, Mattermost delivery, retention) living in [transmeet-server](/projects/transmeet-server). Distribution is internal: a packaged "load unpacked" zip plus an unlisted Chrome Web Store build.

## Evolution

The first month (late March through April 2026) was an audio-capture war: migrating from `getDisplayMedia()` to `tabCapture` with an offscreen document, then a long chain of silent-audio bugs — suspended AudioContexts in offscreen documents, tab-audio passthrough muting, and the discovery that offscreen documents cannot capture the microphone reliably, eventually resolved via port-based RPC and a reworked capture path. April also brought two full code audits (a 23-issue audit with 19 fixes shipped as v2.5.0) and the first LLM summaries, generated client-side against a Qwen model behind LiteLLM. Late April was the pivot: v3.0.0 stripped the extension down to record-and-upload against the new [transmeet-server](/projects/transmeet-server) backend (which in turn drives [Parakeet Whisper-Compatible API](/projects/parakeet-diarized) for ASR). May was dominated by real-user friction: the host-only recording gate fought a dozen Cisco DOM variants before being deleted outright in v3.15.0, a manual "H" force-record key was added, onboarding was linearised, and Web Store review forced a host-permissions redesign. June shipped the upload overhaul: background uploads from IndexedDB with a real progress bar and no hard size cap (v3.17.0).

## Key decisions

- **`tabCapture` + offscreen document over `getDisplayMedia()`** — eliminates Chrome's "Sharing this tab" banner and picker dialog; the official MV3 approach since Chrome 116.
- **Thin-client v3.0.0 split** — the wholesale rewrite of the service worker and popup was chosen over surgical edits because the deletion list (40+ symbols) made a clean rewrite the smaller diff; the client-side state machine lost `PROCESSING` entirely since polling moved server-side.
- **All server fetches proxied through the offscreen document** — service-worker fetches fail against the self-signed-cert deployment, while offscreen pages inherit the browser's cert trust; the SW remains the polling driver and single owner of the server URL because `chrome.storage` is undefined in offscreen contexts.
- **Public DNS alias over broad host permissions** — after Web Store reviewers rejected `http://*/*`, an A-record on a user-controlled public domain pointing at the internal server gave narrow permissions without leaking the internal hostname.
- **Host-only gate deleted, not patched again** — after 10+ iterations chasing participant-list DOM variants, the gate produced more false blocks than protection; full deletion beat keeping dead detection code.
- **Uploads read from IndexedDB, not memory** — decouples upload from recording so back-to-back meetings work; uploads are FIFO-serialised to avoid splitting the single LAN uplink.

## Current state

At v3.18.0 the record → upload → DM-link flow works end-to-end against the production server. Onboarding (Mattermost username + disclaimer) is one-time, a mic-permission hard gate prevents tab-only recordings, a chat notice is auto-posted when recording starts, and stranded-upload states self-heal to a retryable FAILED. Internal packaging and the unlisted Web Store path both exist. Test coverage is still manual — there is no automated extension test suite.

## Open threads

- Live in-browser verification of the v3.17.0 background-upload flow (record A, immediately record B, SW-kill recovery) and the v3.18.0 "H" key was still pending.
- The deferred "double-held audio" finding: recording chunks held in memory and IndexedDB simultaneously.
- The published privacy-policy gist needed a re-push after `docs/PRIVACY_POLICY.md` changed.
- No automated test framework (`npm test` is a placeholder) — flagged since the April audits.
