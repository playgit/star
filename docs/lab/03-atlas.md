# 03: The atlas

> Written in Session 6 of `.planning/embeddings-graph-lora`. Lab: `npm run atlas` (`scripts/atlas.ts`)
> and the page `/atlas`. The map itself is computed offline from the vectors already in `star.db`
> (about 4 s). Naming the clusters calls the copilot's chat endpoint on Wanda, so it needs the VPN and
> `COPILOT_API_KEY` in `.env.local`; `--labels none` skips that. `npm run atlas` rewrites the atlas
> tables, so run what-if maps on a scratch copy (`STAR_DB_PATH`, as in note 05).

## What & why

**A 2,560-dimensional space on a flat page.** Every item already has a card vector: the one chunk per
session, project or knowledge doc that Similar items compares (note 01). `scripts/atlas.ts` reads
those 1,275 vectors and places them on a plane, so that things that say similar things sit close
together. That is *dimensionality reduction*, and no reduction keeps everything: a plane has room for
far fewer distance relationships than 1,275 points in 2,560 dimensions carry.

**UMAP keeps neighbourhoods.** The script first finds each point's 15 nearest neighbours exactly, by
dot product (`exactNeighbours`; unit vectors, so that is cosine), and hands umap-js that graph with
each point listed first as its own neighbour (`umapGraph`, `setPrecomputedKNN`). UMAP turns the graph
into fuzzy edge weights, rescaling each point's distances so a point in a sparse region gets as many
strong edges as one in a crowd. It then drops the points on the plane at random and, for 500 epochs,
pulls graph neighbours together and pushes random pairs apart. `minDist 0.1` sets how tightly it may
pack them. What survives is local: 46.8% of each point's 15 nearest in 2,560-d are among its 15
nearest on the map, where a random layout keeps 1.2%. What doesn't survive is global: over 20,000
random pairs, the rank correlation between cosine distance and map distance is 0.34. The gaps between
islands, the axes and the orientation mean nothing.

**Seeded, so repeatable but not canonical.** umap-js takes a `random` function, and the script passes
`mulberry32(42)`, so the same DB gives the identical map. Another seed gives another valid picture:
seed 7 keeps 47.6% of neighbourhoods, and 10 of its 13 clusters match seed 42's. New work re-runs
everything, so a sync can move the whole map. `orient` turns the layout so its long axis runs across
the page and scales it into [0, 1].

