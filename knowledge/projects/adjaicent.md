---
kind: project-brief
title: ADJAICENT
project: adjaicent
sessions_through: 2026-07-26
generated: 2026-07-28
---

**What it is** — ADJAICENT is an internal browser extension (a rebranded internal fork of an upstream open-source extension) for chatting with the company AI service from any webpage: a sidepanel chat with "chat with current page", a full-tab web UI, right-click quick actions on selected text (summarise / explain / rephrase / translate), document upload, and voice input. It talks to a fixed OpenAI-compatible gateway and is built with WXT/React/TypeScript.

**Evolution** — All twelve sessions land in July 2026, taking the fork from a broken dev setup to a store-ready release. Early work fixed the dev environment (Google Chrome 137+ silently ignores `--load-extension`, solved with a Chrome-for-Testing binary) and established the project's defining pattern: config-driven feature gating that hides the upstream's out-of-scope UI (MCP, RAG, web search, model management) behind flags, with the sidepanel as the default surface. Mid-month sessions wired the thinking toggle into the actual OpenAI-compatible request, rebranded icons and URLs, improved upload/STT/translate UX, seeded a starter prompt library, and set up Chrome Web Store publishing (unlisted listing, Gist-hosted privacy policy, `npm version` release flow) plus a pre-release bug sweep. Late July brought the largest technical change — migrating voice input from batch HTTP transcription (~10–20 s waits) to a realtime speaches WebSocket streaming PCM from an AudioWorklet, with server-side VAD committing utterances mid-speech — followed by an end-user guide and the v1.0.3 release fixing wrong-page answers in page chat and adding an anonymous per-install ID for gateway-side attribution.

**Key decisions**
- "Gate, don't delete": out-of-scope upstream features are kept intact behind feature flags rather than removed, because the team wants to re-enable them later without rebuilding.
- Always send an explicit `enable_thinking: true/false` (not just the off case), because the server default is ON, so OFF must be explicit and explicit true is deterministic and harmless.
- Realtime STT built as a facade over the old path, not a rewrite — the batch pipeline stays behind a `TRANSCRIPTION_MODE` config flip; AudioWorklet capture was required because the realtime API only accepts raw PCM16, rejecting MediaRecorder's webm/opus.
- Prompt library seeded from a local bundle rather than the `PROMPTS_ENDPOINT` fetch, because it works offline with no backend dependency; seeding runs on app open (flag-guarded), not `onInstalled`, so existing installs get seeded too.
- Page-chat sessions bind to a tab ID but detect page changes by URL comparison, giving one reset path whether the tab navigated or was closed; each reset starts a fresh history record so the old page's chat is preserved.
- `package.json` is the canonical version source via standard `npm version` (auto git-tags), instead of a custom bump script.

**Current state** — v1.0.3 is built, committed, tagged, and packaged (`build/adjaicent-1.0.3-chrome.zip`) ready for Chrome Web Store submission; realtime STT is verified against the deployed server; an end-user guide lives at `docs/USER_GUIDE.md`. Nothing has been pushed to the remote yet.

**Open threads**
- Push the release (`git push && git push --tags` — main is ahead of origin) and upload the v1.0.3 zip to the Chrome Web Store dashboard.
- Real-microphone smoke test of the realtime STT flow — the one step live probing could not cover.
- Fill the two placeholders in the user guide (store link, API key) — and reconsider distributing a real API key inside a shared document.
