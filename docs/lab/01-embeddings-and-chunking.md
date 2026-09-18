# 01: Embeddings and chunking

> Written in Sessions 1 (embeddings) and 2 (chunking) of `.planning/embeddings-graph-lora`.
> Labs: `npm run lab:cosine` (`scripts/lab/cosine-by-hand.ts`), which needs the VPN and
> `COPILOT_API_KEY` in `.env.local`, and `npm run lab:chunks` (`scripts/lab/chunk-stats.ts`),
> which runs offline and changes nothing.

## What & why

### Embeddings (Session 1)

**An embedding is a model's description of a text as a point in space.** `qwen3-embedding-4b`,
served by Wanda, turns a text of up to 8,192 tokens into 2,560 float32 numbers. Anything longer is
silently truncated, which is one reason chunking exists. No single number means anything by
itself. Meaning is carried by *direction*: texts about the same thing point the same way. The
model returns **unit vectors** (‖v‖ = 1), so the similarity of two texts is simply their dot
product, which equals the cosine of the angle between them. sqlite-vec reports the same quantity
as a distance, `vec_distance_cosine = 1 − cosine`. The lab computes both and checks that they
agree.

**How it is wired here.**

- `src/lib/llm/client.ts` is the shared client, factored out of `scripts/enrich.ts`
  (`postJson`, `withRetry`, `pool`, `chatOnce`). Its `embedBatch` POSTs `/embeddings` and
  re-sorts the replies by `index`, because the API doesn't promise input order.
- `src/lib/llm/config.ts` (`getEmbedConfig`) resolves the endpoint from env, then
  `config/portfolio.json`, then the copilot's URL and key, so the container needs only
  `EMBED_MODEL`.
- `src/lib/llm/embed.ts`: `embedDocuments` embeds raw text, batched and retried, for the index.
  `embedQuery` gets one attempt, an 8-second timeout and an LRU cache, because a person is
  waiting; it throws `EmbedUnavailableError` so search falls back to keywords.

**Asymmetric retrieval.** A question and the passage that answers it are different kinds of text,
so Qwen3-Embedding is trained to embed them differently: documents go in raw, queries as
`Instruct: {task}\nQuery: {q}`. The task sentence, `DEFAULT_QUERY_INSTRUCT` in `config.ts`, is a
code constant rather than configuration, because the laptop (eval, CLI) and the container
(`/search`) must phrase queries identically.

**One model for documents and queries.** Every model builds its own space: dimension 17 of Qwen
and dimension 17 of nomic have nothing to do with each other, and a cosine between vectors from
different models is noise. Whatever indexed `star.db` must also embed the queries. Only Wanda is
reachable from both the laptop and the container, so Wanda does both, and LM Studio's nomic model
stays a lab-only comparison.

**Matryoshka truncation.** Qwen3-Embedding is trained so that the first 1,024, 512 or 256
components are themselves a usable, coarser embedding. `truncateAndNormalise` slices a vector and
rescales it to unit length, because a prefix of a unit vector is shorter than 1. Storage stays at
the full 2,560 until Session 5's eval measures what a smaller `EMBED_DIMS` would cost in recall.

**Where the vectors live.** They are stored in sqlite-vec's `vec0` virtual table inside
`star.db` (`createVecTable` in `src/lib/db.ts`), which keeps the deploy a single read-only file.

| Column | Kind | What it does |
|---|---|---|
| `kind` | partition key | one index per session / project / knowledge |
| `project_id`, `is_card`, `ref_id` | metadata | a KNN query can filter on them |
| `+section` | auxiliary | stored, not filterable |

Trade-offs:

1. **KNN is exact.** `MATCH ? AND k = 10` is a brute-force scan, fine for a few thousand chunks.
2. **The extension loads per connection**, read-only included (`loadVec`). If it fails,
   `vecAvailable()` and `hasVecIndex()` let pages degrade instead of crashing.
3. **Storage is preallocated** in blocks of 1,024 vectors per partition, about 10 MB at 2,560
   dims.

### Chunking (Session 2)

**Why chunk at all.** One vector per session would average its summary, decisions, remaining work
and file list into a single point. That point sits near nothing in particular, and a hit on it
can't say which part matched. So `src/lib/chunking.ts` cuts every parent into sections, and each
section gets its own vector:

| Kind | Chunks |
|---|---|
| session | `card` (headline + value bullets), `summary`, `decisions`, `next` (remaining work + resumption), `changes` (the first 40 file changes) |
| project | one `card`: tagline, `Tech: …`, overview, README description |
| knowledge | one per `## ` section, plus `intro` for any text before the first heading |

