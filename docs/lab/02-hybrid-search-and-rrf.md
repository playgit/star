# 02: Hybrid search and RRF

> Written in Session 3 of `.planning/embeddings-graph-lora`. Session 4 added similar items and the
> copilot's retrieval (the last two paragraphs of What & why, Try 5, Quiz 6–7). Lab:
> `npm run search -- "query" --mode hybrid|keyword|semantic` (`scripts/search.ts`). The semantic and
> hybrid modes embed the query through Wanda, so they need the VPN and `COPILOT_API_KEY` in
> `.env.local`. Keyword mode and `--similar` run offline.

## What & why

**There are two ways to find a chunk.**

- **BM25** is keyword retrieval. `keywordChunkSearch` in `src/lib/search.ts` matches
  `chunks_fts` and orders by `bm25(chunks_fts, 1.0, 3.0)`; the 3.0 means the section name weighs
  three times the text. A chunk scores for every query word it contains. Rare words score most
  (IDF). A word repeated many times stops adding much, and long chunks are discounted (FTS5 fixes
  k1 = 1.2 and b = 0.75).
- **Dense retrieval** matches meaning. `embedQuery` turns the question into a 2,560-d vector, using
  the instruct prefix from note 01. `vectorSearch` then asks vec0 for the 60 nearest chunks by cosine
  distance. It runs one KNN per `kind` partition, because a partition key only takes `=`, and merges
  them by distance.

**They fail differently, and that is the case for using both.** BM25 needs the literal token. A typo
finds nothing, and a paraphrase finds the chunks that share its common words. It is sharp where exact
strings matter: `LDAP`, a file name, an error message. Vectors survive typos and paraphrase but blur
identifiers. They also never say "no": a KNN returns its 60 neighbours for any query, even `x`.

**Reciprocal-rank fusion (RRF)** merges the two lists using positions only:

    score(chunk) = Σ over the lists it is in  1 / (k + rank)        k = 60, ranks start at 1

BM25 scores are unbounded, and FTS5 makes them negative. Cosine similarities bunch into a narrow
band. Neither can be added to the other without calibration, but ranks can. Cormack et al. found
k = 60 robust, and it flattens the top: first place is worth 1/61 = 0.0164 and second 1/62 =
0.0161. So a chunk both lists like beats a chunk only one list loves. The ceiling is 2/61 = 0.0328.
`rrfFuse` takes named lists (`{ bm25, vec }`) and keeps each chunk's rank in each, which is what the
badges show.

> **The shipped default moved on 2026-09-20** (`.planning/hostname-redaction` Session 3):
> `RRF_K = 10` and `DEFAULT_WEIGHTS` = bm25 1 : vec 3. k = 10 sharpens the top (1/11 against 1/12)
> so a chunk that is first in one list is no longer overtaken by one that is mediocre in both, and
> the 3× weight says out loud what the eval had been saying all along — the vector leg is the one
> carrying the ranking. Measured: hybrid recall@5 +0.13 [+0.05, +0.22]. **Every worked number in
> the rest of this note keeps k = 60**, because they are the classic setting and the arithmetic is
> the point; scale them by 1/(10 + rank) to see today's engine. The measurement and the adoption
> rule are in [note 10](10-redaction.md) and [the arc](README.md#the-arc-what-each-technique-cost-and-what-it-bought).

**Chunks in, parents out.** Both legs rank chunks, but you want sessions. `groupToParents` scores
each session, project or knowledge doc by its **best** chunk. It takes the max, not the sum, so a long
session with many weak sections can't outrank a short one with one strong match. That best chunk also
supplies the provenance: the ranks, the section (`§ decisions`) and the snippet. FTS5's `snippet()`
returns NULL on a contentless table like `chunks_fts`. `highlightSnippet` therefore rebuilds the
highlighted window in JavaScript, splitting words the way FTS5's tokenizer does.

**AND or OR.** The chunk leg ORs the query's words. A question rarely has every word in one section,
and BM25 already weighs rare words far above common ones. The document-level searches the copilot
still uses (`searchSessions`, `searchKnowledge`, `getProjects`) AND first and retry with OR only when
AND finds nothing (`withOrFallback` in `src/lib/queries.ts`).

**Degrade, never 500.** `search()` falls back to keyword results with a `notice` in three cases:
sqlite-vec or the index is missing (`vecAvailable`, `hasVecIndex`); the query can't be embedded (an
8-second timeout, `EmbedUnavailableError`); or the KNN itself fails. In hybrid mode BM25 runs while
the embedding request is in flight, so the ~400 ms Wanda round trip is the only real cost.

