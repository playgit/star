# 08: GraphRAG

> Written in Session 12 of `.planning/embeddings-graph-lora`. Lab: `npm run eval -- --systems
> hybrid,hybrid+graph --label graph` (`scripts/eval-retrieval.ts`); `src/lib/kg/graphrag.ts`;
> `COPILOT_GRAPHRAG=1 npm run dev`. No new tables and no new pipeline state: this session reads the
> graph Sessions 7–11 built and wires it into retrieval and the copilot.

## What & why

**GraphRAG** (Edge et al. 2024) is retrieval-augmented generation where the retriever walks a
knowledge graph instead of, or alongside, a vector index: given some seed documents, pull in the
*entities* they mention and the graph's record of how those entities connect, so an answer can
draw on relationships the source text never states in one place. The full method builds LLM
summaries of whole graph communities. Star's version is much smaller — call it **GraphRAG-lite**:
no summarisation, no communities, just a 1-hop walk from entities already found by search. It is
one function, `buildGraphContext` in `src/lib/kg/graphrag.ts`:

1. Take a handful of session ids (already-ranked hits from a hybrid search).
2. Look up every entity those sessions mention (`getEntitiesForSessions`, a batch read over
   `kg_mentions` — no embedding call, no LLM call).
3. Keep the top 8 by how many of the seed sessions mention them.
4. For each, 1-hop expand to its top 3 edges by weight (`getNeighbours`, documents excluded).
5. Render each edge as one line — `Star (Project) —USES→ SQLite (Technology) [7 sessions]` — dedupe,
   and cap the block at a character budget.

That block is used two ways, both in `src/lib/copilot/tools.ts` and
`src/app/api/copilot/chat/route.ts`:

- **Hook 1 (always on).** `search_sessions`' result gains a `graph_context` field: the entities its
  hits mention, for free — no extra network call, since it is pure reads over the in-process graph
  cache the copilot already pays for when any graph tool runs. The model can use it or ignore it.
- **Hook 2 (`COPILOT_GRAPHRAG=1`, off by default).** Before the first LLM call of a turn, run a
  6-hit hybrid search on the user's raw message and fold the resulting graph context (≤ 800 chars)
  into the system prompt, whether or not the model ends up calling a tool. This is the "prefetch"
  pattern real GraphRAG systems use: seed the model's context before it asks. It is off by default
  because it spends a hybrid search *and* a graph walk on every turn, whether or not the question
  needs it — hook 1 already covers the case where the model actually searches.

Three purpose-built copilot tools sit alongside this (`graph_neighbours`, `graph_path`,
`entity_timeline` — see note 06 for the graph they read and note 07 for how its nodes got merged).
They answer connection questions directly rather than hoping a search happens to surface the right
entity; `buildGraphContext` answers "what's around this text" for free when search already ran.

**The eval question.** Does folding graph context into *retrieval itself* — not just the copilot's
prose — help find the right items? `scripts/eval-retrieval.ts` gained a fifth system,
`hybrid+graph`: run hybrid as usual, then build a **graph candidate list** — the sessions that
mention a 1-hop neighbour of hybrid's top-5 sessions' top-8 entities (same construction as
`buildGraphContext`, but session ids instead of a text block) — and fuse it with hybrid's own
ranked list using the same item-level reciprocal-rank formula `rrfFuse` uses for chunks
(`1/(k + rank)`, equal weight per list, no re-embedding, no LLM). It is documented here rather than
folded into `search()` because it is retrieval-adjacent research, not a shipped mode: nothing calls
it outside the eval.

**The result, on the validated 45-question set (k = 10, rrf-k 60):**

| system | hit@5 | hit@10 | recall@5 | recall@10 | MRR |
|---|---|---|---|---|---|
| hybrid | 0.89 | 0.96 | 0.72 | 0.88 | 0.83 |
| hybrid+graph | 0.82 | 0.89 | 0.64 | 0.75 | 0.59 |

