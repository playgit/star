---
model: opus
effort: max
rationale: "k-means/UMAP seeding plus a canvas island with interaction; visual, manual gate"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort max` (autopilot applies it automatically).

---

# Session 6 of 15 — Atlas

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 6"; `TRACKER.md` — confirm Session 5 is ✅, mark row 6 🟡.
2. `CLAUDE.md` (island rules, `.tip` no-transform, tokens); `src/lib/db.ts`, `src/lib/llm/{embed,config,client}.ts`, `src/lib/search.ts` (`search` for highlights), `src/components/ContributionGraph.tsx` (how tokens are read), `src/app/globals.css`, `src/app/layout.tsx` (NAV), `scripts/sync-data.sh` (the `EMBED_RAN` branch).
3. Load the **`dataviz`** skill before choosing the categorical palette.

## Objective

A 2D map of the whole portfolio — sessions, projects and knowledge docs placed by meaning, clustered and labelled — as a dependency-free canvas island, with search hits highlightable on it.

## Do

1. **Server-side maths.** `npm i -D umap-js` (script-side only). `src/lib/atlas/kmeans.ts` (k-means++ init, Lloyd iterations, `n` restarts, returns assignments + centroids + inertia; ~80 lines). `src/lib/atlas/queries.ts` (`getAtlasPoints()` joined to titles/slugs/category/date/cluster, `getAtlasClusters()`, `getAtlasMeta()`). `src/lib/atlas/palette.ts` (the series token names shared by canvas + legend).
2. **`scripts/atlas.ts`** (`npm run atlas [-- --level card|chunks] [--clusters N] [--cluster-space 2d|hd] [--labels wanda|lmstudio|none] [--seed 42]`): `loadLocalEnv()`; load card vectors (`chunks.is_card=1` JOIN `vec_chunks`; ≈ 1,245 points; `--level chunks` = all); `umap-js` `UMAP({nComponents: 2, nNeighbors: 15, minDist: 0.1, random: mulberry32(seed)})` with `fitAsync` progress (unit vectors → euclidean order ≡ cosine order); normalise to [0,1] with 2 % padding; k-means++ on the 2D coords, `k = clamp(round(sqrt(n/2)/2), 8, 16)`, 10 restarts, best inertia (`--cluster-space hd` clusters the 2560-d vectors instead — an experiment); per cluster the 12 points nearest the centroid → `- {kind}: {title} — {headline|tagline}` → `chatOnce(getChatEndpoint(), LABEL_SYSTEM, user, 400)` → `parseJsonReply<{label, description}>` (`label` ≤ 4 words, `description` ≤ 20 words; `--labels none` keeps existing labels); write `atlas_points(chunk_id PK, kind, ref_id, project_id, x, y, cluster_id)` + `atlas_clusters(id, label, description, cx, cy, size, model, generated_at)` (add the DDL to `db.ts`) in one delete-all transaction; `meta.atlas_level/atlas_generated_at/atlas_model`. Hook into `scripts/sync-data.sh` inside the `EMBED_RAN=1` branch (`npm run --silent atlas`); `package.json` script.
3. **`/atlas` page** (server, `force-dynamic`): GET form `q`, `color` (`cluster|category|month|project`), `project` (same select as `/search`); `highlight = q ? Set(search(q,"hybrid",{limit:60}).hits.map(h => `${h.kind}:${h.id}`)) : null`; renders `<AtlasMap points clusters colorBy highlightIds focusProject />` + a server-rendered legend (`--series-N` chips, text in ink tokens) + the cluster list with labels/descriptions linking to `?color=cluster`.
4. **`src/components/atlas/AtlasMap.tsx`** ("use client", **no dependencies**): `<canvas>` sized by `ResizeObserver` × `devicePixelRatio`; view `{k, tx, ty}` applied with `ctx.setTransform` (never a CSS transform near the tooltip); wheel zoom about the cursor (clamp 0.5–12), pointer-drag pan, double-click reset; hover = brute-force nearest point within 6 px; tooltip = absolutely positioned `<div>` sibling inside a `position: relative` wrapper (title, kind, project, date, cluster label); click → `router.push('/sessions/'+id | '/projects/'+slug)` (knowledge points → their project page, or nothing for themes/FAQ); cluster labels drawn **last** at centroids in screen-space font (`--ink-2` with a `--page` halo), toggle checkbox; colour modes read tokens once at mount via `getComputedStyle(document.documentElement).getPropertyValue(...)`: `cluster`/`category` → `--series-N` (+ `--ink-3` overflow), `month` → interpolate `--cell-1 → --cell-4` by month index, `project` → focus in `--accent`, rest `--cell-0`; highlight mode → non-hits at 25 % alpha, hits full + 2 px ring in `--accent`.
5. **Tokens + chrome**: `--series-1..10` in `globals.css` chosen with the `dataviz` skill against `#0d0d0d` (mirror as `--color-series-N`); NAV entry `/atlas` (`MapIcon`); `help_content/atlas.md`; `describePage` branch for `/atlas`; `docs/lab/03-atlas.md` (what UMAP does and doesn't preserve, why seeded, k-means++ vs HDBSCAN, 2D vs high-d clustering, how labels are made, what the map shows about the portfolio — include 2–3 observations).

## Boundaries

No graph tables. No new npm **runtime** dependencies (umap-js is dev/script-side). Don't change search semantics.

## Learning note (part of the gate)

`docs/lab/03-atlas.md` in the `PLAN.md` §4 template: **What & why** (what UMAP preserves and what it doesn't, why seeded, k-means++ vs density clustering, clustering in 2D vs 2560-d, how labels are made, 2–3 observations about the portfolio the map makes visible) · **Predict** ("will the two matomo forks land next to each other?", "which projects will straddle two clusters?") · **Try** (`npm run atlas -- --cluster-space hd` and compare label coherence; `--clusters 8` vs `16`; `/atlas?q=…` for a query whose hits are scattered) · **Quiz** · **Read** (McInnes et al., UMAP; "How to Use t-SNE Effectively" (Distill) for the pitfalls that apply to UMAP too) · **Walk me through it** (`scripts/atlas.ts`, `src/lib/atlas/kmeans.ts`, `src/components/atlas/AtlasMap.tsx`). Glossary: *UMAP, k-means++, centroid, inertia, dimensionality reduction*.

## Verification gate

- `docs/lab/03-*.md` has all six template sections; glossary updated.
- `npm run atlas` < 2 min; prints n, k, labels; `SELECT COUNT(*) FROM atlas_points` = card-chunk count; a second run gives the same layout (seeded).
- `/atlas`: hover tooltip, click navigation, wheel zoom, drag pan work; `/atlas?q=diarization` rings ≥ 1 point; `/atlas?color=month` shows the gradient; `/atlas?color=cluster` shows labels; no console errors; the page renders (legend + cluster list) with JS disabled.
- `npm run push:db` → `/atlas` works on the devserver (no code deploy needed beyond the page: run `npm run deploy` too).
- `npx tsc --noEmit && npm run lint` clean; note written.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 6 → ✅ + log entry; one commit.
3. Output `prompts/session-7.md` (without frontmatter; mention `/model opus` `/effort high`).
