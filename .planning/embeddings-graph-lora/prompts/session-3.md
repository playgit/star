---
model: opus
effort: max
rationale: "RRF/grouping design choices plus KNN SQL; the CLI gate is semi-manual"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort max` (autopilot applies it automatically).

---

# Session 3 of 15 — Hybrid search

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4 (esp. §2 "Retrieval layer"), then §5 "Session 3"; `TRACKER.md` — confirm Session 2 is ✅, mark row 3 🟡.
2. `CLAUDE.md`; `src/lib/db.ts`, `src/lib/llm/embed.ts`, `src/lib/queries.ts` (`ftsQuery`, `searchSessions`, `getProjects`, `getSession`, `getProject`), `src/lib/copilot/knowledge.ts` (`searchKnowledge`), `src/app/search/page.tsx`, `src/components/cards.tsx` (`SessionItem`, snippet sanitising), `src/app/globals.css` (`.tip`).

## Objective

Fuse BM25 and vector retrieval with reciprocal-rank fusion, and make the fusion *visible* on `/search` so you can see why each result ranked.

## Do

1. **`src/lib/search.ts`**:
   - Types: `SearchMode = "keyword"|"semantic"|"hybrid"`, `HitKind = "session"|"project"|"knowledge"`, `ChunkHit {chunk_id, kind, ref_id, project_id, section, bm25?, distance?, snippet?}`, `Provenance {bm25_rank, vec_rank, rrf_score, chunk_id, section, distance, snippet}`, `UnifiedHit {kind, id, slug, title, date, project_slug, project_name, headline, provenance, row}`, `SearchOpts {kinds?, project?, depth=60, limit=20, signal?}`, `SearchResult {mode, effectiveMode, hits, notice?, timings}`.
   - `keywordChunkSearch(q, opts)`: `SELECT c.id AS chunk_id, c.kind, c.ref_id, c.project_id, c.section, bm25(chunks_fts, 1.0, 3.0) AS bm25, snippet(chunks_fts, 0, '<mark>', '</mark>', '…', 24) AS snippet FROM chunks_fts f JOIN chunks c ON c.id = f.rowid WHERE chunks_fts MATCH ? [AND c.kind IN (…)] [AND c.project_id = ?] ORDER BY bm25 LIMIT 60` with an **OR** query.
   - `vectorSearch(queryVec, opts & {isCard?, excludeChunkId?})`: `SELECT chunk_id, ref_id, project_id, section, distance FROM vec_chunks WHERE embedding MATCH ? AND k = 60 [AND kind = '…'] [AND project_id = ?] [AND is_card = 1] ORDER BY distance` — `k` is a **validated integer literal** interpolated into the SQL (never a bound param); the partition key supports only `=`, so run one KNN per requested kind and merge by distance.
   - `rrfFuse(lists, k = 60)`: `score(chunk) = Σ_r 1/(60 + rank_r)` over the lists it appears in (1-based ranks); returns `Map<chunk_id, {score, ranks, hit}>`.
   - `groupToParents(fused, limit)`: best chunk per `(kind, ref_id)` (max score), provenance = that chunk; hydrate via `getSession`/`getProject`/new `getKnowledgeById` (add to `src/lib/copilot/knowledge.ts`); snippet = bm25 snippet if it matched bm25 else first ~200 chars of `stripHeader(chunk.text)`.
   - `search(q, mode, opts)`: `keyword` → `keywordChunkSearch` only; `semantic` → `embedQuery` + `vectorSearch`; `hybrid` → both + `rrfFuse`. Degradation: `!vecAvailable() || !hasVecIndex()` → `effectiveMode: "keyword"`, `notice: "Semantic search is unavailable on this server (vector index not loaded) — showing keyword results."`; `embedQuery` throwing/timing out → same with "embedding service unreachable". Record `timings {embed_ms, bm25_ms, vec_ms}`.
   - `similarItems(kind, id, {limit=6, strategy="card"|"centroid", sameProject?})` (sync): card vector via `SELECT embedding FROM vec_chunks WHERE chunk_id = (SELECT id FROM chunks WHERE kind=? AND ref_id=? AND is_card=1)` → KNN `k = limit+1`, same kind, `is_card = 1`, drop self; `centroid` averages all the item's chunk vectors (`fromBlob`), re-normalises.
2. **`src/lib/queries.ts`**: `ftsQuery(q, mode: "and"|"or" = "and")` → join with `" OR "` for `or`; `searchSessions`, `searchKnowledge` (knowledge.ts) and `getProjects({q})` rerun with OR when AND yields 0 rows and there is more than one term.
3. **`scripts/search.ts`** CLI: `npx tsx scripts/search.ts "q" --mode hybrid|keyword|semantic [--kind session|project|knowledge] [--project slug]` → a table `kind | id | title | bm25# | vec# | rrf | section | ms`. Uses `loadLocalEnv()`.
4. **`/search` page**: params `q, project, mode (default hybrid), kind (all|session|project|knowledge)`; the mode toggle is three `<Link>`s preserving the other params (plain GET, no client JS); header line `"{n} results · {effectiveMode}"` plus the `notice` in `text-ink-3`; each row = kind chip + `SessionItem` (sessions) or a compact project/knowledge row + `ProvenanceBadges` (`BM25 #3`, `VEC #1 (0.81)`, `RRF 0.0325`, `§ decisions`) each with a `.tip`/`data-tip` explanation (BM25 = keyword rank, VEC = vector rank + similarity, RRF = fused score, § = which section matched). Add `SearchHitRow` + `ProvenanceBadges` in `src/components/cards.tsx`. Keyword mode uses `keywordChunkSearch` so the three modes compare like for like.
5. **`docs/lab/02-hybrid-search-and-rrf.md`** — see "Learning note" below.

## Learning note (part of the gate)

`docs/lab/02-hybrid-search-and-rrf.md` in the `PLAN.md` §4 template: **What & why** (BM25 vs dense retrieval, why hybrid, the RRF formula and why k=60, chunk-level vs doc-level grouping, the degradation path; one real CLI table) · **Predict** ("which of these three queries will keyword search fail on entirely?", "will RRF ever rank a chunk first that neither list ranked first?") · **Try** (`scripts/search.ts` on a paraphrased query in all three modes; a query with a typo; the same query with `--project`) · **Quiz** · **Read** (Cormack, Clarke & Buettcher 2009 "Reciprocal Rank Fusion"; SQLite FTS5 `bm25()` docs) · **Walk me through it** (`src/lib/search.ts`, `src/lib/queries.ts` `ftsQuery`, `src/app/search/page.tsx`). Glossary: *BM25, dense retrieval, RRF, recall leg*.

## Boundaries

No copilot changes and no similar-items UI (Session 4). No tool-schema changes. Don't add dependencies.

## Verification gate

- CLI provenance tables for 3 queries × 3 modes (e.g. `"how did I handle diarization"`, `"LDAP login"`, `"why sqlite over postgres"`) show mode-dependent rankings; `--kind` and `--project` filters hold.
- `EMBED_URL=http://127.0.0.1:9 npm run dev` → `/search?q=x&mode=hybrid` shows keyword results + the notice, no 500; `mode=semantic` likewise.
- With a real endpoint: `/search?q=diarization&mode=hybrid|semantic|keyword` render, badges differ per mode, project filter works, tooltips explain badges.
- `npx tsc --noEmit && npm run lint` clean; `docs/lab/02-*.md` has all six template sections and a walkthrough prompt naming real files.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 3 → ✅ + log entry; one commit.
3. Output `prompts/session-4.md` (without frontmatter; mention `/model opus` `/effort high`).