**k-means++ draws the regions.** `src/lib/atlas/kmeans.ts` seeds the centres with k-means++: each new
centre is picked with probability proportional to its squared distance from the nearest centre so
far, which spreads them out. Lloyd's iterations follow: assign every point to its nearest centre,
move each centre to its points' mean, and stop when nothing moves. It makes 10 restarts and keeps the
lowest inertia. k = clamp(round(√(n/2)/2), 8, 16), which is 13 here. By default it clusters the 2D map,
so each cluster is a region you can see (97.3% of a point's map neighbours share its cluster).
`--cluster-space hd` clusters the 2,560-d vectors instead: truer to the embeddings, but those clusters
interleave on the map (80.8%). HDBSCAN, UMAP's usual partner, needs no k and finds dense shapes, but it
labels sparse points as noise; here every item belongs to a region.

**An LLM names each region.** The 12 members nearest a cluster's centre go to the copilot's chat
endpoint as `- kind: title — headline`, with the cluster's size and its main projects. The reply is
`{label ≤ 4 words, description ≤ 20 words}`. A duplicate name is asked for again, with the taken names
listed. A cluster whose members are at least 90% the same (Jaccard) keeps its old name, so re-runs cost
nothing (`--relabel` asks again). Naming from the centre describes the core, not the fringe.

**Colour is map colouring.** There are eight categorical hues, and on a scatter only three stay apart
in every pairing. The regions are contiguous and labelled, though, so a colour only has to differ from
the regions it touches. `src/lib/atlas/palette.ts` counts point pairs closer than 0.015 across clusters
(`clusterContacts`). It then backtracks to a colouring where every touching pair passes the dataviz
validator's gates, least-used hue first (`assignClusterSlots`).

### What the map shows (2026-09-19, 1,275 items)

- **The portfolio is organised by project first.** 67% of an item's 15 nearest neighbours in 2,560-d
  come from its own project (5% by chance), and 7 of the 13 regions are at least 90% one project. Some of
  that is real: a project's sessions share a subject. Some is the context header: every card starts
  `{project} ({slug}) · …`, so the name is in every vector (note 01).
- **The mixed regions are the cross-project themes**: LLM Interface & RAG spans 50 projects, DevOps
  Infrastructure 35. The knowledge base's theme docs land where they belong. "Speech and meetings" sits
  in Meeting summary UX, "Self-hosted AI infrastructure" beside wanda-gpu-2 and gx10, and "Facilitation
  and serious games" beside sls-2026. 32 of 33 project briefs have an item of their project among
  their 5 nearest.
- **Topics concentrate, concerns scatter.** 86% of the hits for "diarization" fall in one region. "dark
  mode" and "fix flaky tests" reach 10 of the 13.

## Predict

Answer these before you open `/atlas` or run anything.

1. The three matomo forks (`matomo`, `matomo-tags`, `POCMatomo`) are separate projects with no sessions
   of their own. Will they land next to each other, or scatter? What in their card text decides it?
2. Which projects will be a region by themselves, and which will straddle two? Think about which
   projects are about one thing and which serve many.
3. `/atlas?q=LDAP%20login` against `/atlas?q=diarization`: which one lights up a single region?

## Try

Make a scratch copy first, so what-if maps never touch `data/star.db`:

```bash
S=$(mktemp -d) && sqlite3 data/star.db ".backup $S/x.db"
STAR_DB_PATH=$S/x.db npm run atlas -- --cluster-space hd      # then: STAR_DB_PATH=$S/x.db npx next dev -p 3100
```

1. **Cluster in 2,560-d.** Run the line above and compare the printed labels with the default run's. On
   the page, look at the middle of the map. The project islands survive, but the mixed middle regroups
   (`Platform Operations`, `Enterprise RAG Interfaces`) and the regions interleave. Contiguity drops from
   97% to 81%, and the colouring can no longer keep every touching pair apart. Which view is truer to the
   vectors, and which is easier to read?
2. **Change k.** `STAR_DB_PATH=$S/x.db npm run atlas -- --clusters 8`, then `16`. With 8, the middle
   collapses into two big regions ("Web Application Frontends", 361 items; "Realtime Speech
   Transcription", 302). With 16, NexusOS splits into "Node management UX" and "NexusOS Release
   Engineering". Nothing in the data says 13 is right; the formula only keeps the page readable.
3. **Scattered against concentrated.** On the real map, try `/atlas?q=diarization`, then
   `?q=dark%20mode` and `?q=fix%20flaky%20tests`. The first is a topic, owned by the TransMeet region; the
   others are concerns every project has. Then `npm run atlas -- --seed 7 --labels none` on the scratch
   copy: the same islands, rearranged. Which statements about the map survived the new seed?

| run | k | neighbourhoods kept | far-distance ρ | map contiguity | colouring |
|---|---|---|---|---|---|
| default (2d, seed 42) | 13 | 46.8% | 0.34 | 97.3% | every touching pair passes |
| `--cluster-space hd` | 13 | 46.8% | 0.34 | 80.8% | some touching pairs clash |
| `--clusters 8` | 8 | 46.8% | 0.34 | 98.9% | passes |
| `--clusters 16` | 16 | 46.8% | 0.34 | 95.0% | passes |
| `--seed 7` | 13 | 47.6% | 0.32 | 97.6% | passes |

(The layout is the same in the first four rows: only the clustering changes. The labels quoted above
are from the 2026-09-19 runs; an LLM at temperature 0.2 may word yours differently.)

## Quiz

1. The map keeps nearly half of each point's 15 nearest neighbours but only a 0.34 rank correlation
   for far distances. Why the difference?
   <details><summary>Answer</summary>UMAP's objective has only two forces: attraction along the kNN
   graph's edges, and repulsion between randomly sampled pairs. Nothing in it asks for far distances to
   come out right; it only asks that non-neighbours not sit on top of each other. And a plane can't hold
   all the distances of 2,560-d anyway, so something has to give. UMAP chooses to give up the global
   ones.</details>
2. Why is the atlas seeded, and what does the seed not promise?
   <details><summary>Answer</summary>UMAP starts from random positions, and its sampling is random too.
   With `mulberry32(42)` the same vectors always give the same map, which is what makes a gate or a
   comparison possible. It doesn't make the map canonical: another seed gives another, equally valid
   layout (seed 7 rearranges the islands and keeps 47.6% of neighbourhoods), and one new session
   re-runs the whole layout.</details>
3. What does k-means++ do that picking k random points as starting centres doesn't, and why also run
   10 restarts?
   <details><summary>Answer</summary>It picks each new centre with probability proportional to its
   squared distance from the nearest centre already chosen, so the starting centres are spread out
   rather than bunched in the densest area. Lloyd's iterations only reach a local minimum of the
   inertia, and different starts reach different minima, so the script keeps the best of 10.</details>
4. What is inertia, and why can't you compare the 2D run's 1.58 with the hd run's 647?
   <details><summary>Answer</summary>The sum of each point's squared distance to its cluster's centre.
   It is measured in the space that was clustered: map units in [0, 1] for the default run, distances
   between 2,560-d unit vectors for `--cluster-space hd`. The two numbers are in different units.
   Inertia only compares runs in the same space with the same k, and it always falls as k grows, so it
   can't choose k either.</details>
5. Thirteen regions and eight colours: how can the reader still tell regions apart?
   <details><summary>Answer</summary>Colour isn't carrying identity; the label drawn on each region
   is, and so is its position. Colour only marks the border between regions that touch.
   `assignClusterSlots` gives every touching pair two hues that pass the validator's gates (normal-vision
   ΔE ≥ 15, colour-blind ΔE ≥ 8, or ≥ 6 with the labels as backup), so a hue can repeat only on regions
   that don't touch. That is map colouring, as on a political map.</details>

## Read

- **UMAP: Uniform Manifold Approximation and Projection for Dimension Reduction** (McInnes, Healy &
  Melville, 2018), <https://arxiv.org/abs/1802.03426>. Section 3, "A Computational View of UMAP", is
  the readable part. 3.1 builds the fuzzy kNN graph, with the per-point ρ and σ that umap-js computes in
  `smoothKNNDistance`. 3.2 lays the graph out with attractive and repulsive forces. Nothing in either
  step refers to far distances, which is why the map makes no promise about them.
- **How to Use t-SNE Effectively** (Wattenberg, Viégas & Johnson, Distill 2016),
  <https://distill.pub/2016/misread-tsne/>. Written about t-SNE, and every warning applies to UMAP:
  cluster sizes mean nothing, distances between clusters may mean nothing, the neighbourhood size
  (perplexity here, `nNeighbors` in UMAP) changes the picture, and random noise can form clusters.
- **k-means++: The Advantages of Careful Seeding** (Arthur & Vassilvitskii, SODA 2007),
  <https://theory.stanford.edu/~sergei/papers/kMeansPP-soda.pdf>. The seeding rule in `seedCentres`,
  and the proof that it is O(log k)-competitive with the best clustering before Lloyd's iterations
  even start.

## Walk me through it

> I'm learning dimensionality reduction and clustering. Read `docs/lab/03-atlas.md` and the files it
> points to: `scripts/atlas.ts` (`exactNeighbours`, `umapGraph`, `orient`, `neighbourhoodKept`,
> `globalRankCorrelation`, the labelling and the label reuse), `src/lib/atlas/kmeans.ts`,
> `src/lib/atlas/palette.ts` (`clusterContacts`, `assignClusterSlots`, the month ramp),
> `src/lib/atlas/queries.ts`, `src/app/atlas/page.tsx` and `src/components/atlas/AtlasMap.tsx`. Walk
> me through it one concept at a time: why UMAP gets an exact kNN graph; what UMAP keeps and loses,
> with the script's two measurements; seeding; k-means++ and Lloyd's iterations; clustering on the map
> against clustering in 2,560-d; how the clusters are named and why names survive re-runs; map colouring
> with a validated palette; and how the island draws with one `setTransform`, zooms about the cursor
> and picks the point under the pointer. Ask me to predict before you reveal, show the exact code, and
> quiz me at the end. Don't change any files.
