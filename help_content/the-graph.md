---
slug: the-graph
title: The graph
order: 5
---

## What the graph is

The Graph page (`/graph`) is a knowledge graph built from every session: an LLM reads each one and
pulls out the technologies, components, concepts, decisions, problems and external systems it
names, plus the relations between them ("Star USES sqlite-vec", "the SSE quirk FIXED_BY a guard in
`enqueue`"). Projects, sessions and knowledge docs are nodes too, so the whole portfolio is one
graph. Every relation an LLM adds carries the verbatim sentence it came from — nothing here is
paraphrased.

## Nodes and edges

A **node** is one entity: a project, a technology, a component, a concept, a decision, a problem,
an external system, a session or a knowledge doc. An **edge** joins two nodes with a relation
(USES, DEPENDS_ON, DECIDED, BLOCKED_BY, FIXED_BY, RELATES_TO, and a few structural ones the build
adds itself, like a session belonging to its project). An edge's **weight** and **evidence count**
say how many sessions support it — a `USES` edge a project's every session confirms is heavier
than one a single session mentions in passing.

## Filtering the view

`/graph` starts with an overview: projects, technologies and external systems with at least two
sessions' worth of evidence — the types stable enough to be worth a first look. The checkboxes
narrow or widen the node types shown; "include sessions & knowledge docs" adds the documents
themselves, hidden by default because they would otherwise dominate every neighbourhood (every
node has a session behind it). Picking a project scopes the view to its neighbourhood; "Depth"
controls how many hops out from a focus that neighbourhood reaches, and "Min edge weight" drops
thin, single-mention edges. Typing a name into "Find a node" resolves it the same way the search
box does — by its known names first, then by full-text match — and jumps to it.

## The map

Above the table is the graph itself, laid out by a force simulation: nodes push each other apart,
edges pull their ends together, and the arrangement settles where those balance. So **near means
connected**, not "about the same thing" — that is what the Atlas shows. A node's colour is its
type, its size is how many sessions mention it, and an edge's thickness is its weight; dashed
edges are the structural ones (siblings, forks) that come from config rather than from a session.

Scroll to zoom, drag the background to pan, drag a node to pull it about and let go to watch it
settle back. Hovering a node or an edge brings up its card — for an edge, the sessions that
evidence it, with the quotes. Clicking selects: everything but that node's neighbours dims, and a
panel offers its page and a re-centred view. Double-clicking a node centres the whole graph on it.
Names appear for the busiest nodes and for whatever you are pointing at; zoom in and the rest
appear. Without JavaScript the map is replaced by a line of text, and the table and legend below
it carry the same information.

`/graph/<id>` and a project page both show a small version of the same map — one hop around that
one node.

## A node's page

`/graph/<id>` is one entity: its type, its aliases (other names it's been called, and how the
graph learned they're the same thing), the project it belongs to if any, its outgoing and incoming
edges grouped by relation, and the "Evidence" list — every session that mentions it, each with the
one quote that earned it a place in the graph. Click any neighbour to keep exploring.

## How the graph is built

`npm run graph:extract` asks an LLM (on Wanda, not LM Studio) to read each session and propose
entities and relations, checking every quote against the session's real text before anything is
kept — a relation whose quote can't be found is dropped. `npm run graph:build` then resolves those
proposals into nodes: exact name matches merge outright, and near-matches merge by embedding
similarity above a per-type threshold, with guards against merging two things one session names
as clearly different ("Playwright" is not "Testing" in general, even though Playwright is a testing
tool). Both run on the laptop; the dashboard only reads the result.
