---
model: opus
effort: high
rationale: "DDL is settled and the count gate is strong, but normName sets the pattern later sessions copy"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort high` (autopilot applies it automatically).

---

# Session 7 of 15 — Graph schema + deterministic build

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4 (esp. §3 graph decisions), then §5 "Session 7"; `TRACKER.md` — confirm Session 6 is ✅, mark row 7 🟡.
2. `CLAUDE.md`; `src/lib/db.ts` (`rebuildFts` wipe-and-rebuild pattern, `initSchema`), `src/lib/tech.ts` (`KEYWORD_TECH`, `extractTech` — add exports only), `src/components/copilot/suggestions.ts` (the `[Name](/projects/slug)` regex), `src/lib/copilot/shared.ts`, `config/portfolio.json` (`groups`, `forks`, `gitAuthors`), two `knowledge/projects/*.md` and one `knowledge/themes/*.md` (link convention).

## Objective

The knowledge-graph tables and the edges we already *know* (projects, technologies, groups, forks, knowledge links, session membership) — built, counted and idempotent before any LLM is involved.

## Do

1. **`src/lib/kg/schema.ts`** — `KG_DDL`, `initKgSchema(db)` (called from `initSchema`), `rebuildKgFts(db)`:
   ```sql
   kg_nodes(id INTEGER PK, type TEXT CHECK IN ('Project','Technology','Component','Concept','Decision','Problem','ExternalSystem','Session','Knowledge'),
            name TEXT, canonical_key TEXT UNIQUE, description TEXT, project_id INTEGER REFERENCES projects ON DELETE SET NULL,
            ref_id INTEGER, first_seen TEXT, last_seen TEXT, mention_count INT DEFAULT 0, session_count INT DEFAULT 0, degree INT DEFAULT 0)
   kg_aliases(alias_key TEXT PK, node_id INTEGER REFERENCES kg_nodes ON DELETE CASCADE, surface TEXT, how TEXT, n INT DEFAULT 1)
   kg_edges(id INTEGER PK, src, dst (REFERENCES kg_nodes ON DELETE CASCADE),
            rel TEXT CHECK IN ('USES','PART_OF','DEPENDS_ON','DECIDED','REPLACED_BY','BLOCKED_BY','FIXED_BY','RELATES_TO','SAME_AS','SIBLING_OF','FORK_OF','MENTIONS','IN_PROJECT'),
            source TEXT /* fk|tech|group|fork|link|llm */, weight REAL DEFAULT 1, evidence_count INT DEFAULT 0, first_seen, last_seen, UNIQUE(src,dst,rel))
   kg_mentions(id INTEGER PK, edge_id, node_id, session_id, knowledge_id, quote TEXT, field TEXT)   -- provenance; FKs ON DELETE CASCADE
   kg_raw(session_id INTEGER PK REFERENCES sessions ON DELETE CASCADE, prompt_version, model, json, input_chars, prompt_tokens, completion_tokens, dropped_relations INT DEFAULT 0, extracted_at)
   kg_nodes_fts USING fts5(name, description, aliases, type, content='')
   ```
   plus indexes on `kg_nodes(type)`, `(project_id)`, `(type, ref_id)`, `kg_aliases(node_id)`, `kg_edges(src)`, `(dst)`, `kg_mentions(edge_id)`, `(node_id)`, `(session_id)`.
2. **`src/lib/kg/types.ts`** — `NodeType`, `Rel`, the allowed `(srcType, dstType)` table per relation (from PLAN §5 Session 8's prompt: USES Project|Component→Technology|ExternalSystem; PART_OF Component→Project|Component; DEPENDS_ON Project|Component→Component|ExternalSystem|Technology; DECIDED Project|Component→Decision; REPLACED_BY Technology|Component|Concept→same; BLOCKED_BY Project|Component→Problem; FIXED_BY Problem→Decision|Concept|Component|Technology; RELATES_TO any→any), `RawExtraction`, `GraphSlice`.
3. **`src/lib/kg/norm.ts`** (pure) — `normName(s, type)`: NFKC → lowercase → strip quotes/backticks → replace `[^a-z0-9+#./ -]` with space → collapse → strip leading `the|a|an` → strip `.ts/.tsx/.py` unless type is Component → trim; `canonicalKey(type, name, projectSlug?)` = `Component:<slug>/<norm>` for Component/Decision/Problem (project-scoped), `<Type>:<norm>` otherwise; `verifyQuote(quote, sourceText)` (normalise both: NFKC, lowercase, strip `` ` * _ # > [ ] ( ) ``, collapse whitespace; `includes` → true; else ordered-token LCS ratio ≥ 0.8 over windows; returns `{ok, field?}`). Add `scripts/lab/kg-norm-check.ts` with ~15 inline cases (`Next.js`/`NextJS`/`nextjs` → same key; quote with markdown noise verified; a fabricated quote rejected) — the "unit test".
4. **Exports and moves** — `src/lib/tech.ts`: `export const TECH_LABELS` (sorted unique labels), `export { KEYWORD_TECH }`. Move the project-link regex to `src/lib/copilot/shared.ts` as `PROJECT_LINK_RE` and import it in `suggestions.ts`.
5. **`config/kg-overrides.json`** — `{ "merge": [], "split": [], "retype": {}, "ban": [], "forkOf": {"POCMatomo": "matomo", "matomo-tags": "matomo"}, "seeds": {"ExternalSystem": ["wanda-gpu-2", "LM Studio", "OrbStack", "devserver", "Mattermost"]} }` — verify the fork slugs exist in `projects` and adjust; document the keys in a comment-free README line in `docs/lab/06`.
6. **`scripts/build-graph.ts`** (`npm run graph:build`) deterministic layer: nodes for all 114 Projects (aliases: name, slug, group_slug, every distinct link text from `PROJECT_LINK_RE` over `knowledge.content`, `how='seed'`), 57 Technologies (aliases: label + each `KEYWORD_TECH` keyword, `how='seed'`), 44 Knowledge (`ref_id` = knowledge.id), 1087 Sessions (`ref_id` = sessions.id, `project_id`); edges: `tech` Project→Technology `USES` (weight = 1 + count of that project's sessions whose `sessions.tech` carries the label), `group` `SIBLING_OF` both directions, `fork` `FORK_OF` from `forkOf`, `link` Knowledge→Project `MENTIONS` (weight = link count), `fk` Session→Project `IN_PROJECT`; one transaction: `DELETE FROM kg_mentions; DELETE FROM kg_edges; DELETE FROM kg_aliases; DELETE FROM kg_nodes;` → inserts → `UPDATE kg_nodes SET degree = …` (excluding Session/Knowledge edges) → `rebuildKgFts` → `meta.kg_built_at/kg_nodes/kg_edges`. Print nodes by type, edges by rel×source, top-20 by degree. `package.json`: `graph:build`, `graph:extract` (a stub that prints "extraction lands in Session 8" and exits 0), `graph = graph:extract && graph:build`.
7. **`docs/lab/06-knowledge-graphs.md`** — what a KG is, nodes/edges/provenance, why deterministic edges first, the type and relation vocabulary, why no Person nodes, the overrides file.

## Boundaries

No LLM calls. No UI. No resolution logic beyond exact keys. Don't change `tech.ts` behaviour (exports only).

## Learning note (part of the gate)

`docs/lab/06-knowledge-graphs.md` in the `PLAN.md` §4 template: **What & why** (what a knowledge graph is, nodes/edges/provenance, why deterministic edges first, the type and relation vocabulary and why it's closed, why no Person nodes, the overrides file) · **Predict** ("which technology node will have the highest degree?", "how many `SIBLING_OF` edges will 4 groups produce?") · **Try** (add a `forkOf` entry and rebuild; query `kg_edges` for the project with the most technologies; run `scripts/lab/kg-norm-check.ts` with a new tricky name) · **Quiz** · **Read** (a short KG primer; the Microsoft GraphRAG paper's problem statement) · **Walk me through it** (`src/lib/kg/schema.ts`, `src/lib/kg/norm.ts`, `scripts/build-graph.ts`). Glossary: *node, edge, provenance, canonical key, degree*. Later sessions extend this note (8: extraction; 10/11: reading the graph).

## Verification gate

- `docs/lab/06-*.md` has all six template sections; glossary updated.
- `npm run graph:build`: nodes = 114 Project + 57 Technology + 44 Knowledge + 1087 Session (adjust if ingest has moved on — state the counts); `tech` edges = Σ labels over projects; `SIBLING_OF` = 2 × Σ C(n,2) over groups (= 8 with today's 4 groups); `FORK_OF` = entries in `forkOf`; link `MENTIONS` weights sum to 122 (today's link count — print the actual).
- Running it twice gives identical counts; `npx tsx scripts/lab/kg-norm-check.ts` passes all cases.
- `npx tsc --noEmit && npm run lint` clean; note written.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 7 → ✅ + log entry; one commit.
3. Output `prompts/session-8.md` (without frontmatter; mention `/model opus` `/effort max`).
