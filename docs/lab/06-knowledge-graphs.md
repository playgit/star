# 06: Knowledge graphs

> Written in Session 7 of `.planning/embeddings-graph-lora` (schema and the deterministic build).
> Session 8 adds "Extraction", Sessions 10–11 add "Reading the graph". Lab: `npm run graph:build`
> (`scripts/build-graph.ts`, offline, about 40 ms) and `npm run lab:kg-norm`
> (`scripts/lab/kg-norm-check.ts`, pure, no DB). `graph:build` rewrites the `kg_*` tables except
> `kg_raw`, so run experiments on a scratch copy (`STAR_DB_PATH`, as in note 05).

## What & why

**A graph of named things.** Search and the atlas treat each session as a bag of meaning: a vector,
some keywords. A *knowledge graph* names the things the text talks about and how they connect: a
project USES a technology, one project is a FORK_OF another, a knowledge doc MENTIONS a project.
Things are typed **nodes**; connections are typed, directed **edges**. That answers questions no
ranking does: "what else uses sqlite-vec?", "what's two hops from Summit?".

**The tables** (`src/lib/kg/schema.ts`, created by `initKgSchema` from `initSchema` in
`src/lib/db.ts`). `kg_nodes` holds one row per node. Its `canonical_key` is its identity, and a
node backed by a row (a project, a session, a knowledge doc) keeps that row's id in `ref_id`.
`kg_aliases` maps every surface form ("NextJS", "next.js") to a node. `kg_edges` holds one row per
`(src, dst, rel)`, with a `source` saying where it came from, a `weight` and dates. `kg_mentions` is
**provenance**, the quote behind an edge. Session 8 fills it, because an LLM's edge is only worth
keeping if you can see the sentence it came from. `kg_raw` keeps the LLM's reply per session;
`graph:build` never deletes it.

**Deterministic edges first.** `scripts/build-graph.ts` builds everything the DB and config already
*know*, with no model involved. It makes a node per project (114), per tech label in use (57), per
knowledge doc (44) and per session (1,117). The edges come from five sources:

| source | edge | from |
|---|---|---|
| `tech` | Project USES Technology | `projects.tech`; weight = 1 + that project's sessions whose `tech` has the label |
| `group` | Project SIBLING_OF Project (both ways) | `groups` in `config/portfolio.json`, via `projects.group_slug` |
| `fork` | Project FORK_OF Project | `forkOf` in `config/kg-overrides.json` |
| `link` | Knowledge MENTIONS Project | `[Name](/projects/slug)` links in `knowledge.content` (`PROJECT_LINK_RE`) |
| `fk` | Session IN_PROJECT Project | `sessions.project_id` |

This layer is exact and free: the skeleton extracted entities (Session 8) hang on. The script checks
its counts against the source tables and exits 1 on a mismatch. **Degree** is a node's number of distinct neighbours, counting only edges between
*entity* nodes. Sessions and knowledge docs are *document* nodes. Counted, they would make every
project's degree its session count.

**A closed vocabulary** (`src/lib/kg/types.ts`). There are seven entity types (Project, Technology,
Component, Concept, Decision, Problem, ExternalSystem) plus the two document types. There are eight
relations an LLM may use, each with the `(src type → dst type)` pairs it may join (`REL_PAIRS`), and
five structural ones. The schema's CHECK constraints enforce both lists. An open vocabulary lets a
model say `INTEGRATES_WITH`, `LEVERAGES` and `WORKS_WITH` for one idea, and nothing aggregates.

**No Person nodes.** The summaries are one person's work log. Other people appear as git emails and
names in passing, so a Person type would store personal data and add little. Session 8 screens names
and emails out (`gitAuthors`, the `ban` list).

**Canonical keys** (`src/lib/kg/norm.ts`). `normName` folds case, accents, quotes, markdown and
`.js` spellings, so Next.js, NextJS and nextjs meet. `canonicalKey` is `Type:name`, or
`Type:<project>/name` for Component, Decision and Problem: "the API" in two projects is two things.
Aliases compete by tier (slug, name, group, link text). An alias two nodes claim at the same tier
is dropped and printed, like the name `matomo` and `POCMatomo` share. `verifyQuote` is
Session 8's guard: a quote must appear in the session, allowing only markdown noise and a word or two.

**The overrides file** (`config/kg-overrides.json`; JSON has no comments, so its keys are
documented here): `merge` lists name groups to force into one node; `split` lists aliases to keep
apart; `retype` maps a name to the type it should have; `ban` lists names never to store (people,
secrets); `forkOf` maps a fork's slug to its upstream's slug and becomes FORK_OF; `seeds` lists
names per type for extraction and resolution to know up front. This session reads only `forkOf`; the
rest is for Sessions 8–9.