A real run:

```
"LDAP login" · hybrid · embed 381 ms · bm25 0.6 ms · vec 29.4 ms
   #  kind      id  title                                        bm25# vec#   sim    rrf  section
   1  session  562  ai-dmz · fix(auth): refresh LDAP role on ev…     1    1 0.603 0.0328  summary
   2  session  575  ai-dmz · Add comprehensive Backup and Resto…     6   10 0.430 0.0294  summary
   3  session  564  ai-dmz · feat(14-02): add GET /auth/permiss…    10    7 0.434 0.0292  card
   4  session  360  nexusos · Login links become setup-links + …    16    8 0.434 0.0279  changes
   5  session  316  nexusos · Username + Password Auth (v0.11.0)    25    4 0.445 0.0274  decisions
```

`/search` shows the same numbers as badges (`BM25 #6`, `VEC #10 (0.43)`, `RRF 0.0294`,
`§ summary`), and each explains itself on hover. A rank of `—` means that list never saw the chunk.

**Similar items: an item is the query.** `similarItems` reads an item's card vector from
`vec_chunks` (no embedding call, so it works offline) and runs one KNN over the other cards of its
kind. `SimilarBlock` (`src/components/Similar.tsx`) shows the six nearest on every session and
project page, as cosine similarity. For scale: random pairs of session cards score a median 0.35
(projects 0.44), and a session's nearest neighbour 0.72. The `centroid` strategy queries with the
normalised mean of all the item's chunk vectors instead: the whole session, not just its card.