Paired against hybrid (mean difference, 95% bootstrap interval): recall@10 **+0.13 [+0.06, +0.21]**,
MRR **+0.24 [+0.15, +0.33]** — both firmly in hybrid's favour, on 24 of 45 questions hybrid ranks
the first expected item higher, on 1 lower, 20 tied. Every tag slice moves the same direction
(paraphrase hardest hit: MRR 0.77 → 0.48). **Graph expansion widens the candidate set; it does not
raise recall at k = 10 — it lowers it,** because the two lists are fused as equals. A spot check
(seeding from hybrid's own top 5 hits) found the graph list typically holds 6–30 session
candidates for one question — often as many as hybrid's entire top 10 — so at equal RRF weight
roughly half the final top-10 slots can go to graph-sourced sessions that only share an entity with
a *seed*, not with the question. That is the widen-vs-improve distinction Session 12's Predict
question below asks about, answered with a number instead of a guess.

This is why **hook 2 defaults off**: the same naive, unweighted expansion that hurts a ranked list
at k = 10 would, folded into the system prompt on every turn, spend a search and a graph walk to
add noise more often than signal. Hook 1 costs nothing extra and lets the model decide whether the
context is useful, which is the safer default for a feature this cheap to try and this easy to get
wrong. A weighted fusion (down-weight the graph list, as `--weights` already lets hybrid's own two
legs be tuned) is the natural next experiment and is left as an exercise — see Try 3.

## Predict

1. Will `hybrid+graph` raise recall@10, or just widen the candidate set? Guess a direction before
   reading the table above.
2. Which question types (exact / paraphrase / keywords; expects session / project / knowledge) do
   you expect graph expansion to help most, if any — and which to hurt most?
3. `graph_path` between two projects that share no entity: what should the tool return — an error,
   an empty result, or a very long path? What does `findPath`'s `maxHops` decide?

<details><summary>Answers (after you've run it)</summary>

1. Widens, not raises: recall@10 falls 0.88 → 0.75. The graph list's items aren't ranked by
   relevance to the *question*, only by their entity's edge weight and mention count, so at equal
   RRF weight they compete head-to-head with hybrid's already-relevant top 10.
2. Paraphrase questions are hit hardest (MRR 0.77 → 0.48): their hybrid ranking is already the
   least confident of the three wording tags, so it has the least margin to lose. "Keywords"
   questions (exact terms) survive best (1.00 → 0.92 hit@10) — the terms hybrid already nails leave
   little room for graph noise to displace the right answer from the top 5.
3. Empty, not an error and not unbounded: `findPath` returns `null` beyond `maxHops` (4), and
   `graph_path`'s impl turns that into `{ path: [], note: "No path within 4 hops…" }` — a normal
   result the model can report plainly, not a crash.
</details>

## Try

1. **See the eval move.** `npm run eval -- --systems hybrid,hybrid+graph --label graph`. Read the
   "Hybrid minus hybrid+graph" line and the by-tag tables. Which tag has the smallest gap, and why
   does that match the mechanism above?
2. **Turn hook 2 on.** `COPILOT_GRAPHRAG=1 npm run dev`, then ask "how is X related to Y" for a
   project pair you know shares technology, with and without the env var. Watch the system prompt
   grow an "Entities possibly relevant" block — does it change the model's first sentence, or only
   confirm what a tool call would have found anyway?
3. **Weight the graph list down.** `fuseItemLists` in `scripts/eval-retrieval.ts` takes a list of
   ranked lists at equal weight, mirroring `rrfFuse`. Change it to accept a per-list weight (as
   `rrfFuse` already does for `bm25`/`vec`) and try 0.3 or 0.5 on the graph list. Does recall@10
   recover? At what weight does `hybrid+graph` stop being worse than plain `hybrid`?
4. **Trace a real path.** `graph_path` between two projects in your own portfolio that you know
   share a technology but have never worked on together. Is the chain the one you expected, or does
   it route through a more-connected hub (a widely-used technology) instead?

## Quiz

1. What does `buildGraphContext` cost, in network calls, when `search_sessions` attaches it to a
   result?
   <details><summary>Answer</summary>Zero. It only reads the in-process graph cache
   (`src/lib/kg/queries.ts`'s `loadCache`, keyed by the DB's mtime) that any graph read already
   pays for once per process — no embedding call, no LLM call.</details>
2. Why is hook 2 off by default when hook 1 is always on?
   <details><summary>Answer</summary>Hook 1 is free (attached to a search the model already ran)
   and the model can ignore it. Hook 2 spends a hybrid search plus a graph walk on *every* turn,
   whether or not the model needs graph context, and the eval shows the same unweighted-fusion
   mechanism it's built on hurts a ranked list rather than helping it.</details>
3. `hybrid+graph`'s graph list and hybrid's own list are fused with equal RRF weight. What does the
   eval show that choice costs, and what's the one-line fix to try?
   <details><summary>Answer</summary>Recall@10 falls from 0.88 to 0.75 and MRR from 0.83 to 0.59,
   because the graph list (6–30 candidates, unranked by relevance to the question) competes as an
   equal against hybrid's already-precise top 10. The fix to try is a lower weight on the graph
   list, the same lever `--weights` already gives hybrid's own two legs (Try 3).</details>
4. An entity mentioned by a `tech`-sourced edge (`RELATES_TO`, source `tech`) has no `kg_mentions`
   row. What does `graph_path` do with a hop across it, and why is that the right behaviour rather
   than a bug?
   <details><summary>Answer</summary>`getEdgeEvidence` returns `[]`, so `sampleSession` is `null`
   and the copilot's answer says it can't cite a date for that hop — correct, because a
   deterministic tech-map edge (Session 9) was never backed by an LLM-quoted mention in the first
   place. Citing a session there would be inventing evidence.</details>
5. `graph_neighbours` on a name that matches nothing returns `{ error: ... }`; on a name that
   matches several things it returns `{ candidates: [...] }`. Why two different shapes instead of
   one "not found, here's what's close" response?
   <details><summary>Answer</summary>So the model (and `summarizeResult`'s activity line) can tell
   "nothing like this exists — try a different tool" from "this is ambiguous — pick one and call
   again", which call for different next moves rather than the same retry.</details>

## Read

- Edge et al., *From Local to Global: A Graph RAG Approach to Query-Focused Summarization*
  (Microsoft Research, arXiv 2404.16130, 2024): the full method — LLM-extracted graph, detected
  communities, per-community summaries, map-reduce over them at query time. Star's version keeps
  only the first step (the graph) and skips summarisation entirely; it answers connection
  questions, not "summarize the whole corpus" ones, which is what communities are for.
- The LightRAG project (arXiv 2410.05779, 2024) and its public overview: a lighter GraphRAG that,
  like Star, expands from retrieved entities' 1-hop neighbourhoods rather than building
  communities. It weights and re-ranks the expansion instead of fusing it as an equal, which is
  exactly the fix Try 3 asks you to attempt by hand.
- Cormack, Clarke & Büttcher, *Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank
  Learning Methods* (SIGIR 2009) — cited already in note 02 for `rrfFuse`; the same formula, same
  blind spot, applies at the item level here: RRF has no notion that one list is noisier than
  another unless you weight it.

## Walk me through it

> "I'm learning GraphRAG. Read `docs/lab/08-graphrag.md` and the files it points to
> (`src/lib/kg/graphrag.ts`, the `graph_neighbours`/`graph_path`/`entity_timeline` tools and the
> `search_sessions` `graph_context` hook in `src/lib/copilot/tools.ts`, the `COPILOT_GRAPHRAG` hook
> in `src/app/api/copilot/chat/route.ts`, and the `hybrid+graph` system in
> `scripts/eval-retrieval.ts`). Walk me through how it works in this repo one concept at a time:
> start with `buildGraphContext`'s 1-hop expansion, then the two hooks and why one defaults off,
> then the eval's item-level RRF and why it made retrieval worse rather than better. Ask me to
> predict before you reveal, show the exact code, and quiz me at the end. Don't change any files."
