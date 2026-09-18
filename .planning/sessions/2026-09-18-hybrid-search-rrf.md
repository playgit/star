# Session: Hybrid search with visible RRF provenance (roadmap Session 3)

**Date:** 2026-09-18
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`

## Summary

Search now combines keyword and semantic retrieval, and the page shows why each result ranked.

- **`src/lib/search.ts`** runs two legs:
  - BM25 over the chunk index `chunks_fts`, with the query's words ORed;
  - a nearest-neighbour search over `vec_chunks`, one KNN per kind partition.

  It fuses them with reciprocal-rank fusion (k = 60) and groups the chunks back to their sessions,
  projects and knowledge docs, each scored by its best chunk. Every hit carries provenance: its
  BM25 rank, vector rank, cosine similarity, fused score, the section that matched, and a
  highlighted snippet.
- **Fallback.** If sqlite-vec, the index, the embedding endpoint or the KNN is unavailable, it falls
  back to keyword search with a visible notice. It never returns a 500.
- **`/search`** has a Hybrid / Semantic / Keyword toggle and All / Sessions / Projects / Knowledge
  chips, both plain GET links. Each row shows badges (`BM25 #3`, `VEC #1 (0.81)`, `RRF 0.0325`,
  `§ decisions`) that explain themselves on hover. Knowledge docs, which have no page of their own,
  unfold the matched section in place.
- **`npm run search`** prints the same provenance as a terminal table and can list similar items
  (`--similar`).
- **Doc-level searches.** `searchSessions`, `searchKnowledge` and `getProjects({q})` retry with OR
  when AND finds nothing.
- **Lab note** `docs/lab/02-hybrid-search-and-rrf.md` uses real runs. They show where each leg
  breaks: a typo gets zero keyword hits, and a paraphrase makes RRF prefer agreement over a lone
  semantic #1.
- **A finding the plan missed.** FTS5's `snippet()` returns NULL on contentless tables, so the old
  `/search` never showed a snippet. Snippets are now built in JS.

**Verification gate (all PASS):**

- **CLI, 3 queries × 3 modes.** Rankings differ by mode for "how did I handle diarization",
  "LDAP login" and "why sqlite over postgres":
  - *diarization*: keyword #1 is an ai-hub session matched on "handle"; semantic #1 is
    parakeet-diarized; hybrid #1 is smartmeetings "first blood" (BM25 #9 + VEC #5).
  - *LDAP login*: hybrid #1 is ai-dmz 562, BM25 #1 + VEC #1 = 0.0328, the maximum.
  - *why sqlite over postgres*: hybrid #1 is marvin-base 627 (BM25 #2 + VEC #5), which is neither
    list's #1.

  The filters hold. `--kind knowledge` returns only knowledge docs, and `--project nexusos` only
  nexusos sessions. `--kind project` in semantic mode returns only project cards.