**Context headers.** A decisions section rarely names its project ("Kept SQLite because…"). So
every chunk opens with a one-line header, such as `NexusOS · UI III — Brands view… · 2026-08-24 —
Decisions`, then a blank line, then the body. The header goes into the vector *and* into
`chunks_fts`, so semantic and keyword search both know where a chunk came from. Anthropic's
"contextual retrieval" has an LLM write this context for each chunk. Here it is plain metadata:
free, and stable, so re-running doesn't change a chunk's hash.

**The card chunk.** Each parent has exactly one chunk with `is_card = 1`. Similar-items (Session
4) and the atlas (Session 6) compare parents, so they need one point per session, project or doc,
and the card is that point. `npm run lab:chunks` checks there are exactly as many cards as
parents.

**Splitting.** `MAX_CHUNK_CHARS = 3000` caps the whole text, header included. That is about 750
tokens, well under the model's 8,192. `splitLong` breaks a longer body on blank lines first, then on
line breaks (so a markdown list is never cut mid-item), then on sentence ends, and cuts mid-text only
when a run has no separator at all. It aims for even parts: 4,000 characters become two parts of
2,000, not 2,900 plus a weak 1,100-character tail. Only 178 of the 5,767 chunks are such extra
parts.

**Hash reconcile, not rebuild.** Every chunk has a key, `kind:ref_id:section:seq`, and a
`text_hash`, the sha256 of exactly what was embedded. `scripts/embed.ts` builds the chunks the data
*should* produce, compares them with what `chunks` holds, and applies four outcomes in one
transaction:

- **new**: insert it; it is now pending.
- **changed**: update the text and delete its vector; it is now pending.
- **unchanged**: nothing.
- **vanished**: delete the row and its vector.

Only pending chunks are sent to Wanda. A no-change sync therefore makes zero requests, and a
one-line knowledge edit makes one. A full re-embed (about 2½ minutes, ~180 requests) happens only
with `--force` or after a model change. The invariant: every vector belongs to exactly the text
beside it, so `COUNT(vec_chunks)` equals the number of chunks marked embedded.

**Size maths.** 5,767 vectors × 2,560 dims × 4 bytes = 56.3 MB of floats. vec0, though,
allocates each partition in blocks of 1,024 slots: 6 for sessions, 1 for projects, 1 for
knowledge, so 8 blocks of 10 MB = 80.5 MB measured. With `chunks` (~9 MB) and `chunks_fts`
(~3 MB), `star.db` grew from 12 MB to about 110 MB. Matryoshka at 1,024 dims would shrink the
vector part to 40 %; Session 5 measures what that would cost in recall.

## Predict

Answer these before running anything.

**Embeddings**

1. Of the six sentences in `scripts/lab/cosine-by-hand.ts`, which pair will score highest, and
   roughly how high? Will the unrelated sentences (sourdough, cycling) score near 0 against the
   SQLite sentences, or clearly above 0?
2. The query *"how did I work out which person was talking in a meeting?"* is embedded twice: raw
   (like a document) and with the instruct prefix. Will the prefix mainly **raise** the two
   diarization sentences' scores, or mainly **lower** the irrelevant ones?
3. Against *"Users sign in to the asset tracker with their Active Directory account."*, which
   scores higher: **"LDAP login"**, which shares no words with it, or **"directory
   authentication"**, which shares "directory"?

**Chunking**

4. How many chunks will the biggest session produce, and which of its sections will split most?
   A session with every section filled makes five chunks; what pushes one beyond that?
5. Enrich rewrites a session's headline. Which of that session's chunks change, what happens to
   their vectors, and what does `npm run embed -- --plan` print afterwards?

## Try

1. **Baseline.** Run `npm run lab:cosine` and check Predict 1 and 2. Look at:
   - the A1–A2 score and the lowest score anywhere in the matrix;
   - which way the two query rankings differ;
   - the `margin` line: the weakest relevant score minus the strongest irrelevant one.
     Retrieval lives or dies on this number.

   Run it a second time. The third decimal wobbles (Wanda batches on a GPU), so don't read
   meaning into ±0.002.
2. **Meaning or shared words?** Edit `SENTENCES`:
   - replace C1 with the Active Directory sentence from Predict 3;
   - replace C2 with `"phone book directory"`;
   - set `QUERY = "LDAP login"` and `RELEVANT = ["C1"]`.

   Run it, then repeat with `QUERY = "directory authentication"`. Look for whether a shared word
   helps more than shared meaning, and where "phone book directory" lands. Then set a lexical trap
   for A1: a sentence built from A1's words but about something else, such as
   `"The summary of the cycling season was stored in a spreadsheet index."`. Does it beat a
   paraphrase with no words in common?
