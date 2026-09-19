# Session: Graph copilot + GraphRAG-lite + pipeline gate

**Date:** 2026-09-20
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`
**Runtime:** sonnet/high (autopilot attempt 1)

## Summary

Session 12 of the embeddings/graph/LoRA roadmap. The copilot can now walk the knowledge graph
(`graph_neighbours`, `graph_path`, `entity_timeline` — three new tools reading `src/lib/kg/queries.ts`,
the same in-process adjacency cache `/graph` uses), and `search_sessions` gets a free `graph_context`
field (`src/lib/kg/graphrag.ts`'s `buildGraphContext`: a 1-hop entity expansion from a handful of
session ids, no LLM/network cost). A round-0 system-prompt prefetch hook exists behind
`COPILOT_GRAPHRAG=1` but defaults off, because the new `hybrid+graph` eval system shows *why* it
should: fusing hybrid's ranked hits with a graph-expanded candidate list at equal RRF weight
lowers recall@10 from 0.88 to 0.75 and MRR from 0.83 to 0.59 on the 45-question set — the graph
list (6–30 unranked candidates per question) dilutes rather than sharpens the top 10. All of this
is written up as `docs/lab/08-graphrag.md` (the sixth-section template, Predict/Try/Quiz answered
with the real numbers). `scripts/sync-data.sh` gained a fifth pipeline step: extract when sessions
are pending and Wanda answers, build the graph when it's stale (`meta.kg_built_at` older than
`meta.last_ingest` or the newly-added `meta.last_knowledge_sync`) or extraction just ran, falling
back to `--no-embed-merge` when Wanda is unreachable — mirroring the embed step's degrade-not-fail
contract. Ran the full pipeline for real: 11 new sessions ingested/enriched/embedded/extracted,
the graph rebuilt (8,982 nodes, 21,515 edges) and the atlas re-mapped, then `npm run deploy` +
`npm run push:db` shipped both code and data to the devserver — verified live with real copilot
turns against `kampoc.gsq.internal:3050`, not just the local dev server.

## Changes

- `src/lib/kg/graphrag.ts` — new. `buildGraphContext(sessionIds, opts)`: entities mentioned across
  the given sessions (`getEntitiesForSessions`), ranked by how many sessions mention each, 1-hop
  expanded (`getNeighbours`, top 3 edges, docs excluded), rendered as deduplicated
  `A (Type) —REL→ B (Type) [N sessions]` lines within a character budget.
- `src/lib/copilot/tools.ts` — `graph_neighbours`, `graph_path`, `entity_timeline` tool impls +
  schemas; `nodeDigest`/`parseNodeTypes` helpers; `search_sessions` now attaches `graph_context`;
  `summarizeResult` handles the three new tools' activity lines and a generic `candidates` case.
- `src/lib/copilot/prompt.ts` — a fourth GRAPH tool tier in the system prompt, a routing note about
  `search_sessions`' free `graph_context`, and a rule to cite the evidencing session's date for
  graph claims.
- `src/app/api/copilot/chat/route.ts` — `TOOL_LABELS`/`labelFor` cover the three new tools
  (`labelFor` now also falls back to `args.name_or_id`/`args.name`/`args.a`); the `COPILOT_GRAPHRAG=1`
  hook runs a 6-hit hybrid search on round 0 and folds `buildGraphContext` (≤ 800 chars) into the
  system prompt, wrapped in try/catch so a failure never breaks the turn.
- `scripts/eval-retrieval.ts` — new system `hybrid+graph`: `graphExpand` builds a candidate session
  list (same construction as `buildGraphContext`, session ids instead of text) from hybrid's top-5
  session hits; `fuseItemLists` does item-level RRF (mirrors `rrfFuse`'s formula) between hybrid's
  own ranked list and the graph list. Ran and saved as `eval/results/2026-09-19-graph.json`.
- `scripts/sync-data.sh` — renumbered `[n/5]` → `[n/6]`; new step 5 (graph): `graph_pending()` reads
  `PROMPT_VERSION` out of `extract-graph.ts`'s source via a `node -e` regex (single source of
  truth, no duplicated constant); `meta_value()` wraps reads in SQLite's `datetime()` so
  `build-graph.ts`'s ISO-with-`T`/`Z` timestamps compare correctly against `ingest.ts`/
  `knowledge-sync.ts`'s `datetime('now')`-format ones (a real bug caught and fixed during
  verification — see Decisions). `kg_key()` mirrors `embed_key()`'s resolution for
  `COPILOT_API_KEY`. Build gets `--no-embed-merge` when Wanda didn't answer.
- `scripts/knowledge-sync.ts` — writes `meta.last_knowledge_sync` (same `datetime('now')` idiom
  `ingest.ts` uses for `last_ingest`), the signal the graph step's staleness check reads. It fires
  on every sync regardless of whether content actually changed (knowledge-sync has no
  change-detection), which is a deliberate over-triggering: a graph rebuild is cheap (~2.5 s warm).
- `docs/lab/08-graphrag.md` — new learning note: What & why (GraphRAG vs GraphRAG-lite, the two
  hooks), Predict/Try/Quiz answered with the real eval numbers, Read (Edge et al. 2024, LightRAG,
  Cormack et al. RRF), Walk me through it.
- `docs/lab/README.md` — note 08 row marked ✓; three new lab commands; three new glossary terms
  (GraphRAG, 1-hop expansion, evidence-backed edge).
- `CLAUDE.md` — sync bullet list "three ways" → "five ways" (graph gate added); the architecture
  paragraph now covers the copilot's graph tools and both GraphRAG hooks; `graph:extract`'s "Not in
  npm run sync yet" note replaced with the real gating description.
- `README.md` — new "How it works" step 5 (the knowledge graph build), renumbered "the app" to
  step 6 with its graph-tools sentence added; `/graph` and `/graph/[id]` were missing from the
  Pages list entirely (a Session 10/11 gap) — added both; new eval command line for
  `--systems hybrid,hybrid+graph`.
- `eval/results/2026-09-19-graph.json` — the `hybrid`/`hybrid+graph` comparison run committed
  alongside the other eval runs, per the Session 5 convention.

## Decisions & Rationale

- **`hybrid+graph` fuses at equal RRF weight, and is documented as a negative result, not tuned
  into a positive one.** The Do item said "re-fused, document which [approach]"; I chose the same
  unweighted formula `rrfFuse` already uses for bm25/vec, ran it, and it makes retrieval measurably
  worse (recall@10 −0.13, MRR −0.24, both bootstrap intervals clear of 0). That is itself the
  session's deliverable finding — real GraphRAG systems (LightRAG) weight/re-rank their expansion
  rather than fuse it as an equal, and note 08's Try 3 hands that exact next step to whoever picks
  this up, rather than my quietly tuning a weight until the number looked good.
- **`COPILOT_GRAPHRAG` defaults off**, per the plan, and the eval result above is *why*, not just a
  restated instruction: hook 2 spends a hybrid search + graph walk on every turn built on the same
  mechanism the eval just showed hurts a ranked list.
- **A real timestamp-format bug, caught before it shipped.** `build-graph.ts` writes `kg_built_at`
  as `new Date().toISOString()` (`2026-09-19T21:38:07.158Z`); `ingest.ts`/`knowledge-sync.ts` write
  their meta timestamps as SQLite's `datetime('now')` (`2026-09-19 22:48:08`, space not `T`). Plain
  bash string comparison (`\<`) treats *any* space-separated stamp as sorting before *any*
  `T`-separated one on the same day (`' ' < 'T'` in ASCII), so the staleness check would have
  always said "not stale" same-day regardless of real ordering. Caught by actually running the gate
  logic against the real DB (not just reading the code) and seeing `GRAPH_STALE=0` when it should
  have been `1`. Fixed by wrapping both reads in SQLite's `datetime()`, which normalizes both
  formats before the bash comparison ever runs — verified both directions (stale → rebuild;
  up-to-date → skip) against the real local DB before trusting the sync script end to end.
- **`last_knowledge_sync` fires on every sync, not just a real content change** — `knowledge-sync.ts`
  has no change-detection (every file is upserted unconditionally), so "synced" is treated as
  "maybe changed." Adding real diffing was out of scope and unnecessary: `graph:build` warm is
  ~2.5 s, so over-triggering costs nothing worth avoiding.
- **`entity_timeline` quotes are truncated to 200 chars** (not documented in the Do item, but
  needed to keep the ~2.5 KB budget honest at the default `limit: 30`) — `kg_mentions.quote` has no
  length cap of its own.
- **Two deploys, not one.** `deploy.sh` refuses a dirty tree, and TRACKER.md's 🟡 marker (written
  before the work started, per the skill) was still uncommitted when it was time to deploy. Stashed
  just that one file, deployed, popped the stash — the established two-commit pattern from Sessions
  1/4/6/11, done with `git stash` instead of a second commit since the tracker row wasn't ready to
  finalize yet.

## Remaining Work

- **Weighted `hybrid+graph` fusion** (docs/lab/08 Try 3): down-weight the graph list (as `--weights`
  already lets `bm25`/`vec` be tuned) and find whether/where it stops hurting recall@10. Not
  attempted here — the naive version's result was the thing to document, not fix.
- **The eval's graph list construction is duplicated** between `scripts/eval-retrieval.ts`'s
  `graphExpand` and `src/lib/kg/graphrag.ts`'s `buildGraphContext` (same shape, different output —
  session ids vs. a text block). Worth a shared helper if a third caller ever needs it; left
  separate here since the eval is read-only research code, not a shipped path, and factoring it
  now would be premature for one caller each.
- Everything else the roadmap's open items already track (no `star` project, the SSE
  `controller.enqueue` guard, fusion knobs, `chunk_size=256`, tech-label additions) is unchanged by
  this session.

## Resumption Context

Key files to review when picking this up:
- `src/lib/kg/graphrag.ts`, `src/lib/copilot/tools.ts` (the three graph tools + the
  `search_sessions` hook), `src/app/api/copilot/chat/route.ts` (the `COPILOT_GRAPHRAG` hook)
- `scripts/eval-retrieval.ts` (`graphExpand`, `fuseItemLists`, the `hybrid+graph` branch in `run()`)
- `scripts/sync-data.sh` (the graph step, and the `datetime()` normalization if touching any other
  meta-timestamp comparison)
- `docs/lab/08-graphrag.md`

Suggested opening prompt for next session:
> "Read `.planning/embeddings-graph-lora/PLAN.md` §5 Session 13 and `prompts/session-13.md`, then
> start the LoRA lab scaffold + synthetic dataset generation."
