# Session: Atlas: a UMAP + k-means++ map of the portfolio (roadmap S6)

**Date:** 2026-09-19
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`
**Runtime:** `opus/max (autopilot attempt 1)`

## Summary

This session put the whole portfolio on one map. `npm run atlas` (`scripts/atlas.ts`) places every
session, project and knowledge doc (1,275 card vectors) on a plane, groups the plane into 13 regions,
and has the copilot's chat model on Wanda name each one. It is seeded, so a re-run of the same DB is
byte-identical, and it takes about 4 s (12 s with labels).

**How it works.**
- Exact 15-nearest-neighbour graph by dot product → umap-js (`setPrecomputedKNN`, `mulberry32(42)`)
  → turned to its principal axis and scaled into [0, 1].
- k-means++ on the map (10 restarts, k = 13). A region keeps its name while its members stay ≥ 90%
  the same.
- The script prints how much the map kept: 46.8% of each point's 15 nearest neighbours (1.2% at
  random), and a 0.34 rank correlation for far distances.

**The page.** `/atlas` is a server page with a dependency-free canvas island
(`src/components/atlas/AtlasMap.tsx`):
- hover tooltips, click-through, wheel zoom about the cursor, drag pan, reset;
- colour by cluster, category, month or project, with search hits ringed and the rest dimmed;
- a cluster list and legend that work without JavaScript.

**Colour.** It follows the dataviz skill. The skill allows eight categorical hues (`--series-1..8`),
and only three stay apart on a scatter. So clusters get **map colouring**: regions that touch get hue
pairs that pass the validator's gates, and the labels carry identity. Category and project show one
focus at a time.

**Shipped.** The code was deployed and the DB pushed, and on the box `/atlas` works: hybrid highlight,
clean console, no sqlite-vec warning. `docs/lab/03-atlas.md` is the learning note, with measured
observations: the portfolio is project-first (67% of neighbours share a project), theme docs land in
their matching regions, and the matomo forks coincide.

## Changes

- `scripts/atlas.ts` — new: the atlas pipeline.
  - Steps: `exactNeighbours`, `umapGraph`, umap-js `fitAsync`, `orient`, `neighbourhoodKept`,
    `globalRankCorrelation`, then k-means++ and the LLM labels.
  - Labels: reuse by Jaccard, duplicate retries, fallback names.
  - Output: one delete-all transaction writing `atlas_points` / `atlas_clusters` / `meta.atlas_*`.
  - Flags: `--level`, `--clusters`, `--cluster-space`, `--labels`, `--relabel`, `--seed`.
- `src/lib/atlas/kmeans.ts` — new: `mulberry32`, k-means++ seeding, Lloyd iterations, restarts, sizes
  and inertia.
- `src/lib/atlas/queries.ts` — new: `getAtlasPoints`, `getAtlasClusters` and `getAtlasMeta` (all
  tolerate a DB without atlas tables), plus `getAtlas`, memoised per build with the cluster → hue
  slots.
- `src/lib/atlas/palette.ts` — new: `SERIES`, the `CLASH` / `FLOOR` pair tables from the dataviz
  validator, `clusterContacts` (pairs within 0.015), `assignClusterSlots` (backtracking, least-used
  hue first, tiers 2 → 1 → greedy), and the colour-mode constants (`BACKGROUND`, `FOCUS`, `RING`,
  `MONTH_RAMP`, `monthWindow`, `monthPosition`).
- `src/app/atlas/page.tsx` — new: the server page. Params: q / color / project / category / cluster.
  The server decides each point's swatch, dimming, ring and draw order. Also the legend per mode, the
  cluster list, the params footer and the empty state.
- `src/components/atlas/AtlasMap.tsx` — new: the canvas island (`setTransform` view, non-passive wheel
  zoom, pointer drag, hover pick, positioned sibling tooltip, `router.push` on click, haloed labels
  with collision skipping, labels toggle, keyboard controls).
- `src/lib/db.ts` — the `atlas_points` and `atlas_clusters` DDL in `initSchema`.
- `src/app/globals.css` — `--series-1..8` and the `--color-series-*` mirrors.
- `src/app/layout.tsx` — NAV "Atlas" (`MapIcon`).
- `src/components/copilot/context.ts` — the `describePage` branch for `/atlas`.
- `help_content/atlas.md` — new help doc (order 4). `technologies.md`, `the-copilot.md` and
  `glossary.md` were renumbered (5–7). `basics.md` gained an Atlas line.
- `scripts/sync-data.sh` — step "4b" runs `npm run atlas` when embed ran or there is no map yet; it
  warns on failure and pushes anyway.
- `package.json` / `package-lock.json` — the `atlas` script and `umap-js` ^1.4.0 (dev). The lockfile
  was regenerated in `node:22-slim`.
- `docs/lab/03-atlas.md` — new learning note (six sections).
- `docs/lab/README.md` — index row, commands, 7 glossary terms, and "centroid" extended.
- `CLAUDE.md`, `README.md` — commands, pipeline, architecture, gotchas (tsx is CommonJS, the atlas is
  rebuilt from scratch, the eight series tokens), conventions, the page map.
- `.gitignore` — ignores `.planning/*/autopilot/` (commit `5938db3`).
- `.planning/embeddings-graph-lora/prompts/session-9.md`, `PLAN.md` — Kam's session-9 profile (opus)
  committed and matched in the prompt body and PLAN §5 (commit `5938db3`). PLAN §1/§2/§3 gained
  Session 6's facts and decisions (this commit).
- `.planning/embeddings-graph-lora/TRACKER.md` — row 6 ✅, the session log, two open items.

## Decisions & Rationale

- **Eight `--series` tokens, not ten.** The dataviz skill caps categorical hues at eight and forbids
  generated ones; PLAN §1 is updated.
- **Map colouring for clusters.** On a scatter, only the first three hues validate all-pairs, and there
  are 13 clusters. Clustered on the map, each is a contiguous, labelled region, so only touching regions
  need a validated pair. The real map reaches tier 2 (every touching pair passes).
  - The contact measure is distance-based (0.015 map units). A 6-NN measure missed regions that sat a
    few pixels apart.
  - The least-used hue goes first, so all eight hues appear before any repeats.
- **One category or project at a time.** Eleven categories on a scatter fail the gates, and the skill's
  answer is to fold or facet. The legend links facet by category. The focused category wears its
  existing badge colour, so its identity matches the rest of the app.
- **Search hits ringed in `--ink`.** `--accent` is `--series-1`'s blue, and in the first screenshots
  hits in blue regions showed as blobs rather than rings.
- **Exact kNN fed to UMAP.** NN-descent would be approximate, while exact takes 1.3 s. It also gives the
  "neighbourhoods kept" metric its reference.
- **Cluster on the map by default.** Contiguity is 97.3%, against 80.8% for `--cluster-space hd`, which
  is what makes labels and colours work as regions. hd stays an experiment, and the note compares the
  two.
- **Keep labels when the members are ≥ 90% unchanged.** Re-runs make no LLM call and names stay put.
  `--relabel` overrides.
- **No full `npm run sync`.** It would have ingested 11 new sessions and loaded LM Studio's 26B model
  to enrich them, which is beyond the gate (`push:db`). The sync's new atlas step was tested in
  isolation in three cases instead.
- **Autopilot logs gitignored.** Otherwise `deploy.sh` refuses a dirty tree while the runner writes
  them.

## Remaining Work

- **Run `npm run sync`.** It picks up the 11 new sessions (enrich via LM Studio, embed, re-map).
  Regions will shift a little and changed ones will be renamed.
- **Session 10 / 11:** `--kg-*` colours on a force graph face the same three-hue all-pairs cap. Plan a
  secondary encoding (open item in TRACKER).
- **Untested:** `--labels lmstudio`, which needs the 26B model loaded.
- **Optional:** wheel zoom captures page scroll over the map (as specified). Ctrl-to-zoom would be a
  UX change for Kam to call.
- **Next session:** Session 7, graph schema and deterministic build (opus / high).

## Resumption Context

Key files to review when picking this up:
- `scripts/atlas.ts`
- `src/lib/atlas/palette.ts`, `src/lib/atlas/queries.ts`, `src/lib/atlas/kmeans.ts`
- `src/app/atlas/page.tsx`, `src/components/atlas/AtlasMap.tsx`
- `docs/lab/03-atlas.md`
- `.planning/embeddings-graph-lora/PLAN.md` §1 "Verified in Session 6", §2 "As built in Session 6", §3

Suggested opening prompt for next session:
> "Run `/session` on `.planning/embeddings-graph-lora` (Session 7: graph schema + deterministic
> build). Session 6 shipped the atlas; read its log in TRACKER.md first, especially the findings about
> project-first embeddings and the `--kg-*` palette."