3. **Matryoshka.** Run `EMBED_DIMS=256 npm run lab:cosine` and compare it with the full-width run.
   - Does the order of the matrix survive at a tenth of the size?
   - What happens to the *absolute* scores?

   Scores drift at low width, so a cosine threshold tuned at 2,560 dims doesn't transfer, and a
   single example proves little about rankings. Session 5 measures recall at 1,024 / 512 / 256
   over the whole eval set.
4. **The shape of the corpus.** Run `npm run lab:chunks` and check Predict 4 against "Sessions
   with the most chunks". Then look at:
   - the per-section table: which section splits most, and why (its median length is a clue)?
   - the histogram: where do most chunks sit in characters and tokens?
   - the storage lines: floats vs vec0's 1,024-slot blocks.

   Then run `EMBED_SECTIONS=card,summary npm run lab:chunks`. How many chunks, tokens and vec0
   blocks are left, and what could semantic search no longer find? Session 5's eval turns that
   question into recall numbers. Keep `EMBED_SECTIONS` to `lab:chunks`: on `npm run embed` it
   changes the index itself and deletes the dropped sections' vectors.
5. **Watch the reconcile.** Change one line under a `## ` heading in a knowledge doc (for example
   the last bullet of "Open threads" in `knowledge/projects/marvin-base.md`). Then run
   `npm run knowledge:sync && npm run embed -- --plan` and look for `1 changed` and `pending=1`.
   Add a new `## Risks` heading with one line and run the two commands again: what does the plan
   say now? Finally `git checkout knowledge/`, sync, and plan once more. The original text counts
   as changed again (its hash differs from your edit) and the Risks chunk as removed.
   `npm run embed` puts the one vector back.
6. **One parent, dry.** Run `npm run embed -- --dry-run --kind session --ref <id>` with the id of
   the biggest session from Try 4. Nothing is pending, so add `--force` to see all its chunks.
   The parts of a split section share one header; `seq` (`#1`, `#2`) tells them apart. Then set
   `MAX_CHUNK_CHARS` to 1500 in `src/lib/chunking.ts`, run `npm run lab:chunks` (not `embed`: that
   would re-chunk the whole index), note how many extra parts appear, and set it back.

## Quiz

1. Why is a dot product enough to compute cosine similarity for these vectors?
   <details><summary>Answer</summary>Cosine is a·b / (‖a‖‖b‖), and qwen3-embedding-4b returns unit
   vectors (‖v‖ = 1), so the denominator is 1. A vector that isn't unit length, such as a truncated
   prefix, has to be re-normalised first.</details>
2. `vec_distance_cosine(A1, A2)` returns 0.061. What is the cosine similarity, and what would a
   distance of 0 mean?
   <details><summary>Answer</summary>0.939 (= 1 − 0.061). A distance of 0 means the two vectors
   point in exactly the same direction: identical meaning, as far as the model can tell.</details>
3. The container embeds queries at search time. Why must it use the model the laptop used to index
   `star.db`, and which setting pins it there?
   <details><summary>Answer</summary>Each model defines its own vector space, so a similarity
   between a Qwen query vector and, say, nomic document vectors is meaningless. The setting is
   `EMBED_MODEL=qwen3-embedding-4b` in `docker-compose.yml`, and it must match what indexed the DB.
   From Session 2 the DB records that in `meta.embed_model`.</details>
4. What does the instruct prefix change, and why is it applied only to queries?
   <details><summary>Answer</summary>It marks the text as a search intent to be matched against
   passages, which is how Qwen3-Embedding was trained (instructed queries, raw documents). In the
   lab its main effect is to push irrelevant sentences down, which widens the margin. Documents
   are content, not questions. Prefixing them too would erase the asymmetry the model relies
   on.</details>
5. You keep the first 256 of 2,560 components. What must you do before taking dot products, and
   why is truncating allowed at all?
   <details><summary>Answer</summary>Re-normalise to unit length: a prefix of a unit vector is
   shorter than 1, so its dot products are no longer cosines. `truncateAndNormalise` does both
   steps. Truncating is allowed only because the model was trained with Matryoshka Representation
   Learning, which makes prefixes usable embeddings. Truncating an ordinary embedding would discard
   arbitrary information.</details>
6. Why does every chunk start with a context header, and what would a bare "Decisions" chunk lose?
   <details><summary>Answer</summary>Its identity. Section text often never names its project or
   session. The header puts project, title and date into the vector, so a question about "NexusOS
   auth decisions" lands near it, and into `chunks_fts`, so keyword search matches the project
   name too. It is built from metadata, so it doesn't change between runs and doesn't churn the
   hash.</details>
