---
kind: project-brief
title: ai-hub
project: ai-hub
sessions_through: 2026-07-06
generated: 2026-07-28
---

**What it is**

AI Hub is a full-stack learning and portfolio-management platform: an interactive lesson reader with a split-view AI chat panel, a runnable prompt-template engine, and a Grid/Board/List portfolio explorer with full admin CRUD. It began as a discovery shell over the internal product portfolio and is now the single management tool for it, serving internal users from the kampoc devserver.

**Evolution**

The project launched in early April 2026 as a client-only Vite + React shell mapping 56 repos against the products in the orchestration briefs. Within days it pivoted from read-only shell to the portfolio's single admin tool, lifting the kanban board from poc-show and adding archive/delete, featured toggles, and a green-badge highlight editor. In parallel it integrated RISE-interactive training content via new public APIs and built the embedded lesson reader — split-view lessons with "Try in Chat" buttons, a persistent prompt library, and lesson-grounded chat suggestions. A visual redesign brought a multi-color per-page palette, lucide icons, mobile bottom tabs, and a light theme. Late April the Experiment page became a template engine: typed form fields, `{{variable}}` placeholders, real LLM execution. The structural turn came in May: the Express + better-sqlite3 backend was absorbed into the repo, retiring poc-show and making AI Hub a single-deployable Node container. June was demo-platform work — standalone HTML demos with an injected `window.storage` bridge, and the live SLS survey (hidden admin panel, CSV export, wipe). July closed the loop on real inference: the chat now authenticates against the internal LiteLLM/Qwen3 endpoint on wanda-gpu-2 with a real API key.

**Key decisions**

- Vite + React SPA over Next.js — a client-side shell, not SSR, matching the sibling poc-show/ai-show stack.
- AI Hub became the single admin tool (poc-show demoted to backend, then absorbed) because kampoc's edit UX was poor and one management surface was wanted; better-sqlite3 was chosen over poc-show's sql.js because its synchronous API removes the in-memory-then-flush pattern while keeping an identical file format.
- Chat responses were mocked in Phase 1 — real inference was deferred until the [AI Gateway](/projects/ai-dmz) sandbox path existed, to avoid API-key handling in the client.
- Archive reused the existing `archived` status rather than a new `hidden` field, keeping the schema unchanged and the existing filter logic intact.
- The legacy `stage` column was retired (nulled) rather than kept in sync with `status`, because syncing would require every write path to remember it — this fixed projects silently reverting after restarts.
- API key delivered via client env var / Docker build arg rather than a backend proxy — the site is LAN-only and the SSE proxy work wasn't justified for a low-value key.

**Current state**

A self-contained Node container (SPA + API + SQLite) deployed on `devserver.internal.example` with a host-specific `DEPLOY.md` runbook. Live LLM chat works end to end; demos including the SLS survey are in production; admin lifecycle management is complete. Mature and actively used.

**Open threads**

- Finish the devserver deploy of the LLM API key (`.env` with `VITE_LLM_API_KEY` on the box, then pull + rebuild, minding the DEPLOY.md port-strip dance).
- Optional: relax the SLS survey Q2 rule from "exactly 3" to "up to 3" selections.
- Chat panel default size/minimum constants in `ChatPanel.tsx` may need tuning; the resizable-panel session verified against a driven store, not a live LLM stream.