**The copilot runs the same engine.** `search_sessions` and `search_knowledge` in
`src/lib/copilot/tools.ts` call `search()` in hybrid mode behind unchanged parameters. The best
chunk says where each hit matched, so `search_sessions` returns that chunk (≤ 500 characters, cut
around the query's words) as its snippet, and `search_knowledge` returns the matched section
(≤ 1,500) rather than the whole doc. `find_similar` wraps `similarItems`. `runTool` is async now
and awaits each tool inside its try/catch, so a rejection still becomes `{error}`.

## Predict

Answer these before running anything.

1. Take three queries: `LDAP login`; `diarizaton`, a typo; and `who spoke when in a meeting
   recording`, a paraphrase that never says "diarization".
   - Which will keyword search fail on entirely?
   - Which will it answer confidently, with the wrong sessions?
   - Which will semantic search get right?
2. Can RRF put first a chunk that *neither* list ranked first? If so, what ranks would it need to
   beat a chunk that is #1 in one list and missing from the other?
3. Search for `x` in semantic mode. How many results come back? What does that tell you about using
   a similarity score as a relevance cut-off?

## Try

1. **Where each leg breaks.** Run the three Predict 1 queries in all three modes, for example:

   ```bash
   npm run search -- "diarizaton" --mode keyword      # then --mode semantic, then --mode hybrid
   ```

   What to look for:
   - On the typo, keyword finds 0 results and semantic still finds the diarization work.
   - On the paraphrase, keyword's top hits share its everyday words (*meeting*, *recording*) and
     miss the diarization work.
   - Semantic's #1 for the paraphrase is `smartmeetings2 · Alternative` (VEC #1). With
     `--limit 40`, find where it lands in hybrid: #13, with RRF 0.0164 = 1/61. Explain why a chunk
     ranked #3 by BM25 and #2 by vectors beats it.
2. **Turn k.** Re-run the paraphrase in hybrid mode with `--rrf-k 10`, then `--rrf-k 200`.
   - Which hits move, and which way? A small k lets a lone #1 dominate, so the semantic #1 climbs to
     #4. A large k rewards agreement.
   - Now check Predict 2: run `npm run search -- "why sqlite over postgres" --limit 5`. Work out
     1/(60+2) + 1/(60+5) by hand and compare it with the `rrf` column.
   - Where did BM25's own #1 and the vector list's #1 end up? Add `--limit 40`.
3. **Filters and badges.**
   - Run `npm run search -- "LDAP login" --project nexusos`, then `--kind knowledge`. With
     `--project`, the portfolio FAQ and overview can never appear. Why? (Note 01, Quiz 10.)
   - Open `/search?q=LDAP+login` under `npm run dev` (`npm run dev -- -p 3001` if something else
     holds port 3000). Switch modes with the toggle and hover the badges.
   - Which badges vanish in keyword mode? What does `VEC —` mean in hybrid mode?
4. **Pull the plug.** Start `EMBED_URL=http://127.0.0.1:9 npm run dev` and open
   `/search?q=diarization&mode=semantic`. The count line says `keyword`, a notice says why, and the
   terminal logs `[search] embedding service unreachable`. Nothing returns a 500.
5. **Similar items: the page and the copilot.** Open `/sessions/212`, a Parakeet diarization
   regression, and note the top of **Similar sessions**: `601`, parakeet-diarized "fixing the
   bugs", 70%. Then open the copilot on that page and ask "what is similar to this session?" (or
   click the **Similar work** chip). The activity row reads `find_similar: 6 similar sessions`.
   - Do they agree? Both call `similarItems` with the default `card` strategy, so the lists should
     match, order included. A difference means the model dropped or reordered items.
   - Run `npm run search -- --similar 212 --strategy centroid`. The top is now `762`, gx10-meet
     "Parakeet + pyannote spike" (0.765), and only 2 of the 6 are in both lists. Read 212's
     **Delivered** bullets, then its summary. Which one is about pyannote and CUDA, and which one
     could describe any bug fix? The cards are enrich's value-language, so card-to-card similarity
     leans towards "the same kind of outcome", and the centroid towards "the same technical
     subject".
   - Repeat with `--similar 562` (ai-dmz, LDAP roles): 4 of 6 overlap. When do the two strategies
     agree?

## Quiz

1. Why does RRF fuse ranks rather than the BM25 scores and cosine similarities themselves?
   <details><summary>Answer</summary>The scores sit on different, uncalibrated scales. FTS5's bm25 is
   unbounded and negative (lower is better), and its size depends on query length and word rarity.
   Cosine similarity here mostly sits between 0.2 and 0.7. If you added them, whichever scale is wider
   would decide. Ranks are comparable by construction, so there is nothing to normalise or
   train.</details>
2. One hit shows `RRF 0.0328` and another `RRF 0.0164`. What do you know about each without looking
   at the other badges?
   <details><summary>Answer</summary>0.0328 = 2/61, the maximum: rank 1 in both lists. 0.0164 = 1/61:
   rank 1 in exactly one list and absent from the other (k = 60, two lists). Anything in between mixes
   ranks, e.g. 1/62 + 1/65 = 0.0315.</details>
3. A session's decisions chunk is VEC #3 and in no other list. Its summary chunk is BM25 #4 and
   VEC #20. What does the session score, and which section badge does it show?
   <details><summary>Answer</summary>Each chunk is scored on its own: decisions = 1/63 = 0.0159, and
   summary = 1/64 + 1/80 = 0.0281. The session takes its best chunk (max, not sum). It scores 0.0281,
   shows `§ summary`, and its badges read BM25 #4 and VEC #20.</details>
4. Why does the chunk-level keyword leg OR its words, when the document-level search ANDs them
   first?
   <details><summary>Answer</summary>Chunks are small. A section rarely holds every word of a
   question, so AND over chunks returns little or nothing. OR lets any matching word count and leaves
   the ranking to BM25, whose IDF makes a rare word like "diarization" count far more than "how" or
   "did". A whole session is big enough that AND often works, so the document-level searches try AND
   first and fall back to OR only when AND finds nothing.</details>
