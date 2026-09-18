# 01: Embeddings and chunking

> Written in Session 1 (embeddings) of `.planning/embeddings-graph-lora`. The chunking half
> lands in Session 2. Lab: `npm run lab:cosine` (`scripts/lab/cosine-by-hand.ts`). Needs the VPN
> and `COPILOT_API_KEY` in `.env.local`.

## What & why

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

**Chunking (completed in Session 2).** One vector per session would blur its summary, decisions
and file list into a single point. Chunking embeds each section separately, with a one-line
context header and splits above 3,000 characters, so a hit can point at the section that matched
(`src/lib/chunking.ts`).

## Predict

Answer these before running anything.

1. Of the six sentences in `scripts/lab/cosine-by-hand.ts`, which pair will score highest, and
   roughly how high? Will the unrelated sentences (sourdough, cycling) score near 0 against the
   SQLite sentences, or clearly above 0?
2. The query *"how did I work out which person was talking in a meeting?"* is embedded twice: raw
   (like a document) and with the instruct prefix. Will the prefix mainly **raise** the two
   diarization sentences' scores, or mainly **lower** the irrelevant ones?
3. Against *"Users sign in to the asset tracker with their Active Directory account."*, which
   scores higher: **"LDAP login"**, which shares no words with it, or **"directory
   authentication"**, which shares "directory"?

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

## Walk me through it

Paste into a fresh Claude session:

> I'm learning text embeddings and vector search. Read `docs/lab/01-embeddings-and-chunking.md`
> and the files it points to (`src/lib/llm/embed.ts`, `src/lib/llm/config.ts`,
> `src/lib/llm/client.ts`, `scripts/lab/cosine-by-hand.ts`, and `loadVec`, `createVecTable` and
> `hasVecIndex` in `src/lib/db.ts`). Walk me through how it works in this repo one concept at a
> time: what an embedding is, cosine similarity on unit vectors, the asymmetric instruct prefix,
> Matryoshka truncation, and how vec0 stores and searches vectors. Ask me to predict before you
> reveal, show the exact code, and quiz me at the end. Don't change any files.
