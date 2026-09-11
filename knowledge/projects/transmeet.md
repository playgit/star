---
kind: project-brief
title: TransMeet
project: transmeet
sessions_through: 2026-08-20
generated: 2026-09-11
---

## What it is

TransMeet is a Chrome MV3 extension that records meeting audio — browser tab plus microphone — from Cisco Meeting Server web meetings and uploads it to an internal GPU-hosted transcription service, which returns a diarized transcript and LLM summary as a Mattermost DM link. It is an internal tool for two on-prem CMS deployments. Today it is a thin record-and-upload client (v3.20.1) paired with a separate `transmeet-server` backend.

## Evolution

The first session replaced `getDisplayMedia()` with `chrome.tabCapture` plus an offscreen document to remove Chrome's sharing banner. That opened months of work against Chrome's offscreen audio stack: an AudioContext that starts suspended, a graph that will not schedule without a path to `destination`, and the finding that offscreen documents cannot call `getUserMedia` for a microphone at all. The backend moved from a local Whisper server to a Parakeet diarization service with an async job API, then behind a Traefik ingress on a GPU box whose self-signed certificate broke service-worker fetches. A results page with a hand-rolled Markdown renderer and Qwen-backed summaries was built, then deleted: v3.0.0 moved transcript, diarization, summary, retention and results UI to `transmeet-server`, halving the service worker and leaving nothing meeting-related on the recording machine. The rest was productisation — a host-only gate that fought the Cisco Momentum DOM for a dozen sessions before being dropped, zip packaging and Chrome Web Store prep, background uploads from IndexedDB, and audio-health instrumentation after one user uploaded 38 silent recordings in two hours.

## Key decisions

- **tabCapture plus an offscreen document over `getDisplayMedia()`** — the official MV3 path since Chrome 116, and the only way to avoid Chrome's "Sharing this tab" banner and picker on every recording.
- **v3.0.0: the server owns everything except capture** — transcript, speaker mapping, summary, retention and results UI moved to `transmeet-server`, because keeping them client-side meant meeting content on the recording machine and a 1200-line service worker of polling and storage code.
- **All backend HTTP routed through the offscreen document, not the service worker** — MV3 service workers do not inherit user-accepted self-signed certificate exceptions, so every fetch failed there.
- **A public DNS alias (`tm.client-a.example`) A-recorded to an internal address** — chosen after the Web Store rejected broad `http://*/*` host permissions, and in preference to publishing the internal hostname or routing meeting audio over the public internet.
- **Dropped the host-only recording gate entirely (v3.15.0)** — real participant rows read `Name | You` with no "Host" keyword, so genuine hosts were locked out behind an undocumented hotkey; the chat notice and popup disclaimer cover consent without a detection heuristic.
- **Never withhold an upload on a local audio-health verdict** — a bytes-per-second threshold was removed once already for discarding legitimately quiet meetings; the client warns, the server decides.

## Current state

Recording, background upload from IndexedDB with byte-level progress, stall detection and retry, audio-health warnings on a toolbar badge, and Mattermost delivery all work. 91 tests pass across five files, covering the service-worker state machine and the audio monitor. Distribution is internal load-unpacked zips from `npm run pack`; an unlisted Web Store listing has been prepared and submitted once. v3.20.1 is committed but unpublished.

## Open threads

- Browser verification of v3.20.x on a real CMS meeting is incomplete — badge and warning surviving popup close, tab-only analyser readings, mic picker end-to-end.
- Web Store release is unfinished: packaging the current version, refreshing `CHROME_WEBSTORE_DISCLOSURES.md` (still describing v3.11.0), and resubmitting.
- The `transmeet-server` change adding fail-fast no-audio classification and an 8 KiB ingest floor must deploy strictly after the extension rolls out, since it depends on v3.19+ clients.
- A server-side ~60s ingest timeout producing 502s on large uploads is still open.
