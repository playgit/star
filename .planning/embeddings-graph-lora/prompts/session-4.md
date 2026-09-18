---
model: opus
effort: high
rationale: "wiring is specified down to the tool-result keys; the judgement is keeping the SSE route's async/try-catch semantics intact"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort high` (autopilot applies it automatically).

---

# Session 4 of 15 — Similar items + copilot retrieval

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 4"; `TRACKER.md` — confirm Session 3 is ✅, mark row 4 🟡.
2. `CLAUDE.md`; `src/lib/search.ts`; `src/lib/copilot/tools.ts` (impls, `TOOL_SCHEMAS`, `runTool`, `serializeResult`, `summarizeResult`), `src/lib/copilot/prompt.ts`, `src/lib/copilot/shared.ts` (caps), `src/app/api/copilot/chat/route.ts` (`TOOL_LABELS`, the tool loop), `src/app/sessions/[id]/page.tsx`, `src/app/projects/[slug]/page.tsx`, `help_content/sessions-and-search.md`.

## Objective

Put the vectors in front of the user on every detail page and behind the copilot's search tools — with no change to existing tool schemas — then deploy.

## Do

1. **`src/components/Similar.tsx`** — `SimilarBlock({kind: "session"|"project", id, limit=6})` server component using `similarItems`; renders nothing when `!vecAvailable() || !hasVecIndex()`; each row links to the item and shows `round((1 - distance) * 100)%` with a `.tip` explaining cosine similarity. Mount on `/sessions/[id]` ("Similar sessions") and `/projects/[slug]` ("Similar projects").
2. **Copilot tools** (`src/lib/copilot/tools.ts`):
   - `runTool(name, args): Promise<ToolResult>` — `impls` may return promises; `await impl(args)` **inside** the existing try/catch so errors still become `{error}`. In `route.ts`: `const result = await runTool(name, args)`.
   - `search_sessions` → `search(q, "hybrid", {kinds: ["session"], project, limit: 20})`; result `{count, mode: effectiveMode, sessions: [{id, title, date, project, headline, section, snippet}]}` where `snippet` = matched chunk body ≤ 500 chars; keys stay a superset of today's so `summarizeResult` ("sessions" countable) is untouched.
   - `search_knowledge` → `search(q, "hybrid", {kinds: ["knowledge"], limit: 5})`; result `{results: [{slug, kind, title, project, section, content}]}` with `content` = the matched **section** ≤ 1500 chars (five sections ≈ 7.5 KB < `RESULT_CAP` 8000; each fits `EVIDENCE_ITEM_CAP` 2000).
   - New `find_similar` (schema `{kind: "session"|"project", id?: integer, slug?: string, limit?: integer}`) → `similarItems`; result `{kind, source: {id, title}, similar: [{id|slug, title, date, project, similarity}]}`; `TOOL_LABELS.find_similar = "Finding similar work"` (and `labelFor` handles it); `prompt.ts`: one routing line ("for 'what else is like this' / 'related sessions' use `find_similar` with the page's entity") and a note that search is semantic + keyword.
3. Rewrite the "How search works under the hood" section of `help_content/sessions-and-search.md` (it says search is not semantic — the copilot cites it): keyword + vector + RRF, the three modes, provenance badges, similar items.
4. `npm run deploy` (code). The DB already carries vectors from Session 2.

## Boundaries

No new tool schemas beyond `find_similar`; do not change existing tool parameter schemas, SSE events or the caps in `shared.ts`. No atlas, no eval, no graph.

## Learning note (part of the gate)

No new note; extend `docs/lab/02-hybrid-search-and-rrf.md`: add to **Try** ("open a session page, note its top similar session, then ask the copilot 'what is similar to this session?' — do they agree? why might they differ (card vs centroid)?"), add 2 **Quiz** questions on why `search_knowledge` now returns sections and what `EVIDENCE_ITEM_CAP` would do to whole docs, and extend the walkthrough prompt with `src/components/Similar.tsx` and `src/lib/copilot/tools.ts`.

## Verification gate

- `docs/lab/02-*.md` extended as above.
- `/sessions/<id>` shows 6 similar sessions (none is itself); `/projects/nexusos` shows similar projects; a DB without vectors renders the pages without the block.
- Copilot (dev): "what work touched diarization?" → activity row `search_sessions: N sessions`, answer links `/sessions/id`; on a session page, "what is similar to this session?" → `find_similar` fires; "what does the knowledge base say about transmeet?" → `search_knowledge` returns sections, not whole docs.
- After `npm run deploy`: `curl -sk 'https://kampoc.gsq.internal:3050/search?q=diarization&mode=semantic' | grep -c 'VEC #'` > 0; the copilot works on the box.
- `npx tsc --noEmit && npm run lint` clean.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 4 → ✅ + log entry; one commit.
3. Output `prompts/session-5.md` (without frontmatter; mention `/model opus` `/effort max`).
