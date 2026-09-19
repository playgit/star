# Session: Graph schema + deterministic build (roadmap S7)

**Date:** 2026-09-19
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`
**Runtime:** `opus/high (autopilot attempt 1)`

## Summary

Session 7 of the embeddings/graph/LoRA roadmap added the knowledge-graph tables and the part of the
graph the DB and config already know, with no LLM involved. `src/lib/kg/` holds the closed vocabulary
(`types.ts`), the DDL (`schema.ts`, created from `initSchema`) and pure name/quote normalisation
(`norm.ts`). `npm run graph:build` (`scripts/build-graph.ts`) wipes and rebuilds
`kg_nodes`/`kg_aliases`/`kg_edges`/`kg_mentions` in one transaction (never `kg_raw`) and writes 1,332
nodes (114 Project, 57 Technology, 44 Knowledge, 1,117 Session) and 2,015 edges: 783 tech USES, 6
SIBLING_OF, 2 FORK_OF, 107 MENTIONS (Σweight 122), 1,117 IN_PROJECT. It checks every count against the
source tables. Two runs gave identical output and aggregates. `npm run lab:kg-norm` passes 24/24 cases.
`tsc` and lint are clean. Learning note `docs/lab/06-knowledge-graphs.md` is written. Nothing was
deployed or pushed: the local `data/star.db` now has the kg tables, and the box gets them with the next
`push:db`.

## Changes

- `src/lib/kg/types.ts` (new): `ENTITY_TYPES`/`DOC_TYPES`/`NODE_TYPES`, `LLM_RELS`/`STRUCTURAL_RELS`/`RELS`,
  `EDGE_SOURCES`, `REL_PAIRS` + `relAllows` (the Session 8 allowed-pair table), `PROJECT_SCOPED`,
  `RawEntity`/`RawRelation`/`RawExtraction`, `GraphNode`/`GraphEdge`/`GraphSlice`.
- `src/lib/kg/schema.ts` (new): `KG_DDL` (kg_nodes, kg_aliases, kg_edges, kg_mentions, kg_raw,
  kg_nodes_fts + the nine indexes; type/rel CHECKs generated from `types.ts`), `initKgSchema`,
  `rebuildKgFts` (aliases' surfaces go into the `aliases` column).
- `src/lib/kg/norm.ts` (new): `normName`, `canonicalKey`, `normQuoteText`, `quoteScore`, `QUOTE_LCS_MIN`,
  `verifyQuote`.
- `src/lib/db.ts`: `initSchema` calls `initKgSchema`.
- `src/lib/tech.ts`: `export const TECH_LABELS` (69 labels: EXT_TECH ∪ KEYWORD_TECH), `export { KEYWORD_TECH }`.
  Behaviour unchanged.
- `src/lib/copilot/shared.ts`: `PROJECT_LINK_RE`, moved from `src/components/copilot/suggestions.ts`
  (which now imports it).
- `config/kg-overrides.json` (new): `merge`, `split`, `retype`, `ban`, `forkOf` (POCMatomo → matomo,
  matomo-tags → matomo; both slugs verified), `seeds.ExternalSystem`.
- `scripts/build-graph.ts` (new): the deterministic build, stats (nodes by type, edges by rel × source,
  ambiguous aliases, top 20 by degree) and self-checks. Contains `regexSurfaces`, which turns a
  KEYWORD_TECH regex into literal alias surfaces.
- `scripts/lab/kg-norm-check.ts` (new): 24 cases (same/different keys, normName outputs, scoping,
  verified/rejected quotes); extra args print one name's key.
- `package.json`: `graph:extract` (stub echo), `graph:build`, `graph`, `lab:kg-norm`.
- `docs/lab/06-knowledge-graphs.md` (new): the six template sections; the overrides keys are documented there.
- `docs/lab/README.md`: index row 06, lab commands, glossary (knowledge graph, node, edge, canonical key,
  degree; provenance extended to the graph).
- `.planning/embeddings-graph-lora/PLAN.md`: "As built in Session 7" before §3; the §5 gate carries today's
  counts. `TRACKER.md`: row 7 ✅, session log.

## Decisions & Rationale

- **Technology nodes are the labels in use (57), not all 69 of `TECH_LABELS`.** This matches the
  planned count and avoids isolated nodes such as Rust. `TECH_LABELS` stays the full vocabulary for the
  extraction prompt.
- **Project canonical key = `Project:<slug>`.** Names collide (two "Summit"s, two Matomos, two "Pluto — Tech
  Stack Vote"s), and slugs are unique.
- **Alias tiers with tie-dropping.** A group slug or link text must not steal a slug (the "summit" group
  vs the summit project). An alias two nodes claim at the same tier resolves to neither, and the build
  prints it. Six are dropped today, including a "CLAUDE.md" link text used for three projects.
- **normName folds `.js`** (`next.js`/`next js` → `nextjs`) and drops accents. The spec's steps alone
  would have kept Next.js and NextJS apart, and its own test case requires them to meet.
- **Degree counts entity–entity edges only** (distinct neighbours). With sessions counted, degree would
  just be activity. Document nodes get 0.
- **SIBLING_OF = 6, not 8.** `open-translate` (config group sovereign-translate) isn't a project in the DB.
  The build uses `projects.group_slug`, and so the plan's number was corrected rather than the data.
- **Seeds are not nodes yet.** The gate counts only the four deterministic types. `seeds.ExternalSystem`
  is for Sessions 8–9.

## Remaining Work

- Session 8: `scripts/extract-graph.ts` replaces the `graph:extract` stub; it uses `TECH_LABELS`,
  `REL_PAIRS`/`relAllows`, `verifyQuote`, and `config/kg-overrides.json` `ban` + `gitAuthors`.
- Session 9: resolution may want to filter the prefix-style keyword aliases `regexSurfaces` yields
  (`diariz`, `https certificat`, `ldap s`). They are harmless for exact keys.
- 23 projects have degree 0 (no tech label, no group) until extraction adds edges.
- The box's star.db has no kg tables until the next `push:db`. Read-only opens don't create them, so
  Session 10's queries must tolerate their absence.

## Resumption Context

Key files to review when picking this up:
- `src/lib/kg/types.ts`, `src/lib/kg/norm.ts`, `src/lib/kg/schema.ts`
- `scripts/build-graph.ts`, `config/kg-overrides.json`
- `docs/lab/06-knowledge-graphs.md`
- `.planning/embeddings-graph-lora/prompts/session-8.md`

Suggested opening prompt for next session:
> "Run `/session .planning/embeddings-graph-lora` — Session 8 (graph extraction on Wanda)."
