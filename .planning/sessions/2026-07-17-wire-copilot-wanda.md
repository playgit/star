# Session: Wire copilot to wanda-gpu-2 chat model

**Date:** 2026-07-17
**Branch:** main

## Summary

Repointed the embedded AI copilot from the local LM Studio endpoint to the
org's on-prem **wanda-gpu-2** GPU box (`https://wanda-gpu-2.lat.internal.ru.com/v1`),
using its `chat` model (Qwen3.6-27B on GPU, 128K ctx, tool-calling). The box runs a
LiteLLM proxy that is OpenAI-compatible and requires an `Authorization: Bearer sk-…`
key, so **no client code changed** — the existing streaming client
(`src/lib/copilot/llm.ts`) already handles Bearer auth, fragmented `tool_calls`,
SSE parsing, `<think>` stripping, and `enable_thinking:false`. This was purely a
config change across the two channels the app uses (committed `portfolio.json` for
local dev, compose env for the dockerignored box). Also bundled two small in-flight
tweaks that were already in the working tree.

## Changes

- `config/portfolio.json` — `copilot` block: `baseUrl` → wanda `/v1`, `model` →
  `"chat"`, `disableThinking` → `true` (spec recommends thinking-off for snappy
  interactive chat). This is the **local dev** default (config/ is dockerignored).
- `docker-compose.yml` — added copilot env for the **devserver** container
  (`COPILOT_LLM_URL`, `COPILOT_MODEL`, `COPILOT_DISABLE_THINKING`), plus
  `COPILOT_API_KEY=${COPILOT_API_KEY:?…}` interpolated from a gitignored `.env`
  next to compose on the box. Needed because `config/` never reaches the image.
- `.env.local` (gitignored, NOT committed) — holds the real `COPILOT_API_KEY` for
  `npm run dev`; created this session and the user pasted the key.
- `src/components/copilot/CopilotDrawer.tsx` — composer textarea now auto-grows to
  fit content (max-h-32 → max-h-48, overflow-y-auto). Pre-existing in-flight tweak.
- `scripts/sync-data.sh` — mode bit only (100644 → 100755, made executable).

## Decisions & Rationale

- **Secret in env, non-secret in config** → `baseUrl`/`model`/`disableThinking` are
  safe to commit (internal hostname, not secret); the `sk-` key is not. Local key
  lives in gitignored `.env.local`; box key in a gitignored `.env` that compose
  interpolates via `${COPILOT_API_KEY:?…}` (fails loudly if unset, never committed).
- **`disableThinking: true`** → wanda's spec explicitly says `enable_thinking:false`
  works on `chat` and recommends it for interactive speed; the copilot is a live
  cursor, so snappiness wins. (Unlike the old LM Studio Gemma where the flag was a
  no-op — different server, so the CLAUDE.md caveat doesn't apply here.)
- **Model `chat`, not the CPU lanes** → the spec deliberately exposes only `chat`
  (GPU) to agentic clients; the CPU models (~10–27 tok/s) blow the gateway's 200s
  timeout on prefill. `timeoutMs` stays 120000, safely under the 200s gateway cap.
- **Bundled the two unrelated tweaks** into this commit — both were already dirty,
  small, and complete; not worth a separate commit.

## Remaining Work

- **Deploy to the box:** create `~/_Dev/star/.env` with `COPILOT_API_KEY=sk-…` on
  the devserver, then `npm run deploy`. Until that file exists the container will
  refuse to start (the `:?` guard), by design.
- **End-to-end smoke test not yet run** locally — verify with `npm run dev` then
  `curl -s localhost:3000/api/copilot/config` → `{"enabled":true,"model":"chat"}`,
  and exercise the drawer (streaming + a tool call) against the live proxy.
- Possible TLS note: cert is org-trusted (curl needed no `-k`), so Node `fetch`
  should validate fine on LAN/VPN; if a box ever lacks the org CA, set
  `NODE_EXTRA_CA_CERTS`.

## Resumption Context

Key files to review when picking this up:
- `src/lib/copilot/config.ts` — env→file precedence (`COPILOT_*` > portfolio.json
  `copilot` > `lmstudio`); explains why the box needs compose env.
- `src/lib/copilot/llm.ts` — the streaming OpenAI-compatible client (unchanged).
- `config/portfolio.json` (copilot block) and `docker-compose.yml` (env block).
- `.env.local` — local key (gitignored).

Suggested opening prompt for next session:
> "Smoke-test the star copilot against wanda-gpu-2: run npm run dev, hit
> /api/copilot/config, open the drawer and confirm streaming + a tool call work.
> Then set COPILOT_API_KEY in ~/_Dev/star/.env on the devserver and npm run deploy."
