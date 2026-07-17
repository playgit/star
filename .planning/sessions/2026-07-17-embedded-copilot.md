# Session: Embedded AI Copilot

**Date:** 2026-07-17
**Branch:** main

## Summary

Built an in-app AI copilot for the Star dashboard from scratch, adapting the reference design
in `docs/copilot-design-guide.md` (written for a multi-user FastAPI+React app) to Star's
realities: single-user, no auth, read-only/regenerable SQLite, all-server-components with zero
prior client JS, and a laptop-local LM Studio endpoint. The copilot is a chat drawer available
on every page that answers questions about the portfolio — summarizing projects/sessions,
ranking technologies, listing work by date — by streaming from an OpenAI-compatible endpoint
and calling READ tools over the existing `src/lib/queries.ts`, plus a BM25 help corpus for
"how do I use this" questions. It introduces the app's first `"use client"` components and its
first API routes, kept isolated under `src/components/copilot/`, `src/lib/copilot/`, and
`src/app/api/copilot/`. Cut from the guide (deliberately): auth/authorization scoping,
PROPOSE/draft-write tools (data is read-only), the renameable-terminology layer, and the admin
settings panel (config lives in `config/portfolio.json` + `COPILOT_*` env instead). Verified
end-to-end: `tsc` + `lint` clean, and live runs (curl-blocked, so via a Node SSE client and
Playwright) confirmed the config probe, streamed answers, `search_help` citing docs, the
`search_projects→get_project` and `tech_stats` tool loops, page-context resolving directly via
`get_project`, error recovery, the 400 guard, and the real drawer rendering markdown with
entity-resolved prompts and follow-up chips.

User decisions taken during planning: works **local + devserver**; chat history in
**localStorage** (server stays stateless); **build a small help corpus**; **config file + env**
(no settings UI).

## Changes

New — backend libs (`src/lib/copilot/`):
- `config.ts` — `getCopilotConfig()`; precedence `COPILOT_* env → portfolio.json copilot block → lmstudio block`; `portfolio.json` read is try/caught (absent in the dockerignored prod image); `enabled` requires a resolved baseUrl.
- `llm.ts` — streaming OpenAI-compatible client (`streamCompletion` async generator); fragmented tool-call accumulation by index, in-stream `{error}`-on-HTTP-200 detection, streaming-safe `<think>` stripper (handles tags split across deltas) + `stripThink` final pass, `AbortSignal.any` polyfill, 120s timeout, `chat_template_kwargs.enable_thinking` when `disableThinking`.
- `tools.ts` — 9 READ tools + `search_help`, OpenAI function schemas + `runTool` dispatch, each wrapping a `queries.ts` fn, try/caught to `{error}`, results capped 8k chars; `summarizeResult` for activity rows.
- `prompt.ts` — single system message (LM Studio rejects a 2nd system turn) with identity/domain/tool-guidance/rules + injected basics block + per-turn page context (clamped 500 chars).
- `help.ts` — loads `help_content/*.md` via `gray-matter`, chunks by `##`, title-weighted BM25 (`k1=1.5,b=0.75`, cached), `searchHelp()` + `getBasicsBlock()`.

New — API routes (`src/app/api/copilot/`):
- `config/route.ts` — `GET` → `{enabled, model}` probe (nodejs runtime, force-dynamic).
- `chat/route.ts` — `POST` streaming SSE; stateless (client sends trimmed history); char-budgeted history trim + same-role coalesce; 6-round tool loop; events `token|tool_call|tool_result|done|error` + `: ping` heartbeats; 503 when disabled, 400 on bad body; SSE headers incl. `X-Accel-Buffering: no`.

New — frontend islands (`src/components/copilot/`):
- `types.ts`, `stream.ts` (client SSE reader), `context.ts` (route→descriptor map), `suggestions.ts` (route-aware chips), `CopilotProvider.tsx` (config gate + open state + pending-prompt + entity registration keyed by pathname), `CopilotDrawer.tsx` (streaming UI, localStorage history, resizable width, markdown via react-markdown/remark-gfm, activity rows, context pill, follow-up chips), `CopilotLauncher.tsx`, `AskButton.tsx`, `RegisterEntity.tsx`.