## Predict

1. Which Technology node has the highest degree, and is it the one with the most sessions?
2. `config/portfolio.json` lists 4 groups. How many SIBLING_OF edges will `graph:build` write?
   (Check which group members are actually in `projects` first.)
3. There are 783 USES edges. How many have weight 1, meaning the label is on the project but no
   session of that project carries it?

<details><summary>Answers (after you've run it)</summary>

1. Docker, degree 61 (159 sessions). React has the most sessions (513) but degree 37. Degree
   counts projects, not sessions: Docker is in many small projects' manifests.
2. 6, not 8. `open-translate` isn't a project in the DB, so `sovereign-translate` is a group of one.
   Two members give 2 edges (one each way), so 3 groups × 2 = 6.
3. 135. Those labels come from a manifest (`techFromManifest`) that no session summary ever mentions.
   Node.js (30) and Docker (25) lead.
</details>

## Try

1. **Add a fork.** Add `"open-webui": "ragflow"` (nonsense, on purpose) to `forkOf`, then run
   `npm run graph:build` against a scratch DB (`STAR_DB_PATH`). FORK_OF goes to 3 and ragflow's degree
   rises by one. Now add a slug that doesn't exist and watch the build refuse. Revert.
2. **Most technologies.** Run
   `sqlite3 data/star.db "SELECT n.name, COUNT(*) FROM kg_edges e JOIN kg_nodes n ON n.id = e.src WHERE e.rel = 'USES' GROUP BY e.src ORDER BY 2 DESC LIMIT 5"`.
   (marvin-base, 35.) Then sort by `SUM(e.weight)` instead. Which project wins now, and why is weight
   a different question from count?
3. **A tricky name.** `npm run lab:kg-norm -- "Vue.js 3" Technology` prints its key. Try
   `"LM-Studio"` against `"LM Studio"` and `"k8s"` against `"Kubernetes"`. Which pairs should meet,
   and which of those only resolution (Session 9) can merge? Add one as a case in
   `scripts/lab/kg-norm-check.ts`.

## Quiz

1. Why does `graph:build` delete and re-insert everything instead of upserting changes?
   <details><summary>Answer</summary>Every node and edge here derives from the DB and config, and a
   rebuild takes 40 ms. Wipe-and-rebuild can't leave a stale edge behind when a project loses a tech
   label or a fork entry is removed. The expensive part, the LLM replies in `kg_raw`, is kept.</details>
2. What does `kg_mentions` add that `kg_edges.weight` doesn't?
   <details><summary>Answer</summary>Provenance: the session or knowledge doc, the field and the
   quote behind an edge. Weight says how often; a mention lets a reader check whether the claim is
   true.</details>
3. Why is `Component:star/search.ts` project-scoped while `Technology:react` isn't?
   <details><summary>Answer</summary>A component's name only identifies it inside its project
   ("search.ts" in two repos is two files). A technology is the same thing everywhere.</details>
4. Why aren't IN_PROJECT and MENTIONS edges counted in `degree`?
   <details><summary>Answer</summary>They join document nodes. Counted, a project's degree would
   mostly be its session count, and the "most connected" list would just rank activity.</details>
5. What stops a model from inventing an `INTEGRATES_WITH` relation?
   <details><summary>Answer</summary>The closed vocabulary: `RELS` in `types.ts` feeds the CHECK
   constraint on `kg_edges.rel`, and extraction validates each relation against `REL_PAIRS`. A pair
   that doesn't fit falls back to RELATES_TO (Session 8).</details>

## Read

- Hogan et al., *Knowledge Graphs* (ACM Computing Surveys, 2021; arXiv 2003.02320), §2–3: the data
  models (directed edge-labelled graphs, property graphs) and schemas. Star's tables are a property
  graph in SQL.
- Edge et al., *From Local to Global: A Graph RAG Approach to Query-Focused Summarization*
  (Microsoft, arXiv 2404.16130), §1: the problem statement. Vector RAG answers "find the passage";
  it fails at "what are the themes across everything", which a graph can help with. Session 12 tests
  that claim here.
- Neo4j's "What is a knowledge graph" primer: a quick picture of nodes, relationships and
  properties, if the survey is too long for a first pass.

## Walk me through it

> "I'm learning knowledge graphs. Read `docs/lab/06-knowledge-graphs.md` and the files it points to
> (`src/lib/kg/schema.ts`, `src/lib/kg/types.ts`, `src/lib/kg/norm.ts`, `scripts/build-graph.ts`,
> `config/kg-overrides.json`, `scripts/lab/kg-norm-check.ts`). Walk me through how it works in this
> repo one concept at a time: ask me to predict before you reveal, show the exact code, and quiz me
> at the end. Don't change any files."
