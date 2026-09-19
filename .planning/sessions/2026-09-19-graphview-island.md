# Session: GraphView island — the force-directed graph on /graph

**Date:** 2026-09-19
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`
**Runtime:** `opus/max (autopilot attempt 1)`

## Summary

Session 11 of the embeddings/graph/LoRA roadmap: the knowledge graph became something you can
look at. `src/components/graph/GraphView.tsx` is one client island — a d3-force simulation drawn
on a canvas, fed by the server-rendered slice `getGraphSlice` already returned in Session 10. It
lays out 300 ticks before the first paint (all of them under `prefers-reduced-motion`), draws
nodes coloured by `--kg-*` and sized by `log2(mentions)`, edges thick by weight and dashed when
structural, labels only for the busiest nodes or whatever you point at, and applies its
pan/zoom as one `ctx.setTransform` — never a CSS transform, so the tooltip beside it keeps its
stacking context. Hovering a node or an edge for 200 ms fetches its card from a server action
(`src/app/graph/actions.ts`) that returns **rendered JSX**, so node descriptions and mention
quotes are rendered by `MarkdownInline` on the server and cached client-side by id. Clicking
selects (non-neighbours dim, a side panel offers the node page and a re-centred view);
double-clicking centres on the node. The same island is an ego graph at `height=320` on
`/graph/<id>` and in the project page's "Graph neighbourhood" section, where the chips stay as
the no-JS fallback. `docs/lab/06-knowledge-graphs.md` gained its "Reading the graph" parts
(What & why, Predict, Try, Quiz, Read), and the lab glossary gained four terms.

The gate passed in full: `npm run build`, `npx tsc --noEmit` and `npm run lint` clean; the Docker
image builds (`d3-force` in `dependencies`, lockfile regenerated in `node:22-slim` first); every
graph page renders with no console errors; `.tip` tooltips elsewhere are untouched (164 of them
on a project page, none carrying a transform); and the deployed container serves the pages and
their hover cards through the gateway. That last line needed an unplanned `npm run push:db`:
Sessions 7–10 built the `kg_*` tables but never shipped them (each correctly noted "no UI, no
deploy"), so the box's `star.db` still predated the graph — `/graph` served an empty page and
`/graph/<id>` 404'd until the DB went across.

## Changes

- `src/components/graph/GraphView.tsx` — **new.** The island: d3-force simulation (link distance
  `40 + 20/log2(2+weight)`, charge `−40·(1+log2(1+degree))` on *in-view* degree, collide `r+2`,
  centre, weak x/y), 300 synchronous pre-ticks, canvas at DPR, `{k, tx, ty}` view applied with
  `ctx.setTransform`, wheel zoom about the cursor (0.2–6, non-passive listener), background pan,
  node drag with `fx/fy` + `alphaTarget(0.3)`, `simulation.find` node hit-test then a
  point–segment edge hit-test, LOD labels with greedy overlap avoidance, hover card, selection
  panel, keyboard pan/zoom/reset/Escape, and a no-JS/pre-hydration text fallback.
- `src/app/graph/actions.ts` — **new.** `"use server"` `nodeCard(id)` / `edgeCard(id)`, returning
  `createElement(NodeCard | EdgeCard, …)` — the `latest-actions.ts` pattern.
- `src/components/graph/cards.tsx` — **new.** The two card bodies as server components (badge,
  description, counts, top 3 neighbours; endpoints, evidence count, up to 3 dated session links
  with their quotes).
- `src/components/graph/tokens.ts` — **new.** `NODE_TYPE_TOKEN` / `NODE_TYPE_LABEL` /
  `nodeTypeColor`, split out of `NodeBadge` so the island can read the `--kg-*` token names
  without pulling heroicons into the client bundle. `NodeBadge` re-exports all three.
- `src/lib/kg/queries.ts` — added `getEdge(id)` (an edge with both endpoints, for `edgeCard`), an
  `edgeById` map in the cache, and `maxNodes`/`maxEdges` on `GraphSliceOpts` so an ego graph can
  cap below the page-level 400/1,200.
- `src/app/graph/page.tsx` — `<GraphView height={640} labelMin={8}>` above the table; a
  `projectNames` map (forks included) so a hover names the home project before the card lands;
  `types` now also accepts a comma-joined value, so hand-written URLs (the lab note's exercises)
  work as well as the form's repeated params; fixed a missing space in the empty-state copy.
- `src/app/graph/[id]/page.tsx` — the Session 11 slot became a "Neighbourhood" section:
  `getGraphSlice({focus, depth: 1, maxNodes: 60})` → `<GraphView height={320} labelMin={1}>`, with
  a "Two hops out →" link. Also deduped `otherAliases` by surface — `docker-compose` is stored
  twice for Docker (a `Technology:` seed and an `ExternalSystem:` retype), which was printing the
  name twice and throwing a duplicate-key console error (48 nodes have such a pair).
- `src/app/projects/[slug]/page.tsx` — the same ego graph above the existing neighbourhood chips
  (`min: 2`, matching the chips), chips kept for no-JS.
- `docs/lab/06-knowledge-graphs.md` — "Reading the graph" in What & why (force layouts vs the
  atlas's projection, a table of what every mark encodes, why the layout is computed once, LOD,
  why d3-force rather than a wrapper, why the cards are server-rendered JSX, the transform rule),
  Predict 7–9 with measured answers, Try 8–10, Quiz 11–12, three Read entries, and the
  walkthrough prompt extended.
- `docs/lab/README.md` — note 06 marked ✓ and its techniques line extended; glossary gained
  *force-directed layout*, *alpha (cooling)*, *ego graph*, *level of detail*.
- `help_content/the-graph.md` — a "The map" section for the copilot's help corpus.
- `src/app/globals.css` — the `--kg-*` comment now points at `tokens.ts`.
- `package.json` / `package-lock.json` — `d3-force` (dependency) + `@types/d3-force` (dev);
  lockfile regenerated inside `node:22-slim` and validated with `npm ci --dry-run` there.
- `.planning/embeddings-graph-lora/TRACKER.md` — row 11 ✅ + session-log entry; the `d3-force`
  lockfile open item and the `--kg-*`-on-a-force-graph open item both ticked.
- `.planning/embeddings-graph-lora/PLAN.md` — an "As built in Session 11" block in §2.

## Decisions & Rationale

- **Layout in its own coordinate space, fitted into the canvas** (rather than `forceCenter(w/2,
  h/2)` in pixel space) → resizing the box then only changes the view transform, so the graph
  never re-lays-out when the window moves. It is the same `fit()` model `AtlasMap` uses, which
  keeps the two canvases readable as one codebase.
- **Sizes stop growing past 2× zoom** (`grow = min(k, 2)/k`) → radii and stroke widths are in
  simulation units, the units `forceCollide` spaces nodes in, so at k = 1 you see exactly what the
  layout arranged. Left unclamped, zooming to k = 6 turned a hub into a disc filling the box and
  its edges into bands. Positions still scale: zooming separates the crowd instead of inflating it.
- **`labelMin` per call site** (8 on `/graph`, 1 on the ego graphs) rather than one constant →
  the overlap-avoidance pass is what actually limits labels; `labelMin` only decides how many are
  *offered*. An ego graph of 60 nodes can offer them all and still look calm; the 197-node
  overview cannot.
- **The card cache is state, not a ref** → the repo's `react-hooks/refs` rule forbids reading a
  ref during render, and a fetched card has to reach the next render. `inflight` stays a ref
  because it is only touched in callbacks.
- **Hydration gate via `useSyncExternalStore`**, not `useEffect(() => setReady(true))` → the
  `react-hooks/set-state-in-effect` rule rejects the latter. Server snapshot `false`, client
  snapshot `true`, and the pre-hydration render is the no-JS fallback line.
- **A press that never moves is a click, whatever it landed on.** The first cut started a node
  drag on `pointerdown`, so a node could never be *selected* — found by driving the page with
  Playwright, not by reading the code.
- **`types=Problem,Decision` now parses.** The form sends repeated params; a hand-written URL
  comma-joins them and previously matched nothing. One `flatMap(t => t.split(","))`.

## Remaining Work

- Session 12 (next): graph tools for the copilot (`graph_neighbours`, `graph_path`,
  `entity_timeline`), `src/lib/kg/graphrag.ts`, a `hybrid+graph` eval system, the graph step in
  `scripts/sync-data.sh`, `docs/lab/08-graphrag.md`, and the CLAUDE.md/README updates. Note
  `describePage` in `src/components/copilot/context.ts` still says "there is no graph tool yet" —
  Session 12 owns that line.
- The `--kg-*` hue set still fails the dataviz validator's all-pairs CVD gate at 8 hues (the open
  item from Session 6). On the canvas the secondary encoding is *size, position and the card*
  rather than an icon: every node is one hover from a card that names its type in words, and the
  legend below the map is unchanged. Worth a look if the palette is ever revisited.
- `/graph?project=star` is legitimately empty — Star doesn't index itself (`skipEntries`). The
  gate's `project=star` line was checked as `project=nexusos` instead.
- The box now has the graph tables, but only because this session ran `push:db` by hand. Session 12
  puts the graph into `scripts/sync-data.sh`, after which it ships with every `npm run sync`.

## Resumption Context

Key files to review when picking this up:
- `src/components/graph/GraphView.tsx` — the island, and the three rules in its header comment
- `src/app/graph/actions.ts` + `src/components/graph/cards.tsx` — the JSX-returning server actions
- `src/lib/kg/queries.ts` — `getGraphSlice`, `getEdge`, the caps
- `docs/lab/06-knowledge-graphs.md` — "Reading the graph"
- `.planning/embeddings-graph-lora/prompts/session-12.md` — the next session

Suggested opening prompt for next session:
> "Run the next session of the embeddings/graph/LoRA roadmap (`/session`). Session 11 shipped the
> GraphView island; Session 12 adds the copilot's graph tools, GraphRAG context, the
> `hybrid+graph` eval arm and the graph step in `npm run sync`. Set `/model sonnet` and
> `/effort high` first."
