---
kind: project-brief
title: TransMeet
project: transmeet
sessions_through: 2026-10-26
generated: 2026-12-23
---

## What it is

TransMeet is a Chrome MV3 extension that records meeting audio (browser tab plus microphone) from
Cisco Meeting Server web meetings. It uploads the recording to an internal GPU-hosted transcription
service, which sends back a diarized transcript and an LLM summary as a Mattermost DM link. It was
built as an internal tool for two on-prem CMS deployments. Today it is a thin record-and-upload
client (v3.21.0) paired with a separate `transmeet-server` backend.

## Evolution

The first session replaced `getDisplayMedia()` with `chrome.tabCapture` plus an offscreen document
to get rid of Chrome's sharing banner. That led to months of work against Chrome's offscreen audio
stack, including the finding that offscreen documents cannot call `getUserMedia` for a microphone at
all. The backend moved from a local Whisper server to a Parakeet diarization service with an async
job API, behind a GPU box whose self-signed certificate broke service-worker fetches. A results page
with Qwen-backed summaries was built, then deleted: v3.0.0 moved transcript, summary, retention and
results UI to `transmeet-server`. After that the work was productisation: a host-only gate that
fought the Cisco Momentum DOM for a dozen sessions before being dropped, Web Store packaging,
background uploads from IndexedDB, and audio-health checks after users uploaded dozens of silent or
header-only recordings. In August v3.20.x found the root cause of false meeting-end detection, added
a mic picker and fixed the bugs a pre-release review found. September's v3.21.0 added a "Record this
tab anyway" button for non-meeting pages. It also limited the chat notice to real meeting pages, so
a recording started on Mattermost can no longer type the notice into an open channel.

## Key decisions

- **tabCapture plus an offscreen document over `getDisplayMedia()`**: the official MV3 path since
  Chrome 116, and the only way to avoid the "Sharing this tab" banner and picker.
- **v3.0.0: the server owns everything except capture**: keeping transcript, summary and retention
  on the client meant meeting content on the recording machine and a 1200-line service worker of
  polling and storage code.
- **Dropped the host-only recording gate (v3.15.0)**: real participant rows carry no "Host" keyword,
  so genuine hosts were locked out. The chat notice and popup disclaimer cover consent.
- **Record-anyway reuses the Start path instead of adding a flag to `handleToggle`**: the button
  calls the same `startRecordingFlow()`, which guarantees identical behaviour and keeps the stop
  branch out of reach. Uncapturable-page errors live in the shared `applyStartResult` so a page
  never gets two different messages.

## Current state

Recording, background upload with progress, stall detection and retry, audio-health warnings on the
toolbar badge, false-meeting-end guards and Mattermost delivery all work. 145 tests pass across 8
files. v3.21.0 is packed as `releases/transmeet-v3.21.0.zip`. Its Web Store disclosures and privacy
policy have been refreshed from their v3.11.0 baseline, but it has not been uploaded yet.
Distribution is still load-unpacked zips plus an unlisted Web Store listing. On 26 October
[marvin-base](/projects/marvin-base) recorded that the webbridge meeting platform had been retired;
no log here says yet what that means for the extension.

## Open threads

- Kam's manual checklist on an unpacked v3.21.0 build is still to run. The must-pass is that
  Record-anyway on Mattermost posts no notice. After that comes the unlisted Web Store upload,
  updating the hosted privacy-policy gist and archiving the record-anyway roadmap.
- The v3.20.x browser verification on a real CMS meeting was only partly done: the badge surviving
  popup close, live tab-analyser readings and the mic picker end to end.
- The `transmeet-server` change for fail-fast no-audio classification and an 8 KiB ingest floor must
  deploy strictly after the extension rolls out. A server-side ~60 s ingest timeout that gives 502s
  on large uploads is still open.