New — help corpus (`help_content/`): `basics.md` (`inject: basics`), `projects.md`, `sessions-and-search.md`, `technologies.md`, `the-copilot.md`, `glossary.md`.

Edited:
- `config/portfolio.json` — added `copilot` block (enabled/baseUrl/model/maxTokens/temperature/timeoutMs/disableThinking).
- `next.config.ts` — `outputFileTracingIncludes: { "/api/copilot/chat": ["./help_content/**"] }` so the corpus ships in the standalone image.
- `package.json` / `package-lock.json` — added `react-markdown` + `remark-gfm`.
- `src/app/globals.css` — added `.copilot-prose` markdown styling block.
- `src/app/layout.tsx` — wrapped body in `<CopilotProvider>`, mounted `<CopilotLauncher/>` + `<CopilotDrawer/>`.
- `src/app/projects/[slug]/page.tsx`, `src/app/sessions/[id]/page.tsx`, `src/app/day/[date]/page.tsx` — added `<RegisterEntity/>` + `<AskButton/>`.
- `docs/copilot-design-guide.md` — the reference design guide this feature adapts (added to the repo).

## Decisions & Rationale

- **No PROPOSE/write tools, no auth scoping** → Star's data is read-only and fully regenerated by ingest/enrich; there is nothing to draft and one user, so those guide layers were dropped entirely.
- **localStorage history, stateless server** → `star.db` is read-only in prod and regenerated, so chat can't live there; the client owns history and sends trimmed turns each request, eliminating a conversations table and the SSE `conversation` event.
- **Config via env-first, portfolio.json fallback** → the image `.dockerignore`s `config/`, so prod config MUST come from `COPILOT_*` env; the `portfolio.json` read is optional and try/caught.
- **`outputFileTracingIncludes` for help_content** → `output: "standalone"` won't trace a runtime-read glob; without this the corpus is missing from the image. (Nested `help_content/*.md` survives the `.dockerignore` `*.md` rule because Docker's `*` doesn't cross `/`.)
- **Single system message** → LM Studio chat templates hard-fail on a second system turn; page context is appended to the one system string.
- **BM25 over embeddings** → at ~dozens of help chunks a title-weighted BM25 beats an embedding stack's cost/drift.

## Remaining Work

- **Prod enablement is intentionally gated.** The feature is wired for the devserver but disabled there until someone sets `COPILOT_ENABLED=1`, `COPILOT_LLM_URL` (a reachable OpenAI-compatible endpoint — LM Studio is laptop-local and unreachable from the container), and `COPILOT_MODEL` in the container env, and confirms the TLS gateway does not buffer the SSE stream (`X-Accel-Buffering: no` covers nginx-style proxies). Left unset, all copilot surfaces stay hidden in prod.
- **Not committed in this session:** the pre-existing unrelated change to `scripts/sync-data.sh` (left untouched, out of this commit).
- Optional follow-ons: a `/help` page rendering the same corpus ("one corpus, two consumers"); a "Test connection" affordance; driving the Stop button / history-reload paths in an automated test (endpoints proven, those UI paths were exercised manually via the code but not scripted).

## Resumption Context

Key files to review when picking this up:
- `src/app/api/copilot/chat/route.ts` — the SSE tool loop (entry point)
- `src/lib/copilot/llm.ts` — streaming client + think-stripper
- `src/lib/copilot/tools.ts` — tool schemas/dispatch (where to add or adjust tools)
- `src/components/copilot/CopilotDrawer.tsx` — the client drawer (largest UI surface)
- `src/lib/copilot/config.ts` — config precedence (env vs file)
- `CLAUDE.md` — the LM Studio port 1235 / thinking-model gotchas still apply

Suggested opening prompt for next session:
> "The Star copilot is built and verified locally (see .planning/sessions/2026-07-17-embedded-copilot.md). Help me enable it on the devserver: figure out a reachable OpenAI-compatible LLM endpoint, add the COPILOT_* env vars to the container/compose, and confirm SSE streams through the TLS gateway without buffering."
