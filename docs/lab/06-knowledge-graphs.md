# 06: Knowledge graphs

> Written in Sessions 7 (schema and the deterministic build) and 8 ("Extraction") of
> `.planning/embeddings-graph-lora`; Session 10 adds Try/Quiz on reading the graph back
> (`src/lib/kg/queries.ts`, `/graph/<id>`); Session 11 adds a "Reading the graph" section for the
> interactive view. Lab: `npm run graph:build`
> (`scripts/build-graph.ts`; its deterministic layer alone is offline and takes about 40 ms, and since
> Session 9 it also resolves `kg_raw`, see note 07), `npm run graph:extract` (`scripts/extract-graph.ts`,
> Wanda; `--dry-run` and `--stats` are offline) and `npm run lab:kg-norm`
> (`scripts/lab/kg-norm-check.ts`, pure, no DB). `graph:build` rewrites the `kg_*` tables except
> `kg_raw`, so run experiments on a scratch copy (`STAR_DB_PATH`, as in note 05). `graph:extract
> --force` overwrites `kg_raw` rows, and a full re-run takes hours on Wanda.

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
**provenance**, the quote behind an edge. Session 9 fills it from the quotes Session 8 extracts,
because an LLM's edge is only worth keeping if you can see the sentence it came from. `kg_raw` keeps the LLM's reply per session;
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
names per type for extraction and resolution to know up front. The build reads only `forkOf`,
extraction (Session 8) reads `ban`, and the rest is for Session 9.

### Extraction (Session 8)

**From prose to triples.** The deterministic layer knows only what the DB knows. The rest of a
session is prose: that a WAL file broke a read-only mount, say, and a DELETE journal fixed it.
`scripts/extract-graph.ts` (`npm run graph:extract`) sends one session at a time to Wanda's
`qwen3.8-27b` and asks for entities of the seven types and relations from the closed list, as JSON.
The input is the title and headline, then the summary (≤ 3,000 characters), decisions (≤ 2,000) and
remaining work (≤ 1,000). A section shorter than its budget passes the rest on (`assembleInput`). The prompt's
list of allowed type pairs is rendered from `REL_PAIRS`, the table the validator checks. Each reply
lands in `kg_raw`, one row per session, stamped with `PROMPT_VERSION` (`kg-v1`). A re-run asks only
for sessions without a current row, and bumping the version re-asks all of them.

**Why quotes are mandatory.** Ask a language model for relations and you get plausible ones,
whether or not the text says so. So every relation must carry `quote`, a verbatim piece of the
session that shows it, and `verifyQuote` goes looking for it. Both sides are normalised
(`normQuoteText`). A substring match passes, and so does an in-order match of ≥ 80% of the quote's
words inside one window. That forgives a dropped word or stripped markdown, but not a sentence the
model wrote itself. No quote, no edge. The quote is also the edge's provenance: Session 9 copies it
into `kg_mentions`, so a reader can check any claim.

**Structured output on Wanda.** The request sets `response_format: {type: "json_schema", strict:
true}`. vLLM turns the schema into a grammar and, at every step, masks the tokens that would break
it (constrained decoding). So the reply always parses, `type` and `rel` can only be words from the
vocabulary, and the arrays stop at 12 and 15. A grammar can't make a quote true or a type pair
sensible: that is the validator's job. LM Studio's QAT Gemma degenerates under `json_schema`, so
`--no-schema` sends a plain prompt that spells the JSON shape out (`SHAPE`) and parses fenced JSON.
That mode is for prompt iteration only.

**The validator** (`validateExtraction` in `src/lib/kg/norm.ts`, pure, reused by Session 9) keeps
what the text supports:

- a privacy screen: emails, `user@host`, credential-shaped tokens, names containing a `gitAuthors`
  local-part, and the `ban` list. Its drops are counted, never stored.
- the quote check;
- endpoints found by `normName`. The project's name or slug is the Project. A missing endpoint is
  created when `REL_PAIRS` allows only one type there; otherwise the relation is dropped.
- a type pair the relation doesn't allow, kept as RELATES_TO with the model's choice in `was`;
- entities that a relation uses, that the text names, or that are a Decision or a Problem.

