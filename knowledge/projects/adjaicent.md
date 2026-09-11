---
kind: project-brief
title: ADJAICENT
project: adjaicent
sessions_through: 2026-07-30
generated: 2026-09-11
---

## What it is

ADJAICENT is an internal Chrome browser extension — an in-house fork of Page Assist — that puts the organisation's AI service into any webpage: a sidepanel chat, a full-tab Web UI, right-click quick actions on selected text (summarise, explain, rephrase, translate), document upload, voice input, and chat about the current page. It talks to one fixed internal gateway (`tm.client-a.example/v1`) fronting vLLM, serving a single reasoning model exposed as `chat`. By the last session it is a packaged product at v1.0.4, distributed unlisted through the Chrome Web Store with an end-user guide.

## Evolution

The first session was environment repair — Chrome 137+ silently ignores the `--load-extension` flag WXT's dev runner relies on, so the dev browser launched with no extension at all. Work then turned to scoping: the fork inherited the whole upstream feature surface (MCP, RAG, web search, TTS, model management), so a capability config file was introduced and every out-of-scope surface gated behind its flags. A middle stretch made the fork behave like a product for the internal endpoint — wiring the thinking toggle into the OpenAI-compatible request, replacing placeholder branding, broadening upload formats, auto-selecting the `chat` model on first run, and seeding a starter prompt library. Attention then shifted to release: store paperwork, narrowed host permissions, a pre-release bug sweep, a published privacy policy. The final phase is post-release operation — migrating speech-to-text from batch HTTP to a realtime WebSocket, writing the end-user guide, fixing page chat answering about the wrong tab (v1.0.3), and removing a hidden 4028-character truncation on page context (v1.0.4).

## Key decisions

- **Gate, don't delete.** Out-of-scope upstream features are hidden behind flags in `src/config/features.ts` rather than removed, so any capability can be restored by flipping one boolean. The convention governed later choices too: the batch STT path was kept behind `TRANSCRIPTION_MODE`, and the YouTube content script was excluded from the build but its file retained.
- **Always send `enable_thinking` explicitly** rather than only the off case, because the gateway's reasoning model thinks by default, so "off" has to be stated.
- **Narrow `host_permissions` to the single internal backend host**, chosen over keeping all-sites scope with a justification, because broad scope is the main cause of Web Store review delays; broad access moved to `optional_host_permissions` requested at runtime.
- **Seed the prompt library locally on first app open**, not via the `PROMPTS_ENDPOINT` fetch and not via `onInstalled` — the endpoint adds a backend dependency, and `onInstalled` never fires for already-installed users.
- **Remove the page-context cap entirely** instead of raising it, accepting the backend's `max-model-len` as the real ceiling so over-long pages fail visibly with a 400.

## Current state

Type-check and Chrome production builds pass consistently; v1.0.3 and v1.0.4 zips were cut. Realtime STT is verified end-to-end against the live server with synthesized audio (a server-side loopback bug was found and fixed along the way). Store paperwork, privacy policy Gist, disclosures, and a user guide all exist. The project is functionally mature but lightly tested at runtime — there are no automated tests and verification is manual.

## Open threads

- Manual smoke tests are outstanding across several releases: the uncapped page context on a long article, the real-microphone realtime STT path, and prompt-library seeding in a real browser.
- v1.0.4 is built but not uploaded to the Chrome Web Store; `main` is seven commits ahead of origin and the `v1.0.4` tag is local only.
- A second cause of incomplete page content remains unaddressed — Defuddle discards non-article DOM, and the one-shot HTML snapshot misses lazy-loaded below-the-fold content.
- The deferred PageAssist → ADJAICENT internal identifier rename still waits on an IndexedDB database-name migration decision.
