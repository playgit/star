# Session: Entity resolution — kg_raw resolved into one evidenced graph (roadmap S9)

**Date:** 2026-09-19
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`
**Runtime:** `opus/max (autopilot attempt 1)`

## Summary

Session 9 turns the 11,374 entity mentions and 10,649 quoted relations that Session 8 extracted
(`kg_raw`, kg-v1) into one resolved graph, with every merge decision recorded and tunable.
- **The resolver.** `src/lib/kg/resolve.ts` (pure, embedder injected) does it in steps:
  - seeds: projects with name parts, tech labels with their spellings, config seeds;
  - types: projects off the catalog, catalog projects under other types, one type per global name;
  - exact keys: seed aliases, compact fold, tech-map, overrides, plurals, all in a union-find;
  - an embedding merge through three guards: lexical, co-occurrence, seeds/splits;
  - edges with every quote kept as a mention.
- **The build.** `scripts/build-graph.ts` merges the LLM layer into the deterministic one in the same
  transaction and prints a full report. Its 12 learning knobs each print a side-by-side with the
  defaults.
- **Tuning.** I read every merge, several times, as it happened.
  - The co-occurrence guard came out of the data: all 20 merges between things one session names both
    of were wrong.
  - Component precision turned out flat across thresholds.
  - A second full read with each side's own description found four more wrong merges, among them
    OpenAI swallowing a self-hosted *OpenAI-compatible* endpoint.
  - The final build makes 55 merges. A seeded 20-sample judged 20/20 by me; a blind second rater
    gave 12 same, 7 borderline and 1 different.
- **Result.** 8,884 nodes, 21,284 edges, 22,022 mentions, 2.1% isolated LLM nodes and no `@` in any
  name. Cold build 87 s, warm 2.4 s.
- **Docs.** The learning note `docs/lab/07-entity-resolution.md` covers all of it, including the
  precision table, the threshold ladder, the knob deltas and the judged sample.

## Changes

- `src/lib/kg/resolve.ts` — new, pure.
  - `resolveGraph` plus its helpers: `compactName`, `nameTokens`, `lexicalGuard` (with the numbers
    check and the "X-compatible" rule), `cleanDisplayName`, `isTechVariant`, `techMap`,
    `regexSurfaces` (moved), `projectNameParts`, `projectAliasCandidates`, `techAliasCandidates`,
    `pickAliases`.
  - `DEFAULT_THRESHOLDS` (Component 0.88, Concept 0.86), `DEFAULT_PARAMS`, and the report types
    (`PairDecision`, `ResolveReport`).
- `scripts/build-graph.ts` — rewritten.
  - The deterministic layer builds its alias candidates via `resolve.ts`: all TECH_LABELS, variant
    keywords only, project name parts and config seeds.
  - It reads `kg_raw`, resolves it with a cached embedder and merges the LLM layer in: new nodes,
    `mention_count`, tech edges confirmed by LLM relations, aliases with `how`, `kg_mentions` for edges
    and nodes.
  - Knobs and the side-by-side, the report (steps, `how` histogram with cosine bands, nodes by type ×
    origin, edges by rel × source, isolated %, quote-verified rate, top 20 overall and with projects
    aside), 14 self-checks, `meta.kg_prompt_version` / `kg_params`, and `kg-resolution.json` beside
    the DB.
- `scripts/lib/embed-cache.ts` — new: `cachedEmbedder` over `data/kg-embed-cache.sqlite`, keyed by
  (model, sha1), with a width check, batches of 64 × 4 and a `cacheOnly` mode for offline
  comparisons.
- `scripts/lab/kg-merges.ts` — new lab (`npm run lab:kg-merges`): every merge, `--sample N --seed S`,
  `--outcome O`, `--node NAME`; it shows the deciding pair's pre-merge descriptions.
- `scripts/lab/kg-resolve-check.ts` — new unit test (`npm run lab:kg-resolve`, 32 cases, a fake
  embedder).
- `src/lib/kg/types.ts` — `EDGE_SOURCES` gains `embed` (SAME_AS under `--link-not-merge`).
- `config/kg-overrides.json` — `merge` `[["Project:meet","Project:gx10-meet"]]`; `split`
  `"ExternalSystem:dev server"` plus 9 pairs (the wrong merges found by reading).
- `package.json` — `lab:kg-merges`, `lab:kg-resolve`.
- `docs/lab/07-entity-resolution.md` — new note in the six-section template.
- `docs/lab/README.md` — index row 07 ✓, commands, a data/ cache note, 7 glossary terms.
- `docs/lab/06-knowledge-graphs.md` — header: `graph:build` now resolves `kg_raw` too.
- `CLAUDE.md` — `graph:build` command and knobs, the two new labs, the architecture sentence on
  `resolveGraph`, a gotcha bullet on resolution (guards, thresholds tied to the recipe, splits, the
  tech-map, the cache and drift), and `cleanDisplayName`.
- `README.md` — command list: `graph:build` timing, `--report-merges`, the two labs.
- `.gitignore` — comment only: `data/` also covers the embedding cache.
- `.planning/embeddings-graph-lora/PLAN.md` — status line, §1 "Verified in Session 9", §2 "As built in
  Session 9", §3 rows (node-embedding size, resolution settings), the §5 Session 9 as-run note.
- `.planning/embeddings-graph-lora/TRACKER.md` — row 9 ✅, the star stand-ins, the `ban` item
  resolved, two new open items (merge review after big syncs, Technology names off the labels), and
  the Session 9 log.
- `data/star.db` (gitignored) — the kg tables rebuilt with the resolved graph.
  `data/kg-embed-cache.sqlite` (gitignored) — 22,686 vectors (default recipe plus the `name` /
  `name+type` experiments). `data/kg-resolution.json` (gitignored) — the last build's report.

## Decisions & Rationale

- **The tech-map aliases spellings, not members.** `extractTech` maps Playwright → Testing and
  Traefik / Caddy → Reverse Proxy, so the literal rule would merge distinct tools into a category.
  That is categorisation, not resolution. Members stay nodes, with a `RELATES_TO` (source `tech`) edge
  to the label, and `--tech-map-members` keeps the literal rule for comparison.
- **A co-occurrence guard.** When one reply lists two names, the model has already said they differ.
  At the plan's thresholds all 20 such merges were wrong, and no right one was lost.
- **Component 0.88, Concept 0.86.** Concept's errors sat below 0.86. Component precision is ~84% at
  every threshold from 0.86 to 0.90, so raising it is a precision-first trade (18 right merges lost,
  3 wrong avoided), chosen because an over-merge is silent and a miss is visible.
- **Residual errors become `split` pairs rather than threshold moves.** The bands in ExternalSystem
  (4 pairs) and Decision (2) are too thin to set a threshold on.
- **A stated standard for "the same entity"** (the same thing as the portfolio talks about it: a
  model and its checkpoint count as one, siblings and parts don't). The blind second rater is reported
  next to my reading rather than instead of it.
- **Deterministic nodes keep their `session_count`**, and the LLM layer adds `mention_count`. A
  project's page and its node agree on "181 sessions".
- **Honesty about the method.** Without the hand overrides the resolver is ~86% precise on this
  corpus. The note and CLAUDE.md say so, and the TRACKER asks for a merge review after big syncs.

## Remaining Work

- None for Session 9 — the gate passed.
- Session 10 (graph read API + node pages) is next. Its findings are in the TRACKER log: project node
  names are the full catalog names, node mentions carry no quote, Session MENTIONS edges are
  plentiful, and read-only opens lack kg tables until a `push:db`.
- Open items added: merge review after big syncs; Technology names off the labels (KEYWORD_TECH
  candidates, Kam's call).
- Not deployed / not pushed: the graph has no UI yet. A `push:db` would ship the kg tables (still no
  reader).

## Resumption Context

Key files to review when picking this up:
- `src/lib/kg/resolve.ts`
- `scripts/build-graph.ts`
- `config/kg-overrides.json`
- `docs/lab/07-entity-resolution.md`
- `.planning/embeddings-graph-lora/TRACKER.md` (Session 9 log, findings for 10–12)

Suggested opening prompt for next session:
> "Run `/session .planning/embeddings-graph-lora` — Session 10 (graph read API + node pages). Read the
> Session 9 findings in TRACKER.md first: the kg tables now hold the resolved graph (8,884 nodes, 21,284
> edges, 22,022 mentions), and `npm run graph:build` rebuilds it in ~2.5 s from the embedding cache."
