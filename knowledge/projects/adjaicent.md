---
kind: project-brief
title: ADJAICENT
project: adjaicent
sessions_through: 2026-09-18
generated: 2026-09-21
---

## What it is

ADJAICENT is an internal Chrome extension, an in-house fork of Page Assist, that brings the
organisation's AI service into any webpage. It offers a sidepanel chat, a full-tab Web UI,
right-click quick actions on selected text, document upload, voice input, chat about the
current page and, since v1.0.8, chat export. It was built around one fixed internal
vLLM-backed endpoint. Since September users can also connect their own OpenAI-compatible
endpoints, such as a hosted API or a local Ollama, LM Studio or llama.cpp server. It is
distributed unlisted through the Chrome Web Store and has an end-user guide.

## Evolution

After a first session repairing the dev environment (Chrome 137+ ignores WXT's
`--load-extension`), a capability config gated the out-of-scope upstream features (MCP,
RAG, web search, TTS). The fork was then
made to behave like a product: thinking toggle, branding, upload formats, `chat` as the
default model, a seeded prompt library. The July release push covered store paperwork,
narrowed host permissions and a privacy policy. Post-release work moved speech-to-text to a
realtime WebSocket, added a user guide, and fixed page chat in v1.0.3 and v1.0.4.

September reversed the single-endpoint design. CAP-25 added custom OpenAI-compatible
providers, and CAP-26 folded three settings pages into one Connections page, with a first
run that accepts either the organisation key or the user's own endpoint. Page chat was
changed to follow the active tab, and imported models were classified as chat or embedding.
Voice-submit races were fixed for v1.0.7, and chat export to PDF, Word and Markdown shipped
as v1.0.8.

## Key decisions

- **Gate, don't delete.** Out-of-scope upstream features sit behind flags in
  `src/config/features.ts`, so each one can be restored by flipping a boolean.
- **Narrow `host_permissions` to the one backend host, and grant user endpoints at
  runtime.** Broad scope is the main cause of Web Store review delays. A custom provider's
  origin is requested from `optional_host_permissions` inside the user's Save click, with
  the port stripped, so v1.0.5 needed no manifest change.
- **Collapse provider types into one generic `custom` row.** Every listed server is just an
  OpenAI-compatible `/v1` endpoint, so a twelve-entry type dropdown only added confusion.
- **Page chat follows the active tab rather than the tab it started on.** The side panel
  is window-scoped, so binding to the start tab answered about a page the user had left.
  Unreadable tabs, such as `chrome://` pages, are the one exception.
- **Export PDF through a print tab, not a PDF library.** Text stays selectable, KaTeX and
  tables render as on screen, and the bundle does not grow. All formats share one
  normalised chat model, so they cannot disagree about what a chat contains.

## Current state

The type check and production builds pass. v1.0.7 and v1.0.8 are tagged, and the v1.0.8
zip is built. The features are mature, but there are no automated tests. Verification is
manual and mostly unrecorded, and the September connection, tab-following and
model-classification work has never been run in a real browser.

## Open threads

- v1.0.8 is not yet pushed or submitted. `main` and the `v1.0.7`/`v1.0.8` tags are local,
  and the zip needs uploading through the README "Publishing" runbook.
- The manual smoke tests are a backlog: Connections and first run (org key only, local only,
  declined permission prompt), voice-submit races, a real Save-as-PDF, a `.docx` opened in
  Word, and uncapped page context on a long article.
- Copy and download Markdown no longer match: `formatAsMarkdown` keeps images and thinking,
  while `toMarkdown` drops them.
- Page extraction gaps remain: Defuddle discards non-article DOM, and the one-shot HTML
  snapshot misses lazy-loaded content.
