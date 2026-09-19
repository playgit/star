---
slug: atlas
title: The atlas
order: 4
---

## What the atlas is

The Atlas page (`/atlas`) puts every session, project and knowledge doc on one map, placed by
meaning: items that say similar things sit close together. Each dot is one item. The map is split
into a dozen or so regions (clusters), and each region's name is drawn on it and listed under the
map with a one-line description and the projects it mostly holds.

## Reading the map

Neighbourhoods are what the map gets right: the dots next to a dot are, in the main, the items
most like it. Distances between regions far apart mean little, and neither do the axes or the
map's orientation. Two regions that sit side by side are not necessarily related, and a gap
between them is not a measure of anything.

Most regions are dominated by one or two projects, because every item's text starts with the name
of its project. Where a region mixes projects, the work in it is alike across projects (deploys,
LLM tooling, meeting transcripts).

## Colour modes

The "Colour by" buttons change what the colours mean:

- **Cluster** (the default): the regions. There are more regions than colours, so a colour
  repeats, but never on two regions that touch.
- **Category**: one project category at a time, the rest in grey. Pick another in the legend.
- **Month**: when the work happened. Older is darker and newer is brighter, over the latest year.
- **Project**: one project at a time, chosen in the drop-down, the rest in grey.

Click a region in the list under the map to dim everything outside it.

## Highlighting a search

Type a search into the box above the map and press Highlight. The search runs exactly as on the
Search page (hybrid keyword and semantic, top 60), the hits are ringed, and everything else is
dimmed. A search whose hits land in one region is a topic that lives in one place; hits spread
across the map mean the topic turns up in many kinds of work.

## Using the map

Hover a dot for its title, project, date and region. Click it to open the session or project (a
knowledge doc opens its project). Scroll to zoom about the pointer, drag to pan, and double-click
empty space (or press Reset view) to go back. With the map focused, `+` and `-` zoom, the arrow
keys pan and `0` resets. The region names can be switched off.

## How the map is made

Every item already has an embedding, a vector of 2,560 numbers that captures its meaning (the
same vectors semantic search uses). UMAP squeezes those vectors onto two dimensions while trying
to keep each item's nearest neighbours near it, k-means then groups the map into regions, and a
language model names each region after reading the items nearest its centre. It is built on the
laptop by `npm run atlas`, which `npm run sync` runs whenever new vectors were made.

## Why the map moves

The whole map is recomputed when new work arrives, so regions can shift, swap places or rotate
between syncs, even though each run is reproducible. A region whose members are unchanged keeps
its name.