5. Wanda is unreachable. What does `/search?q=diarization&mode=hybrid` show, and why is it keyword
   results rather than an empty page?
   <details><summary>Answer</summary>Keyword results, a count line ending "· keyword", and the notice
   "Semantic search is unavailable right now (embedding service unreachable) — showing keyword
   results." `search()` catches the `EmbedUnavailableError` from `embedQuery` (8-second timeout) and
   uses the BM25 list it already built while the request was in flight. The server log records the
   cause.</details>
6. The copilot's `search_knowledge` used to return up to three whole docs, each clipped to 2,400
   characters. Now it returns the matched section of up to five. Why is the section the better
   unit?
   <details><summary>Answer</summary>A doc's opening is rarely the part that answers the question.
   Docs run to a median of ~3,600 characters, and the clip kept the first 2,400, so the part that
   matched could sit past the cut. Retrieval now works on chunks, so each hit knows which section
   matched (`provenance.section`), and `knowledgeSectionText` returns exactly that section. Sections
   are short (median 629 characters), so five docs fit the 8,000-character `RESULT_CAP` where three
   clipped docs took 7,200, and the model reads the passage that matched instead of an
   introduction.</details>
7. `EVIDENCE_ITEM_CAP` is 2,000 characters. What would it do to a `search_knowledge` result made of
   whole docs?
   <details><summary>Answer</summary>The route keeps only the first 2,000 characters of each
   serialized tool result (`serialized.slice(0, EVIDENCE_ITEM_CAP)` in `route.ts`), and the drawer
   sends those back as evidence with the next question. For whole docs that is part of the first
   doc and none of the others, cut mid-JSON. A follow-up would be answered from the wrong part of
   the wrong doc, or the model would have to search again. A section of at most 1,500 characters
   fits whole, so the best match survives into the follow-up.</details>

## Read

- **Reciprocal Rank Fusion outperforms Condorcet and individual Rank Learning Methods** (Cormack,
  Clarke & Büttcher, SIGIR 2009), <https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf>. A
  two-page paper that is the source of the formula and of k = 60. Fusing ranks from very different
  systems beat the best single system, and beat more elaborate learned fusion methods too.
- **SQLite FTS5**: [the bm25() function](https://www.sqlite.org/fts5.html#the_bm25_function) and
  [contentless tables](https://www.sqlite.org/fts5.html#contentless_tables). The exact BM25 variant
  `keywordChunkSearch` runs: k1 = 1.2, b = 0.75, per-column weights, and a score negated so that lower
  is better. The contentless section explains why `snippet()` has no text to work with on
  `chunks_fts`.
- **The Probabilistic Relevance Framework: BM25 and Beyond** (Robertson & Zaragoza, 2009),
  <https://www.staff.city.ac.uk/~sbrp622/papers/foundations_bm25_review.pdf>. Where BM25 comes from:
  what IDF, term-frequency saturation (k1) and length normalisation (b) each model.

## Walk me through it

Paste this into a fresh Claude session:

> I'm learning hybrid retrieval: BM25, dense vector search and reciprocal-rank fusion. Read
> `docs/lab/02-hybrid-search-and-rrf.md` and the files it points to: `src/lib/search.ts`
> (`keywordChunkSearch`, `vectorSearch`, `rrfFuse`, `groupToParents`, `search`, `highlightSnippet`,
> `similarItems`, `excerpt`), `ftsQuery` and `withOrFallback` in `src/lib/queries.ts`,
> `scripts/search.ts`, `src/app/search/page.tsx`, `ProvenanceBadges` in `src/components/cards.tsx`,
> `src/components/Similar.tsx`, and `src/lib/copilot/tools.ts` (`search_sessions`,
> `search_knowledge`, `find_similar`, `runTool`). Walk me through how it works in this repo one
> concept at a time: BM25 and the OR query, the KNN per partition, RRF by hand, grouping chunks into
> parents, the provenance badges, the fallback to keyword search, similar items (card vs centroid),
> and how the copilot's tools reuse the same search. Ask me to predict before you reveal, show the
> exact code, and quiz me at the end. Don't change any files.
