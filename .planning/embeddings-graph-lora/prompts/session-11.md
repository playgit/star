---
model: opus
effort: max
rationale: "d3-force canvas plus JSX-returning server actions plus stacking-context gotchas; manual gate"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort max` (autopilot applies it automatically).

---

# Session 11 of 15 — GraphView island + `/graph`

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4 (§3 "Graph rendering"), then §5 "Session 11"; `TRACKER.md` — confirm Session 10 is ✅, mark row 11 🟡.
2. `CLAUDE.md` — especially the island rule (server actions returning **rendered JSX**, see `src/app/latest-actions.ts` + `InfiniteSessions`), the `.tip`/transform stacking-context note, `allowedOrigins` for Server Actions; `src/lib/kg/queries.ts`, `src/app/graph/page.tsx`, `src/app/graph/[id]/page.tsx`, `src/components/atlas/AtlasMap.tsx` (canvas/tooltip patterns from Session 6), `src/components/markdown.tsx`.

## Objective

The interactive force-directed graph — themed to the tokens, evidence on hover, exploration by click — as one client island fed by server-rendered props and server actions.

## Do

1. `npm i d3-force` and `npm i -D @types/d3-force` (runtime dependency — the mac-lockfile preflight in `deploy.sh` must pass; `d3-force` brings `d3-quadtree`).
2. **`src/components/graph/GraphView.tsx`** ("use client"; props `{nodes, edges, focusId?, height, labelMin?}` in the `GraphSlice` shape): `forceSimulation` with `forceLink` (distance `40 + 20/log2(2+weight)`), `forceManyBody` (strength `−40·(1+log2(1+degree))`), `forceCollide` (r+2), `forceCenter`, weak `forceX/forceY`; ~300 pre-ticks before first paint (all ticks under `prefers-reduced-motion`); `<canvas>` at DPR; node radius `4 + 2·log2(1+mention_count)` (Project +2); colours read once at mount from `--kg-*` tokens; edge stroke `--hairline` (structural `SIBLING_OF`/`FORK_OF` dashed), width `0.6 + 1.2·log2(1+weight)`, hovered/selected edges `--ink-3`; labels (`--ink-2`, 11px) only when `degree ≥ labelMin` or zoom `k ≥ 1.6` or hovered/selected; pan/zoom via a `{x, y, k}` transform in a ref (`ctx.setTransform`; wheel zooms about the cursor, clamp 0.2–6; drag on empty pans); node drag sets `fx/fy` + `alphaTarget(0.3)` and releases on pointer-up; hit-test `simulation.find(mx, my, 12/k)`, edge hit-test (point–segment distance ≤ 4/k) only when no node is hit; **hover card** = absolutely positioned `<div>` sibling of the canvas inside a `position: relative` wrapper with **no transform** anywhere on it (`pointer-events: none`, `--surface-3`/`--hairline`); immediate content = name/type/project/mentions, and after a 200 ms hover the card fills from a server action (below), cached in a `Map` ref; click → select (dim non-neighbours, side panel with badge, "Open node page" → `/graph/[id]`, "Centre here" → `/graph?focus=id&depth=2`); double-click → navigate to the centred view.
3. **`src/app/graph/actions.ts`** — `"use server"` actions returning **rendered JSX**: `nodeCard(id)` (badge, description via `<MarkdownInline>`, counts, top 3 neighbours) and `edgeCard(id)` ("evidenced by N sessions" + up to 3 `[date · title](/sessions/id)` rows with the quote via `<MarkdownInline>`). They read through `src/lib/kg/queries.ts` only.
4. **`/graph` completed**: `<GraphView nodes edges focusId height={640} />` above the existing legend/table; `truncated` notice; the same GET filters. Ego graphs: `<GraphView height={320} />` on `/graph/[id]` (depth 1, ≤ 60 nodes) and in the project page section (fallback chips stay for no-JS).
5. Learning note — see below.

## Learning note (part of the gate)

Extend `docs/lab/06-knowledge-graphs.md` with a "Reading the graph" part: **What & why** (force layouts, what distance/size/thickness encode, why the overview hides doc nodes, why d3-force over a wrapper library, why hover cards are server-rendered JSX) · **Predict** ("which nodes will sit at the centre of the overview?") · **Try** (`/graph?types=Problem,Decision&min=1`; drag a hub and watch what follows; compare `depth=1` vs `3` on `?project=nexusos`) · **Quiz** (+2) · **Read** (the d3-force README; a note on force-directed layout pitfalls) · walkthrough prompt extended with `src/components/graph/GraphView.tsx`, `src/app/graph/actions.ts`. Glossary: *force-directed layout, ego graph, level of detail*.

## Boundaries

No copilot tools (Session 12). No pipeline changes. Don't add `react-force-graph`. Don't restyle unrelated pages.

## Verification gate

- `docs/lab/06-*.md` extended as above.
- `/graph`, `/graph?project=star&depth=2`, `/graph/<id>`: canvas renders, hover cards load with evidence, drag/zoom/click/double-click work, no console errors; the no-JS fallback (legend + table + chips) still renders.
- `.tip` tooltips elsewhere (contribution graph cells, provenance badges) are unaffected.
- `npm run build` clean; the Docker build passes (`d3-force` in `dependencies`); `npm run deploy` → the pages and hover cards work on the box (server actions through the gateway — no "Invalid Server Actions request").
- `npx tsc --noEmit && npm run lint` clean.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 11 → ✅ + log entry (tick the `d3-force` open item); one commit.
3. Output `prompts/session-12.md` (without frontmatter; mention `/model sonnet` `/effort high`).