- **Offline.** `EMBED_URL=http://127.0.0.1:9` dev server, re-run on the final code:
  `/search?q=x&mode=hybrid` and `mode=semantic` both return HTTP 200 with "30 results · keyword"
  and the notice "Semantic search is unavailable right now (embedding service unreachable) —
  showing keyword results." The server log shows `[search] embedding service unreachable: fetch
  failed`, and there are no errors.
- **Real endpoint.** `/search?q=diarization&mode=hybrid|semantic|keyword` all return 200, and the
  badges differ by mode:
  - keyword: 30 BM25, 0 VEC, 0 RRF;
  - semantic: 0 BM25, 30 VEC, 0 RRF;
  - hybrid: BM25, VEC and RRF, with `BM25 —` / `VEC —` where a list lacked the chunk.

  The project filter works. Screenshots confirmed the tooltips ("Vector rank 5: cosine similarity
  0.59 to your query"; "Fused score: 1/(60 + rank) summed over both lists").
- **`npx tsc --noEmit && npm run lint`**: clean (exit 0).
- **`docs/lab/02-hybrid-search-and-rrf.md`**:
  - all six sections;
  - What & why at 554 words, with a real CLI table;
  - 3 Predict questions, 4 Try experiments, 5 folded quiz answers, 3 sources;
  - a walkthrough prompt naming `src/lib/search.ts`'s functions, `ftsQuery`/`withOrFallback`,
    `scripts/search.ts`, `src/app/search/page.tsx` and `ProvenanceBadges`.

  The README glossary gained *BM25, dense retrieval, hybrid search, RRF, recall leg, provenance*.

**Beyond the gate:**

- **Scratch unit checks**: `ftsQuery` and/or; `rrfFuse` matching hand sums (#2+#2 = 0.03226 beats
  #1 alone = 0.01639); `highlightSnippet` (centring, ellipses, diacritics, null); `stripMarkdown`
  on tables.
- **Degradation.** An emptied `vec_chunks` (scratch copy) gives "semantic → ran as keyword" with
  the "vector index not loaded" notice, and `similarItems` → `[]`.
- **A `STAR_READONLY=1` snapshot** (`.backup` + `journal_mode=DELETE` + `chmod 444`) handles
  hybrid search and centroid similar-items without creating sidecar files.
- **Doc-level searches** return identical results to the old code whenever AND matches (3
  queries), and fall back to OR otherwise. `getProjects` goes from 0 to 16 on a 4-word query.
- **The nexusos-scoped "login" search** (limit 20) returned 8 before and 20 now.
- **The rest of the app** is fine: `/`, `/projects`, `/sessions/212` and `/tech` return 200. The
  real DB is untouched at 5,767 vectors = chunks = embedded = FTS rows.

## Changes

- `src/lib/search.ts`: new, the retrieval layer.
  - Types: `SearchMode`, `HitKind`, `ChunkHit`, `Provenance` (with `seq`), `UnifiedHit` (a union
    discriminated on `kind`, with a typed `row`), `SearchOpts` (`kinds`, `project`, `depth`,
    `limit`, `rrfK`, `signal`), `SearchResult`.
  - The legs: `keywordChunkSearch` (OR query, `bm25(chunks_fts, 1.0, 3.0)`, kind/project filters,
    `ORDER BY bm25, c.id`) and `vectorSearch` (a validated `k` literal, one KNN per kind merged by
    distance, `project_id`/`is_card` filters, `excludeChunkId`, `project_id` 0 → null).
  - Fusion: `rrfFuse(named lists, k)`, then `groupToParents` (best chunk per parent, lazy
    hydration, skips vanished rows).
  - `highlightSnippet`: the unicode61-style tokenizer, prefix matching, a stop-word list, and the
    window with the most distinct terms, centred.
  - `search()`: three modes, BM25 overlapped with the embedding, three degradation notices plus an
    unknown-project notice, timings.
  - `similarItems(kind, id, {limit, strategy card|centroid, sameProject})`.
- `src/lib/queries.ts`:
  - `ftsTerms`, `ftsQuery(q, "and"|"or")` and `withOrFallback`.
  - `searchSessions`: the project filter moved into the SQL, before the LIMIT, plus the OR fallback.
  - `getProjects`: filters folded into `keep()` and applied before the fallback.
  - New `getProjectById`.
- `src/lib/copilot/knowledge.ts`: `KnowledgeRow.id`, `getKnowledgeById`, and the OR fallback in
  `searchKnowledge`.
- `src/lib/md-sections.ts`: `stripMarkdown` moved here from `markdown.tsx`, so `src/lib` can use it,
  and it now flattens markdown tables (rows → "a · b · c"; separator rows dropped; `[ \t]` rather
  than `\s`, so a newline survives).
- `src/components/markdown.tsx`: imports and re-exports `stripMarkdown`. The `sanitizeSnippet`
  comment now says where snippets come from, and the `MarkdownInline` doc comment is back above
  its function.
- `src/components/cards.tsx`:
  - `SessionItem` gains an optional `footer` prop.
  - New `SearchHitRow`: session rows reuse `SessionItem`; project rows show the category badge,
    name and tagline; knowledge rows show a doc icon, a title linking to the project for a brief,
    the doc kind, and a `<details>` "Read this section".
  - New `ProvenanceBadges` (a kind chip, then BM25 / VEC / RRF / § badges by effective mode, each a
    `.tip`), plus `Badge`, `HitSnippet`, `knowledgeSection`.
- `src/app/search/page.tsx`: rewritten.
  - Params `q`, `project`, `mode` (default hybrid), `kind`. Hidden form inputs keep mode and kind
    when you search again.
  - The mode toggle and kind chips are `<Link>`s that keep the other params.
  - Header "N results · effectiveMode" with the timings and the notice; limit 30.
- `src/app/globals.css`: `.tip` tooltips use the sans font, so a monospace badge still gets a
  prose tooltip.
- `scripts/search.ts`: new, `npm run search -- "q"`.
  - Flags: `--mode`, `--kind`, `--project` (validated), `--limit`, `--depth`, `--rrf-k`, and
    `--similar ID [--strategy] [--same-project]`.
  - Output: a provenance table (kind, id, title, bm25#, vec#, sim, rrf, section) with timings in
    the header.
- `package.json`: the `search` script.
- `docs/lab/02-hybrid-search-and-rrf.md`: new, lab note 02 in the six-section template.
- `docs/lab/README.md`: note 02 linked and marked ✓, the `search` commands, and six glossary terms.
- `CLAUDE.md`: the `npm run search` command, `search.ts` in the architecture paragraph, the
  "snippet() is NULL on contentless tables" gotcha, and "Star doesn't index itself".
- `README.md`: search commands in Usage, `search.ts` in "How it works", and the `/search` page
  description.
- `.planning/embeddings-graph-lora/PLAN.md`: status, §1 "Verified in Session 3", and §2
  "As built in Session 3".
- `.planning/embeddings-graph-lora/TRACKER.md`: row 3 ✅, the new open item (no `star` project),
  and the Session 3 log.
- `.planning/sessions/2026-09-18-hybrid-search-rrf.md`: this file.
- Not in git: nothing. `data/star.db` is unchanged, so no push is needed.

## Decisions & Rationale

- **Snippets are built in JS, and `chunks_fts` stays contentless.** Making it an external-content
  table would bring `snippet()` back, but FTS5 answers a full scan of such a table from the content
  table. `embed.ts`'s `COUNT(*) FROM chunks_fts` drift check would then compare `chunks` with
  itself. The JS builder also runs on markdown-stripped text; FTS5's would have left `**` around
  highlighted words.
- **Stop words are skipped for highlighting only; the query still ORs every term.** Removing stop
  words from `ftsQuery(…, "or")` changes retrieval. That is a knob for Session 5's eval to measure,
  not a guess to bake in now.
- **A parent's score is its best chunk (max), not the sum**, as PLAN §2 says. A sum would reward
  long sessions with many chunks. The best chunk also gives a single, coherent provenance.
- **`rrfFuse` takes named lists**, so the badges read `ranks.bm25` / `ranks.vec`, and Session 12's
  graph expansion can add a third list without an API change.
- **`rrf_score` is null in single-list modes.** One list's 1/(60+rank) is just a rescaled rank.
  Showing it as "RRF" would misstate what happened.
- **The kind chip opens the badge row** on every row, so it sits in the same place for every kind.
  The left column keeps the session date, a project's category badge, or a doc icon.
- **Knowledge rows unfold their section in `<details>`**, server-rendered with no JS: there is no
  knowledge page, and the snippet alone is two lines. The title links to the project for a project
  brief.
- **`searchSessions` filters by project in SQL.** "AND found nothing" must mean nothing the caller
  would see. It also fixes the copilot's scoped searches losing rows to the LIMIT.
- **The page shows 30 results** (API default 20). The old keyword page listed up to 100 sessions;
  30 keeps the fused tail readable.

## Remaining Work

- **Session 4** (next, `/model opus`, `/effort high`): similar-items blocks, hybrid `search_sessions` /
  `search_knowledge`, `find_similar`, the help rewrite, and `npm run deploy`. That deploy is also
  what ships this session's `/search`.
- **Stale since this session; Session 4 owns both**: `help_content/sessions-and-search.md` (says
  search isn't semantic) and `src/components/copilot/context.ts` ("the session search page; use
  search_sessions").
- **Before Session 8: no `star` project** (`skipEntries`), and Sessions 8, 9, 10 and 12 name it in
  their Do lists and gates. By default each substitutes a comparable project; Kam may instead index
  Star (TRACKER open item).
- **Kam's lab hour for note 02**: Predict → Try → Quiz.
- **Session 5 knobs** found here:
  - stop words in the OR query;
  - a similarity floor, since semantic never returns nothing;
  - RRF k and the leg weights, since agreement beats a lone #1.

## Resumption Context

Key files to review when picking this up:
- `src/lib/search.ts` (the retrieval layer; `similarItems` is what Session 4's `SimilarBlock` and
  `find_similar` call)
- `src/lib/queries.ts` (`ftsQuery`, `withOrFallback`, `searchSessions`)
- `src/components/cards.tsx` (`SearchHitRow`, `ProvenanceBadges`, `knowledgeSection`)
- `src/app/search/page.tsx`, `scripts/search.ts`
- `docs/lab/02-hybrid-search-and-rrf.md`
- `.planning/embeddings-graph-lora/TRACKER.md` (Session 3 log: findings for Sessions 4 and 5)

Suggested opening prompt for next session:
> "Run `/session` for `.planning/embeddings-graph-lora` (Session 4: similar items + copilot
> retrieval). Session 3 built `src/lib/search.ts`. `Provenance.snippet` is a `<mark>` window, not the
> chunk body: read `chunks.text` by `provenance.chunk_id` for the tools. The TRACKER's Session 3 log
> lists what's stale (the search help, the copilot's `/search` context line)."