7. The summary chunk already describes a session. Why is there a card chunk as well?
   <details><summary>Answer</summary>To give each parent exactly one point. Similar-items and the
   atlas compare sessions, projects and docs, not sections, so each needs one representative
   vector. The card (headline and value bullets for a session) is short and written to say what
   the work delivered, which makes it a focused vector for that comparison.</details>
8. Name the reconcile's four outcomes. Which of them delete a vector?
   <details><summary>Answer</summary>New → insert (pending); changed → update the text and hash
   (pending); unchanged → nothing; vanished → delete. Changed and vanished both delete the vector,
   so no vector ever outlives the text it was computed from. A change to only the date is applied
   in place and keeps its vector, because the date isn't part of the vector.</details>
9. A no-change `npm run sync` sends zero requests to Wanda. What makes that true?
   <details><summary>Answer</summary>Step 4 of `scripts/sync-data.sh` runs `embed --plan` first. The
   reconcile finds every chunk unchanged, the last line reads `pending=0`, and the script skips the
   Wanda step (`[4/5] Nothing to embed`). A direct `npm run embed` also prints "Nothing to embed."
   before it pings anything.</details>
10. The FAQ's chunks have `project_id = NULL` in `chunks` but `0` in `vec_chunks`. Why?
    <details><summary>Answer</summary>vec0 metadata columns reject NULL ("Expected integer for
    INTEGER metadata column project_id, received NULL"). 0 is safe because no project has id 0
    (SQLite rowids start at 1), so a KNN filtered by a real project id never matches them. Code
    that wants "chunks with no project" from `vec_chunks` must ask for 0.</details>

## Read

- **Qwen3 Embedding** (Qwen team, 2025), <https://arxiv.org/abs/2506.05176>, and the
  [model card](https://huggingface.co/Qwen/Qwen3-Embedding-4B). How instruction-aware queries are
  trained, the exact `Instruct:`/`Query:` format, and the MRL widths the 4B model supports.
- **Matryoshka Representation Learning** (Kusupati et al., 2022),
  <https://arxiv.org/abs/2205.13147>. Why a prefix of the vector is itself an embedding, and what
  each halving of the width costs. This is the background for Session 5's `EMBED_DIMS`
  decision.
- **sqlite-vec**: [vec0 virtual tables](https://alexgarcia.xyz/sqlite-vec/features/vec0.html)
  and [KNN queries](https://alexgarcia.xyz/sqlite-vec/features/knn.html). The column kinds
  (partition key, metadata, auxiliary) and the `MATCH … AND k = N` query shape used by
  `createVecTable` and, from Session 3, `src/lib/search.ts`.
- **Contextual Retrieval** (Anthropic, 2024), <https://www.anthropic.com/news/contextual-retrieval>.
  Adding chunk-specific context before embedding and BM25-indexing each chunk markedly cut
  retrieval failures in their tests. Star's context header is the cheap, deterministic version of
  that idea: metadata instead of an LLM-written sentence.

## Walk me through it

For the embeddings half, paste this into a fresh Claude session:

> I'm learning text embeddings and vector search. Read `docs/lab/01-embeddings-and-chunking.md`
> and the files it points to (`src/lib/llm/embed.ts`, `src/lib/llm/config.ts`,
> `src/lib/llm/client.ts`, `scripts/lab/cosine-by-hand.ts`, and `loadVec`, `createVecTable` and
> `hasVecIndex` in `src/lib/db.ts`). Walk me through how it works in this repo one concept at a
> time: what an embedding is, cosine similarity on unit vectors, the asymmetric instruct prefix,
> Matryoshka truncation, and how vec0 stores and searches vectors. Ask me to predict before you
> reveal, show the exact code, and quiz me at the end. Don't change any files.

For the chunking half:

> I'm learning chunking and incremental indexing for vector search. Read
> `docs/lab/01-embeddings-and-chunking.md` (the chunking half) and the files it points to
> (`src/lib/chunking.ts`, `scripts/lib/chunk-source.ts`, `scripts/embed.ts`, step 4 of
> `scripts/sync-data.sh`, and `scripts/lab/chunk-stats.ts`). Walk me through how it works in this
> repo one concept at a time: section chunks and context headers, the card chunk, `splitLong`'s
> separator ladder, the hash reconcile and the invariant it keeps, and the `--plan` gate in the
> sync. Ask me to predict before you reveal, show the exact code, and quiz me at the end. Don't
> change any files.