**Drop rate as a quality signal.** `kg_raw.dropped_relations` counts quote failures, and
`npm run graph:extract -- --stats` turns them into a rate over the batch. It is the number to watch
when the prompt changes: a prompt that draws a richer graph at a higher drop rate is inventing more.
The downgrade count says how well the model keeps to the type table; unanchored entities say how
much it over-produces. Over the batch the rate was 1.4% (150 of 10,842 relations). 122 of the 150
failures are elisions: the model shortens a long sentence with "…", and it is no longer verbatim. Most
of the rest quote the prompt's own header ("Current project: …", a project name the log never uses),
which is not evidence either. A re-ask of the same session doesn't give the same reply, even at
temperature 0.1 (batched GPU inference isn't deterministic). That is one more reason `kg_raw` keeps
every reply and `graph:build` never asks again.

**Cost and time.** A session costs about 1,700 prompt tokens and 1,100 completion tokens. Prefill
is cheap. Decoding runs at 15–18 tokens a second per request, so a reply takes about a minute.
Eight at a time gave about 147 completion tokens a second, one session every 7.4 s. The batch of
1,067 sessions (1.80 M + 1.16 M tokens) took 131 minutes, and the whole corpus takes about 2¼
hours. Under the grammar the model still pretty-prints its JSON: about a fifth of the characters
are indentation, and an instruction to write it compactly changed nothing.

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

### Extraction

4. What share of the relations the model proposes will fail quote verification?
5. Which entity type will the model produce most, and which least?
6. The prompt lists the type pairs each relation allows. How often will the model still pick a pair
   the table doesn't allow, and which relation will it bend most?

<details><summary>Answers (after you've run it)</summary>

4. 1.4%: 150 of 10,842. The model copies its quotes character for character. The failures are
   elisions ("…", 122 of them), quotes of the prompt's header, three fragments and one invented
   sentence. It isn't the grammar that keeps quotes honest: Try 5's plain-prompt run on three
   sessions dropped none of its 32 either. It's the rule, stated in the prompt and then checked.
5. Component, 31% of the 11,374 kept entities, then Decision (20%) and Technology (16%).
   ExternalSystem is rarest (4%), then Concept (7%). Sessions talk about the parts they changed, and
   every summary has a Decisions list. Components are also where Session 9's merging starts:
   nexusos alone has "Node Intake page" (32 sessions) and "NodeIntakePage" (28), and `normName`
   gives them different keys.
6. 944 of the 10,649 kept relations (9%) were downgraded to RELATES_TO. USES is bent most: Component
   → Concept 183 times ("the page uses optimistic UI"), which the table doesn't allow, then
   DEPENDS_ON Component → Concept (93), USES Project → Concept (93) and PART_OF Project → Component
   (81, the direction reversed). `was` keeps the model's choice, so Session 9 can widen the table
   without asking again.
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

### Extraction

4. **The longest session's prompt.** Find the session with
   `sqlite3 data/star.db "SELECT id, length(summary) + length(decisions) + length(remaining_work) AS n FROM sessions ORDER BY n DESC LIMIT 1"`,
   then run `npm run graph:extract -- --dry-run --session <id>`. Which sections were clipped, and
   where did a short section's unused budget go? Nothing is sent and nothing is written.
5. **Schema or no schema.** `npm run graph:extract -- --force --limit 3 --no-schema` re-asks the
   three oldest sessions with a plain prompt and prints that run's drop counts. Then
   `npm run graph:extract -- --force --limit 3` asks again with the schema and puts the rows back.
   Compare the two runs: parse retries, relation words outside the vocabulary (counted as
   downgrades), quote drops. What is the grammar buying you? (Session 8's first plain run gave the
   answer the hard way. The prompt never spelled out the object's keys, since the schema carried
   them, so the model named the relation `type` rather than `rel`, and all 26 relations fell through
   to RELATES_TO. `--no-schema` now adds the shape in words (`SHAPE`). What the grammar still adds is
   the guarantee.)
6. **Technology names off the label list.** `npm run graph:extract -- --stats` prints the share of
   Technology names that are a known label (`TECH_LABELS`) and the most common others. For the whole
   list run
   `sqlite3 data/star.db "SELECT json_extract(e.value, '$.name') AS name, COUNT(*) AS n FROM kg_raw, json_each(kg_raw.json, '$.entities') AS e WHERE json_extract(e.value, '$.type') = 'Technology' GROUP BY name ORDER BY n DESC LIMIT 40"`.
   Sort them into three groups: real technologies the labels lack (Traefik, k3s), spellings
   Session 9 must fold together (shadcn/ui and shadcn/Radix), and names that aren't technologies.

### Reading the graph

7. **SQLite's neighbourhood.** Find its node id —
   `sqlite3 data/star.db "SELECT id FROM kg_nodes WHERE canonical_key = 'Technology:sqlite'"` — and open
   `/graph/<id>` for SQLite. Which project has the most evidenced edges to it? Follow one edge's
   evidence back to its session and read the quote in context: does the sentence really say what the
   edge claims, or does it just happen to contain the words?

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

### Extraction

6. Why must every relation carry a quote, when the model has read the whole session?
   <details><summary>Answer</summary>Because the model's claim isn't evidence. A quote turns "trust
   the model" into "check the model": `verifyQuote` can confirm, cheaply and for every edge, that the
   text says something like it. A relation the text doesn't support has no quote to find and is
   dropped. The quote then travels with the edge into `kg_mentions`, so the UI can show its
   source.</details>
7. What does `response_format: json_schema` guarantee here, and what doesn't it?
   <details><summary>Answer</summary>It guarantees the shape: the reply parses, every required field is
   there, `type` and `rel` come from the enums, and the arrays stop at 12 and 15. It can't guarantee
   meaning. A quote can still be invented, a technology can be typed as a Component, and a pair can
   break `REL_PAIRS`. That is why `validateExtraction` runs on every reply.</details>
8. Why does every `kg_raw` row carry `prompt_version`, and why re-extract everything when it changes?
   <details><summary>Answer</summary>Rows are only comparable when the same prompt made them. The
   worklist is "sessions without a row for this version", so a bump re-asks every session, and the
   graph never mixes two prompts' habits (how Decisions are named, say). The same rule makes the run
   resumable: stop it halfway and the next run does the rest.</details>

### Reading the graph

9. `getGraphSlice` caps a view at 400 nodes / 1,200 edges by dropping the lowest-weight edges
   first, and only then the (now-orphaned) lowest-degree nodes. Why edges first?
   <details><summary>Answer</summary>Every node in a BFS view arrived over some edge, so trimming
   the weakest edges directly removes the thinnest, least-confident connections — the ones the cap
   exists to hide — and only incidentally strands a few nodes with nothing left pointing to them.
   Cutting nodes first would have to pick arbitrarily among well-connected ones (which to keep?),
   could disconnect a neighbourhood the edges would otherwise have kept together, and would still
   need an edge pass afterwards to drop the edges those nodes took with them.</details>
10. Why are Session and Knowledge nodes hidden from a slice by default (`docs=false`)?
    <details><summary>Answer</summary>Every entity node in the graph exists because some session
    mentioned it, so including document nodes in the default view would bury each entity's real
    neighbours under dozens of the sessions that evidence it — the same reason `degree` excludes
    IN_PROJECT/MENTIONS edges (Quiz 4, above). A node's page already lists those sessions, dated
    and quoted, in its own "Evidence" section; the graph view is for the extracted entities and how
    *they* connect.</details>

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

### Extraction

- Wadhwa, Amir & Wallace, *Revisiting Relation Extraction in the era of Large Language Models* (ACL
  2023, arXiv 2305.05003). Few-shot LLM relation extraction comes close to supervised systems, but
  exact-match scoring misjudges free-text output, so the authors fell back on human judgement. The
  quote check is a cheap stand-in for part of that judgement: it can't say a relation is right, only
  that the text says it.
- vLLM, *Structured Outputs* (https://docs.vllm.ai/en/latest/features/structured_outputs.html):
  `json_schema` and the other constraint types, and the grammar backends that enforce them. Wanda
  runs vLLM behind a LiteLLM gateway, which passes `response_format` through.
- Willard & Louf, *Efficient Guided Generation for Large Language Models* (arXiv 2307.09702), §2–3:
  how a regular expression or a JSON schema becomes a state machine that masks the vocabulary at
  each step, the idea under every constrained-decoding engine. XGrammar (Dong et al., arXiv
  2411.15100) is one of the engines vLLM uses.

## Walk me through it

> "I'm learning knowledge graphs. Read `docs/lab/06-knowledge-graphs.md` and the files it points to
> (`src/lib/kg/schema.ts`, `src/lib/kg/types.ts`, `src/lib/kg/norm.ts`, `scripts/build-graph.ts`,
> `scripts/extract-graph.ts`, `config/kg-overrides.json`, `scripts/lab/kg-norm-check.ts`,
> `src/lib/kg/queries.ts`, `src/app/graph/[id]/page.tsx`). Walk me through how it works in this repo
> one concept at a time: the deterministic build first, then extraction (the prompt, structured
> output, `verifyQuote`, `validateExtraction` and the drop counts), then reading the graph back
> (resolving a name to a node, a BFS slice with its caps, a shortest path between two nodes). Ask me
> to predict before you reveal, show the exact code, and quiz me at the end. Don't change any
> files."
