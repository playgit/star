---
model: sonnet
effort: high
rationale: "mirrors existing server pages and query patterns; the renders-without-JS gate is manual"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model sonnet` and `/effort high` (autopilot applies it automatically).

---

# Session 10 of 15 — Graph read API + node pages

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 10"; `TRACKER.md` — confirm Session 9 is ✅, mark row 10 🟡.
2. `CLAUDE.md` (server components, `force-dynamic`, markdown rendering, tokens); `src/lib/kg/{schema,types}.ts`, `src/lib/copilot/catalog.ts` (the DB-mtime cache pattern), `src/lib/queries.ts` (`ftsQuery`), `src/app/projects/[slug]/page.tsx`, `src/app/sessions/[id]/page.tsx`, `src/components/cards.tsx`, `src/components/copilot/{RegisterEntity,AskButton,context}.tsx/ts`, `src/app/layout.tsx` (NAV), `src/app/globals.css`, `help_content/*.md` (frontmatter conventions).
3. Load the **`dataviz`** skill before finalising the `--kg-*` hues.

## Objective

Make the graph explorable without any client JS — node pages, a project neighbourhood, a filterable `/graph` list — and land the query layer the island (Session 11) and the copilot (Session 12) will share.

## Do

1. **`src/lib/kg/queries.ts`**: an in-process adjacency cache (nodes + edges loaded once, keyed by `fs.statSync(DB_PATH).mtimeMs` like `catalog.ts`); `resolveNode(nameOrId, type?) → {node?, candidates[]}` (numeric → id; else `kg_aliases` by `canonicalKey` for the given/each type; else `kg_nodes_fts` MATCH via `ftsQuery` top-5); `getNode(id)` (+ aliases with `how`); `getGraphSlice({types?, project?, focus?, depth=2, min=1, docs=false}) → GraphSlice` (BFS on the cache, induced subgraph, cap **400 nodes / 1,200 edges** by dropping lowest-weight edges then orphans, `truncated` flag; default overview = types `Project,Technology,ExternalSystem`, `min 2`); `getNeighbours(id, depth=1, {types?, minWeight?, limit=25, includeDocs=false})`; `findPath(a, b, maxHops=4, {viaDocs=false})` → `[{node}, {rel, evidence_count, sample_session}, {node}, …] | null`; `getEntityTimeline(id, limit=30)` (sessions from `kg_mentions`, dated, one quote each); `getEntitiesForSessions(sessionIds)`; `getEdgeEvidence(edgeId, limit=3)`.
2. **`/graph/[id]/page.tsx`** (server, `force-dynamic`): type badge (`NodeBadge`), name, description via `<MarkdownInline>`, home project link, first/last seen, mention/session counts, "also seen as" aliases with `how`; `<AskButton prompt="What do we know about <name>?" />`; `<RegisterEntity kind="node" … />` (`PageEntity.kind` gains `'node'` in `src/components/copilot/types.ts`; `describePage` in `context.ts` gets `/graph` and `/graph/<id>` branches); outgoing and incoming edges grouped by `rel` (target links, evidence counts, weights); "Evidence" list of sessions (date desc) with quotes via `<MarkdownInline>`, reusing `SessionItem` where it fits; leave a clearly marked slot for the ego graph (Session 11).
3. **Project page section** "Graph neighbourhood" on `/projects/[slug]`: `getNeighbours(projectNodeId, 1, {minWeight 2, limit 12})` → chip row (badge-coloured, linking to `/graph/[id]`) + "Explore in graph →" to `/graph?project=slug`; render only if ≥ 3 neighbours.
4. **Minimal `/graph/page.tsx`**: plain GET form (`types` checkboxes, `project` select, `focus`, `depth` 1–3, `min`, `docs`, `q` → `resolveNode` → `focus`), a stats line (`n nodes · m edges · truncated?`), a server-rendered `GraphLegend`, and a "Top nodes in view" table (name → `/graph/[id]`, badge, degree, mentions). The island slots in above the table in Session 11.
5. **Chrome + tokens**: NAV entry `/graph` (`ShareIcon`); `help_content/the-graph.md` (what nodes/edges/weights mean, filters, that quotes are verbatim); `--kg-project #3987e5, --kg-technology #199e70, --kg-component #9085e9, --kg-concept #21a1c4, --kg-decision #c98500, --kg-problem #e66767, --kg-external #db6390, --kg-doc #898781` in `globals.css` mirrored as `--color-kg-*` (validate/adjust with `dataviz`; text stays on ink tokens); `src/components/graph/{NodeBadge,GraphLegend}.tsx` (server components).

## Boundaries

No canvas/d3 (Session 11). No copilot tools (Session 12). No pipeline changes. No new dependencies.

## Learning note (part of the gate)

No new note; extend `docs/lab/06-knowledge-graphs.md`: **Try** ("open `/graph/<id>` for SQLite — which project has the most evidenced edges to it? follow one quote back to its session"), 2 **Quiz** questions on BFS depth vs slice caps and why doc nodes are hidden by default, and extend the walkthrough prompt with `src/lib/kg/queries.ts` and `src/app/graph/[id]/page.tsx`.

## Verification gate

- `docs/lab/06-*.md` extended as above.
- With JavaScript disabled: `/graph`, `/graph?project=star&depth=2`, `/graph?q=sqlite`, `/graph/<id>` render the form, table, legend, node details, edges and evidence with working links; `/projects/star` shows the neighbourhood chips.
- `getGraphSlice` respects the caps and sets `truncated` on the full overview; `findPath` between two known entities (e.g. the `star` Project node and `wanda-gpu-2`) returns a path with per-hop evidence; `resolveNode("nextjs")` resolves to the Next.js node via aliases.
- `npx tsc --noEmit && npm run lint` clean.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 10 → ✅ + log entry; one commit.
3. Output `prompts/session-11.md` (without frontmatter; mention `/model opus` `/effort max`).
