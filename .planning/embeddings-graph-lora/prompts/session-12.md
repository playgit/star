---
model: sonnet
effort: high
rationale: "tools mirror existing ones and the bash gate mirrors the embed gate; the copilot checks are manual"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model sonnet` and `/effort high` (autopilot applies it automatically).

---

# Session 12 of 15 — Graph copilot + GraphRAG + pipeline + docs

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 12"; `TRACKER.md` — confirm Session 11 is ✅, mark row 12 🟡.
2. `CLAUDE.md`; `src/lib/kg/queries.ts`, `src/lib/copilot/{tools,prompt,shared}.ts`, `src/app/api/copilot/chat/route.ts` (`TOOL_LABELS`, `labelFor`, round 0 handling), `src/lib/search.ts`, `scripts/eval-retrieval.ts`, `scripts/sync-data.sh` (the embed gate from Session 2 is the template), `scripts/{extract-graph,build-graph}.ts`, `README.md`.

## Objective

Let the copilot walk the graph, measure whether graph context helps retrieval, and make the graph a normal, gated part of `npm run sync`.

## Do

1. **Tools** (`src/lib/copilot/tools.ts` impls + `TOOL_SCHEMAS`): `graph_neighbours {name_or_id, depth?: 1|2, types?: string[]}` ("how is X connected: technologies, components, decisions, problems, systems around an entity"), `graph_path {a, b}` ("shortest chain ≤ 4 hops linking two entities/projects, with the sessions evidencing each hop"), `entity_timeline {name, limit?}` ("when an entity first/last appeared and every session mentioning it"). Results are compact by construction (≤ 25 rows × ~80 chars; path ≤ 500 chars; timeline ≤ 2.5 KB) so they sit inside `RESULT_CAP` and survive `EVIDENCE_ITEM_CAP`; every node carries `url: "/graph/<id>"`; an ambiguous name returns `candidates` for the model to pick. `route.ts`: `TOOL_LABELS` "Exploring graph" / "Finding a connection" / "Tracing timeline", `labelFor` picks `args.name_or_id ?? args.name ?? args.a`. `prompt.ts`: a fourth **GRAPH** tier ("use for 'how is X related to Y', 'what depends on / uses X', 'which decisions or problems touched X', 'when did X first appear'; link entities as `[Name](/graph/id)`") and a rule "graph edges are evidence-backed — cite the evidencing session date".
2. **GraphRAG-lite** — `src/lib/kg/graphrag.ts`: `buildGraphContext(sessionIds, {maxEntities: 8, maxChars: 1200})` → top entities from `getEntitiesForSessions`, 1-hop expand each (top 3 edges by weight, no doc nodes), lines like `Star (Project) —USES→ SQLite (Technology) [7 sessions]`, deduped and capped. Hook 1: the `search_sessions` result gains a `graph_context` field (no extra LLM cost). Hook 2 (opt-in `COPILOT_GRAPHRAG=1`): on round 0 run `search(userMessage, "hybrid", {limit: 6})` and append "Entities possibly relevant to this question (from the knowledge graph):" + the context (≤ 800 chars) to the single system string. Off by default.
3. **Eval** — `scripts/eval-retrieval.ts` gains system `hybrid+graph` (hybrid hits → entities → 1-hop neighbours' sessions appended as a third list into the RRF, or re-ranked — document which); run `npm run eval --label graph`, record the delta vs `hybrid` in `docs/lab/08-graphrag.md` (what GraphRAG is, the lite version here, when graph context helps or hurts, the numbers).
4. **Pipeline** — `scripts/sync-data.sh`: a graph step after knowledge:sync (before push): pending = sessions without a `kg_raw` row for the current `PROMPT_VERSION` (via the `node -e` idiom); if pending > 0 and `curl -sf -H "Authorization: Bearer $KEY" "$KG_URL/models"` answers → `npm run --silent graph:extract`, else `WARN Wanda unreachable - graph extraction skipped (N sessions pending)` and continue; then `npm run --silent graph:build` when `meta.kg_built_at` < `meta.last_ingest`, or knowledge changed, or extraction ran (`--no-embed-merge` when the embedding endpoint is down, with a warning). Renumber the step labels; keep the LM Studio teardown untouched; Bash 3.2 rules.
5. **Docs** — `CLAUDE.md` (graph tables in `star.db`; Wanda-first extraction; `PROMPT_VERSION` bump semantics; node vectors laptop-only; the graph gate; `COPILOT_GRAPHRAG`), `README.md` (page map: `/atlas`, `/graph`, `/graph/[id]`; commands; the lab). `npm run deploy` and `npm run push:db`.

## Boundaries

No new UI. Don't change existing tool schemas. Don't touch `lab/`. Don't change extraction prompts or resolution thresholds.

## Learning note (part of the gate)

`docs/lab/08-graphrag.md` in the `PLAN.md` §4 template: **What & why** (what GraphRAG is, the lite version here — entity expansion from hybrid hits, when graph context helps and when it adds noise, the `hybrid+graph` eval numbers and how to read them, why hook 2 is off by default) · **Predict** ("will graph expansion raise recall@10 or just widen the candidate set?", "which question types benefit?") · **Try** (`npm run eval -- --systems hybrid,hybrid+graph`; `COPILOT_GRAPHRAG=1 npm run dev` and ask a 'how is X related to Y' question with and without it; `graph_path` on two unrelated projects) · **Quiz** · **Read** (Edge et al. 2024 "From Local to Global: A Graph RAG Approach"; a LightRAG overview) · **Walk me through it** (`src/lib/kg/graphrag.ts`, `src/lib/copilot/tools.ts` graph tools, `scripts/sync-data.sh` graph step). Glossary: *GraphRAG, 1-hop expansion, evidence-backed edge*.

## Verification gate

- `docs/lab/08-*.md` has all six template sections; glossary updated.
- Copilot (dev, then on the box): "How is Star connected to LM Studio?", "What depends on FTS5?", "History of the copilot drawer", "Path between transmeet and wanda-gpu-2", "Which decisions touched SQLite?" — each answers using graph tools with `/graph/id` links and cites dates; a nonsense entity returns candidates/none without a crash.
- `npm run eval` prints `hybrid+graph` next to `hybrid`; the note records the delta either way.
- `npm run sync` with 0 pending skips extraction and builds only when stale; after `push:db`, `ssh devserver 'docker compose -f ~/_Dev/star/docker-compose.yml exec web node -e "…SELECT COUNT(*) FROM kg_nodes…"'` (or a page check on `/graph`) shows the graph on the box.
- `npx tsc --noEmit && npm run lint` clean.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 12 → ✅ + log entry; one commit.
3. Output `prompts/session-13.md` (without frontmatter; mention `/model opus` `/effort max`).
