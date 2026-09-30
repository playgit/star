# 05: Eval and quantisation

> Written in Session 5 of `.planning/embeddings-graph-lora`. Three labs, all read-only:
> `npm run eval` (`scripts/eval-retrieval.ts`), `npm run lab:quant` (`scripts/lab/quantization.ts`) and
> `npm run lab:mrl` (`scripts/lab/mrl-truncation.ts`). The first `npm run eval` embeds the 45 questions
> through Wanda (VPN, and `COPILOT_API_KEY` in `.env.local`) and caches them in `eval/.cache/`. After
> that, all three run offline in a few seconds. A fourth, `npm run lab:embed-parity`
> (`scripts/lab/embed-parity.ts`, added 2026-09-29), needs no VPN but does need LM Studio with the
> Qwen3-Embedding GGUF loaded.

## What & why

**An eval replaces "that looks better" with a number.** `eval/questions.jsonl` holds 45 questions,
each with the items that answer it: session ids (plus their files, which survive a re-ingest),
project slugs and knowledge-doc slugs. `npm run eval` puts every question through four systems and
scores each system's top 10:

| System | What it is |
|---|---|
| `keyword-doc` | the old search: FTS5 over whole sessions (`searchSessions`), sessions only |
| `keyword-chunk` | BM25 over chunks: `search()` in keyword mode |
| `semantic` | the nearest chunk vectors: `search()` in semantic mode |
| `hybrid` | both, fused with RRF: what `/search` and the copilot run |

**Three metrics, each blind to something.**

- **hit@k** asks whether any expected item made the top k. It matches what a reader feels ("the
  answer was on the page"), but ignores rank and how many answers were found.
- **recall@k** is the share of the expected items in the top k. It rewards finding all five 25 GbE
  sessions rather than one, and it is only as good as the expected set is complete.
- **MRR** is the mean of 1 / (rank of the first expected item), with 0 when there is none. First
  place every time is 1.0. It is closest to what the copilot experiences, because a model reads from
  the top, and it ignores everything after the first hit.

None of them sees partial answers, which count as zero, or *unjudged* items. Hybrid's #2 for q05 is
the marvin-base brief, whose "Key decisions" mentions the 25 GbE fix, but q05 doesn't expect it, so
it counts as a miss. Every eval undercounts this way.

**How the set was built.** Each question starts from a distinctive event in a session (a fix, a
decision, a migration), phrased the way a person would ask about it. Every session that answers it
was then found with plain SQL `LIKE` scans over the raw text and read. `search.ts` was not used for
this: grading the systems against their own answers would be circular. Of the 45 questions:

- 25 are paraphrases, using words the notes don't;
- 14 use the notes' exact terms;
- 6 are search-box keywords;
- four pairs ask the same thing both ways (q04/q05, q11/q12, q22/q23, q27/q28).

Expectations are whole items, not chunks. The UI and the copilot show whole items, and chunk
boundaries move whenever chunking changes, whereas a set of items survives a re-index and fits
`keyword-doc`, which has no chunks. Kam validated the set on 2026-09-18.

**Two scopes, and whether a difference is real.** `keyword-doc` can only return sessions, so in the
*all kinds* table it scores 0 on the 8 questions that expect only a project or a doc. The
*sessions only* table restricts every system to sessions: the like-for-like comparison with the old
search. With 45 questions, one question moves a mean by about 0.02. So the eval prints each
question's paired difference (hybrid minus the other system) with a 95% bootstrap interval, from
resampling the questions 2,000 times. An interval that crosses 0 means this set can't tell the two
systems apart. `--compare` does the same between two runs.

**Shrinking the vectors.** A 2,560-d float32 vector is 10,240 bytes. vec0 stores them in blocks of
1,024 slots per partition: 80 MB of the 105 MB `star.db`. There are three ways to make them
smaller:

- **int8** maps each component onto −127…127, 4× smaller. Scaling each vector by 127 / its own
  largest |component| uses all 8 bits. `vec_quantize_int8(v, 'unit')` assumes the range [−1, 1].
  These components never pass ±0.13, so it uses about 4.4 bits.
- **Binary** keeps only each component's sign (`vec_quantize_binary`) and compares vectors by
  Hamming distance. It is 32× smaller and about 25× faster, but coarse. The usual pattern is a first
  pass: take the binary top N, then **rescore** them with exact vectors.
- **Matryoshka (MRL)** keeps the first w components and re-normalises them (`truncateAndNormalise`,
  which is what `EMBED_DIMS` does). The model is trained so that a prefix is an embedding, but each
  cut throws information away.

### Results (2026-09-18, 45 questions, k = 10)

| System | hit@5 | hit@10 | recall@5 | recall@10 | MRR | recall@10 / MRR, sessions only |
|---|---|---|---|---|---|---|
| keyword-doc | 0.51 | 0.56 | 0.37 | 0.44 | 0.42 | 0.55 / 0.50 |
| keyword-chunk | 0.80 | 0.84 | 0.59 | 0.70 | 0.58 | 0.73 / 0.60 |
| semantic | 0.96 | 0.96 | 0.82 | 0.88 | 0.85 | 0.91 / 0.90 |
| hybrid | 0.89 | 0.96 | 0.72 | 0.88 | 0.83 | 0.90 / 0.84 |

| recall@10 / MRR by wording | exact (14) | paraphrase (25) | keywords (6) |
|---|---|---|---|
| keyword-doc | 0.57 / 0.51 | 0.27 / 0.22 | 0.83 / 1.00 |
| semantic | 0.91 / 0.88 | 0.85 / 0.81 | 0.92 / 1.00 |
| hybrid | 0.87 / 0.86 | 0.85 / 0.77 | 1.00 / 1.00 |

1. **Hybrid doubles the old search.** recall@10 rises from 0.44 to 0.88: +0.44 [+0.31, +0.57], and
   +0.35 on sessions alone. Most of the gain is on paraphrases (0.27 → 0.85), because the old search
   needs the notes' own words.
2. **Hybrid does not beat semantic on this set.** recall@10 is the same, and MRR differs by −0.03
   [−0.11, +0.06], inside the noise. It trails a little at the very top (hit@5 0.89 against 0.96)
   for the reason note 02 predicted: RRF rewards agreement.
   - Take q10, "how do people log in to NexusOS". Semantic's #1 is the card of session 316
     (Username + Password Auth), VEC #1 at 0.70. BM25 never saw that card, so fusion gives it 1/61.
   - Chunks that are mediocre in both lists, such as BM25 #5 with VEC #27 (0.0269), pass it.
   - Hybrid earns its keep on the keyword questions (1.00 / 1.00) and where semantic ranks the
     answer low: q12 is found only by fusion, and on q25, q32 and q40 an answer moves up to #1.
3. **Project and doc questions are everyone's weak spot** (hybrid recall@10 0.66 and 0.74). For
   "what is Capacity Crunch" (q41), a dozen sls-2026 sessions at 0.53–0.60 push the project card and
   its brief out of the top 10. The copilot sidesteps this with its project catalog and
   `get_project_brief`; `/search` can't.
4. **Similar items hold up.** An expected session's 10 nearest cards include 94% of its siblings,
   with the card and centroid strategies alike.

**Tuning** (hybrid, all kinds; the last two rows are scratch copies of the DB):

| Setting | hit@5 | hit@10 | recall@5 | recall@10 | MRR |
|---|---|---|---|---|---|
| default: rrf-k 60, weights 1,1, depth 60 | 0.89 | 0.96 | 0.72 | 0.88 | 0.83 |
| rrf-k 5 / 10 / 30 | 0.96 / 0.93 / 0.87 | 1.00 / 1.00 / 0.96 | 0.81 / 0.79 / 0.71 | 0.90 / 0.89 / 0.88 | 0.83 / 0.84 / 0.82 |
| rrf-k 100 / 200 | 0.89 / 0.89 | 0.96 / 0.93 | 0.72 / 0.72 | 0.88 / 0.87 | 0.82 / 0.82 |
| weights 1,2 / 1,3 (vectors count more) | 0.91 / 0.96 | 0.98 / 0.98 | 0.75 / 0.82 | 0.89 / 0.89 | 0.83 / 0.84 |
| weights 2,1 (BM25 counts double) | 0.87 | 0.89 | 0.70 | 0.77 | 0.79 |
| depth 20 / 40 / 100 | 0.93 / 0.89 / 0.91 | 1.00 / 0.98 / 0.96 | 0.79 / 0.75 / 0.72 | 0.90 / 0.89 / 0.85 | 0.83 / 0.83 / 0.83 |
| without the `changes` sections (−1,142 chunks) | 0.91 | 0.96 | 0.74 | 0.88 | 0.82 |
| 1,024 dims (`embed --rebuild`) | 0.93 | 0.98 | 0.74 | 0.90 | 0.84 |

Everything that turns BM25 down helps the top 5 a little: a small k, a heavier vector weight, a
shallow depth. Turning it up clearly hurts (recall@10 0.77). The best case, rrf-k 10 against 60,
gains +0.07 [+0.00, +0.14] in recall@5, at the edge of what 45 questions can resolve. Dropping the
`changes` sections moves nothing beyond noise, and q19 loses its only hit.

**Storage** (`lab:quant`, `lab:mrl`: semantic search over scratch copies of the index):

| Index | Bytes/vector | Same top 10 | recall@10 | MRR | Vector index | star.db |
|---|---|---|---|---|---|---|
| float32 × 2,560 (today) | 10,240 | 1.000 | 0.88 | 0.85 | 80.3 MB | 104.5 MB |
| float32, `chunk_size=256` | 10,240 | 1.000 | 0.88 | 0.85 | 60.4 MB | 84.6 MB |
| int8 × 2,560, scaled per vector | 2,560 | 0.998 | 0.88 | 0.85 | 20.3 MB | 44.4 MB |
| int8 × 2,560, `'unit'` range | 2,560 | 0.973 | 0.88 | 0.86 | 20.3 MB | 44.4 MB |
| binary × 2,560 | 320 | 0.829 | 0.86 | 0.84 | 2.7 MB | 26.9 MB |
| binary → int8 rescore of the top 100 | 2,880 | 0.996 | 0.88 | 0.85 | 23.0 MB | 47.2 MB |
| MRL 1,024 | 4,096 | 0.880 | 0.85 | 0.84 | 32.3 MB | 56.4 MB |
| MRL 512 | 2,048 | 0.798 | 0.86 | 0.79 | 16.3 MB | 40.4 MB |
| MRL 256 | 1,024 | 0.676 | 0.84 | 0.80 | 8.2 MB | 32.4 MB |

- **Precision is cheap to cut; width is not.** int8 keeps 99.8% of float32's top 10 at a quarter of
  the size. MRL at 1,024 keeps 88% at 40% of the size. Byte for byte, int8 × 2,560 (2,560 bytes)
  keeps 0.998 where MRL 512 (2,048 bytes) keeps 0.798.
- **Truncation changes what a user sees before the eval notices.** At 1,024, 14% of a session's six
  Similar cards change. Scores inflate too: +0.013 on average, and a session's nearest card moves
  from 0.72 to 0.74 at the median. Any threshold, including the calibration the Similar tooltips
  quote, is specific to one width. The loss becomes measurable at 256: hybrid recall@10 −0.06
  [−0.12, −0.01].
- **`chunk_size` is free.** vec0 preallocates 8,192 slots for 5,767 vectors. Blocks of 256 instead
  of 1,024 save 20 MB, and the KNN is exact either way.

**The decision: keep `EMBED_DIMS` = 2,560, float32.**

1. There is nothing measurable to gain. 1,024 dims ties on the eval, and the 48 MB it saves buys
   nothing today: `star.db` ships over the LAN, and the KNN's 10 ms is hidden behind the 400 ms query
   embedding.
2. Truncation changes the retrieval users see, as above, and shifts every similarity score.
3. It would tie the container to the laptop again: compose would need `EMBED_DIMS`, or queries of
   the wrong width fall back to keyword search.
4. If size ever matters, int8 at full width is the better lever (4× smaller at 0.998), and
   `chunk_size=256` is free.

Fusion stays at k = 60, 1:1, depth 60. The pull towards the vectors is consistent across settings
but borderline. The set leans on paraphrases (25 of 45), which favours vectors, and note 02's worked
numbers (1/61, 2/61) assume k = 60. Session 12's eval adds a graph list and re-tests fusion.

> **Followed up 2026-09-20, and this time it was adopted** (`.planning/hostname-redaction` Session
> 3). The borderline reading above is what a deferred decision looks like when it is honest: the
> knob was left alone *and written down*, with a rule agreed in advance for when to revisit it —
> adopt only if recall@5's paired interval excludes 0 **and** neither recall@10 nor MRR regresses,
> on both `hybrid` and `hybrid+graph`. Re-measured on the settled corpus, `--rrf-k 10 --weights 1,3`
> together clears every leg (hybrid recall@5 +0.13 [+0.05, +0.22]; hybrid+graph +0.09 [+0.01,
> +0.17]) while each knob *alone* fails it — `--rrf-k 10` leaves hybrid+graph's recall@5 at
> [−0.04, +0.06] and `--weights 1,3` at [−0.07, +0.12]. `RRF_K` and `DEFAULT_WEIGHTS` in
> `src/lib/search.ts` now ship at 10 and 1:3, and `scripts/eval-retrieval.ts` imports them, so a
> plain `npm run eval` measures what `/search` runs. The table above reproduces with
> `--rrf-k 60 --weights 1,1`.

### A second runtime: the same model on the laptop (2026-09-29)

Wanda is reachable only on the VPN, so an offline `npm run sync` used to leave new chunks without
vectors. The fallback, `npm run embed -- --local`, embeds them with the same model served by LM
Studio: the official `Qwen/Qwen3-Embedding-4B-GGUF` at Q8_0. `sync-data.sh` step 4 runs it when
Wanda doesn't answer. The box still embeds every *query* with Wanda, so a local vector is only useful
if it can stand in for Wanda's: a query from one runtime is scored against documents from the other.

There are three ways the two could differ:

- **Weights.** Q8_0 stores each block of 32 weights as int8 with one fp16 scale, while Wanda serves
  the model at full precision. This quantises the *model*, not the stored vectors as above: rounding
  noise spread through 36 layers.
- **Pooling.** Qwen3-Embedding's vector is the last token's hidden state, and that token must be
  `<|endoftext|>`. The GGUF's own header says so (`qwen3.pooling_type = 3`, which means last, and
  `tokenizer.ggml.add_eos_token = true`), and llama.cpp reads it. Mean pooling or a missing EOS would
  make it a different function, not a noisier one.
- **The text.** `queryText` adds the instruct prefix before the request, so both runtimes see the
  same string.

It has to be a GGUF. The MLX build (`mlx-community/Qwen3-Embedding-4B-mxfp8`) is the same model, but
LM Studio's MLX engine only runs chat models (`"domains": ["llm"]`), and only a GGUF can be switched
to "Text Embedding".

**The rule, fixed before the first run** (`npm run lab:embed-parity`):

- **Gate A: is it the same function?** On a stratified sample of 300 chunks plus the 20 longest, the
  median cos(local, Wanda) for the same text must be at least 0.99, and the longest chunks must embed
  without an error. Rounding noise stays well above that line; a pooling or tokenisation mistake
  lands far below it. If Gate A fails, stop there.
- **Gate B: does retrieval notice?** On a scratch copy, swap *every* stored vector for its local
  twin (`--all --write`), then run the eval with Wanda's cached question vectors. That is the box's
  situation at 100% local vectors, against the few percent an offline sync makes. It passes when, for
  `semantic` and `hybrid`, no paired 95% interval for recall@5, recall@10 or MRR lies entirely below 0.
- If Q8_0 fails either gate, re-measure the F16 build (8 GB) with `--model`. If that fails too, the
  gap isn't quantisation, and the fallback is not wired.

**Results (2026-09-29).** `text-embedding-qwen3-embedding-4b` (the Q8_0 GGUF, in LM Studio's
llama.cpp runtime, loaded with `-c 8192`) was measured against the 6,458 Wanda vectors in `star.db`.

- **Gate A passes, by a wide margin.**
  - Over all 6,458 chunks, cos(local, Wanda) has median 0.9997, p1 0.9995 and min 0.9971 (one
    short session card). Every section's median is 0.9997.
  - That puts 1 − cos at about 3×10⁻⁴, half the drift Wanda shows against itself between runs (up
    to 6×10⁻⁴, which is why `data/kg-embed-cache.sqlite` exists).
  - The 20 longest chunks (749 est. tokens) embed without error.
  - The question vectors agree as closely (median 0.9997, min 0.9995). A local query keeps 0.998 of
    a Wanda query's top 10.
- **Gate B passes, at the edge.** With every vector swapped for its local twin, the index keeps
  0.987 of Wanda's top 10: between the two int8 rows above. The eval
  (`eval/results/2026-09-29-local-embed-{base,swap}.json`):

  | System | recall@5 | recall@10 | MRR |
  |---|---|---|---|
  | `semantic` | · [+0.00, +0.00] | · [+0.00, +0.00] | · [+0.00, +0.00] |
  | `hybrid` | −0.01 [−0.02, +0.00] | · [+0.00, +0.00] | −0.01 [−0.03, +0.00] |

  - Semantic doesn't change on a single question.
  - Hybrid changes on two, each by one step. On q02, one of three answers slips from the top 5 to
    the top 10. On q40, the first answer drops from #1 to #2, a near tie between two project cards.
    Semantic's item order for q40's top four is unchanged, but a few chunks beneath it swapped
    places, and at RRF k = 10 with vectors weighted 3, that is enough to reorder a near tie.
    (`hybrid+graph` gains on one question and loses a rank on three.)
  - Both hybrid intervals touch 0 from below. When one question moves and every other difference is
    exactly 0, about 36% of the 2,000 resamples miss that question, which pins the upper bound at 0.
  - So this set can't tell the two indexes apart, and the direction is slightly down. That is an
    honest boundary, not "no difference".
- **Speed.** About 3.6 chunks/s, or ~1,040 est. tokens/s, in requests of 32 sent one at a time. The
  281 chunks tonight's offline sync left took 74 s. The whole corpus would take ~31 min; Wanda does
  it in ~2.

**Fallback, then heal.** A local vector is a stand-in, not a replacement. `chunks.embed_model` tags it
`local:<key>` while `meta.embed_model` stays `qwen3-embedding-4b`, and the next sync that reaches
Wanda re-embeds exactly those chunks. That is what makes the edge result above acceptable: Gate B
measured 100% local vectors, while a real offline sync makes a few percent (281 of 6,739 tonight)
until Wanda answers again. The index goes back to one runtime, and the eval keeps measuring what
ships.

## Predict

Answer these before running anything.

1. Which system wins recall@10: the old `keyword-doc`, `keyword-chunk`, `semantic` or `hybrid`? By
   how much does the winner beat the old search? Does hybrid beat semantic?
2. Binary quantisation keeps 320 of 10,240 bytes (one bit per dimension). What share of float32's
   10 nearest chunks will it still return? What about after rescoring its top 100 with the exact
   vectors?
3. At roughly the same bytes, which loses more: int8 at the full 2,560 dims (2,560 bytes), or
   float32 truncated to 512 dims (2,048 bytes)?

## Try

1. **Turn k.** Run `npm run eval -- --rrf-k 10 --no-save --compare eval/results/2026-09-18.json`,
   then the same with `--rrf-k 200`.
   - Which questions move? The per-question list at the bottom shows them.
   - Is recall@5's interval clear of 0 in either run?
   - Then run `npm run search -- "how do people log in to NexusOS"` with and without `--rrf-k 10`.
     Where does session 316 land? Explain it from 1/(k + 1).
2. **Weights.** Run the eval with `--weights 2,1` (BM25 counts double), then `--weights 1,3`.
   - Which one drops recall@10 to 0.77?
   - In which wording row of the tag table does it hurt most, and why?
3. **Drop a section, on a scratch copy only.** Never test `EMBED_SECTIONS` on `data/star.db`: it
   deletes vectors.

   ```bash
   S=$(mktemp -d)
   sqlite3 data/star.db ".backup $S/star.db"
   STAR_DB_PATH=$S/star.db EMBED_SECTIONS=card,summary,decisions,next npm run embed   # 1,142 removed, "Nothing to embed."
   STAR_DB_PATH=$S/star.db npm run eval -- --no-save --compare eval/results/2026-09-18.json
   ```

   Does anything improve without the file lists? Which question loses its answer, and what did the
   `changes` chunk give it?
4. **Matryoshka at 256.** Read the 256 row of `npm run lab:mrl`, then measure it end to end on a
   fresh copy:

   ```bash
   STAR_DB_PATH=$S/star.db EMBED_DIMS=256 npm run embed -- --rebuild   # keeps and truncates every vector: no network
   STAR_DB_PATH=$S/star.db npm run eval -- --no-save --compare eval/results/2026-09-18.json
   ```

   - Semantic loses recall@5, and hybrid loses recall@10. Why does fusion cushion the loss at the
     top of the list?
   - Now add `64` to `WIDTHS` in `scripts/lab/mrl-truncation.ts`. Where does it break?
5. **Precision.** Run `npm run lab:quant` and compare the two int8 rows.
   - Compute by hand what `'unit'` scaling makes of a component of 0.013, the median |x|, then what
     per-vector scaling makes of it.
   - Edit `RESCORE_DEPTHS` to `[10, 20]`. How few binary candidates can the rescore get by with?
6. **A second runtime.** Load the GGUF (`lms load <key> -c 8192 -y`, where `lms ls` shows the key)
   and run `npm run lab:embed-parity`.
   - Which section agrees least with Wanda? Are its chunks the long ones or the short ones?
   - Predict the "local query" row before you read it. A question is one sentence: does a small
     change in its vector matter more or less than the same change in a 700-token chunk's vector?
   - Then take it end to end on a scratch copy, with every vector local:

     ```bash
     S=$(mktemp -d)
     npm run lab:embed-parity -- --all --write $S/local.db
     STAR_DB_PATH=$S/local.db npm run eval -- --no-save --compare eval/results/2026-09-29-local-embed-base.json
     ```

## Quiz

1. For the same system, hit@10 is 0.96 but recall@10 is 0.88. What does the gap tell you?
   <details><summary>Answer</summary>Nearly every question gets at least one of its answers into
   the top 10, but several multi-answer questions find only some of theirs. Hybrid finds 5 of q17's
   7 items (the Exchange email work) and 2 of q37's 5 (the workshop software). hit@k credits the
   first answer; recall@k needs them all.</details>
2. Why does the eval score whole items (sessions, projects, docs) rather than chunks?
   <details><summary>Answer</summary>The UI and the copilot show items, so an item is what a hit
   means to a person. Chunk boundaries also move whenever chunking changes (`MAX_CHUNK_CHARS`,
   `EMBED_SECTIONS`, a longer summary), while an item-level set survives a re-index. And
   `keyword-doc` has no chunks at all, so an item is the only unit all four systems share.</details>
3. Hybrid's MRR is 0.83 and semantic's 0.85, and the paired interval is [−0.11, +0.06]. Is semantic
   better?
   <details><summary>Answer</summary>Not on this evidence. The interval crosses 0: resampling the
   same 45 questions flips the sign often, and one question moves the mean by about 0.02. Hybrid
   ranks the first answer higher on 5 questions, lower on 7 and the same on 33. Telling them apart
   takes more questions, or a difference big enough to clear the noise, as hybrid's +0.41 over
   `keyword-doc` does.</details>
4. Why does int8 with the `'unit'` range keep less of the top 10 (0.973) than int8 scaled per
   vector (0.998), at the same 2,560 bytes?
   <details><summary>Answer</summary>`'unit'` assumes components span [−1, 1], but a unit vector
   spread over 2,560 dimensions has components of about ±0.01–0.13. Mapped onto ±127, a typical
   component lands on ±1 or ±2 and the largest near ±10, about 4.4 bits of the 8. Scaling each vector by
   127 / its own largest |component| puts that component at ±127, so every step of the int8 range
   carries signal. The rounding error relative to the values drops, and fewer neighbours
   swap.</details>
5. Binary alone keeps 83% of float32's top 10, but "binary → float32 (100)" keeps 99.8%. What does
   the rescore do, and what does it cost?
   <details><summary>Answer</summary>Hamming distance on sign bits is a rough ordering, but its top
   100 almost always contains the true top 10. Recomputing the exact cosine for those 100 candidates
   and re-sorting recovers the order. The cost is that the exact vectors must be stored too, so
   binary + float32 saves no space (83 MB) and only buys speed. Binary + int8 (23 MB) keeps 0.996 at
   under a third of today's size.</details>
6. 1,024 dims tied 2,560 on the eval. Why was `EMBED_DIMS` kept at 2,560?
   <details><summary>Answer</summary>A tie means nothing gained, not nothing lost. At the chunk
   level 12% of the top 10 changes, and 14% of the Similar block's neighbours change. Every score
   shifts, which breaks the calibration the tooltips quote. The container would also need
   `EMBED_DIMS` kept in step, or its queries fail over to keyword search. The 48 MB saved doesn't
   matter at today's size, and if it ever does, int8 saves more at almost no loss.</details>
7. The MLX build of Qwen3-Embedding-4B has the same weights as the GGUF. Why couldn't LM Studio use
   it as the embedder?
   <details><summary>Answer</summary>The limit is the engine, not the weights. Embedding means
   running the network once and pooling a hidden state (here the last token's) instead of sampling
   the next token. LM Studio implements that only in its llama.cpp engine, which reads GGUF; its MLX
   engine declares `"domains": ["llm"]` and only generates. The "Domain Type" override that turns a
   model into a text-embedding model exists only for GGUF, so the MLX download loads as a chat model.
   Serving it would take a runtime of its own, such as a small mlx-lm server that does the
   last-token pooling itself.</details>
8. Gate B says the eval can't tell an all-local index from Wanda's. Why does the fallback still tag
   its vectors and hand them back to Wanda at the next sync?
   <details><summary>Answer</summary>"Can't tell apart with 45 questions" is not "the same": an
   interval that doesn't sit below zero is the absence of evidence of a loss, at this set's
   resolution. Healing costs Wanda a few seconds per offline sync, and it keeps three things true.
   The index that ships stays one runtime, so the eval keeps measuring what users get. A later
   change to either side (a new GGUF, a llama.cpp update, another precision on Wanda) can't drift
   the mix unnoticed. And `meta.embed_model` stays an honest description of every vector in the
   table.</details>

## Read

- **BEIR** (Thakur et al., 2021), <https://arxiv.org/abs/2104.08663>, and **MTEB** (Muennighoff et
  al., 2022), <https://arxiv.org/abs/2210.07316>. How retrieval is benchmarked at scale
  (nDCG@10, recall@100, many domains) and why BM25 stays a strong baseline dense models don't always
  beat. That is why Star's eval keeps keyword baselines and paraphrase questions side by side.
- **Matryoshka Representation Learning** (Kusupati et al., 2022), <https://arxiv.org/abs/2205.13147>.
  The training trick that makes a prefix an embedding, and the accuracy-against-width curves to set
  beside `lab:mrl`'s.
- **sqlite-vec guides**: [Binary quantization](https://alexgarcia.xyz/sqlite-vec/guides/binary-quant.html)
  and [Scalar quantization](https://alexgarcia.xyz/sqlite-vec/guides/scalar-quant.html). The exact
  functions `lab:quant` uses (`vec_quantize_binary`, `vec_quantize_int8`, `bit[N]`, `int8[N]`) and
  the coarse-then-rescore query shape. Hugging Face's [Binary and Scalar Embedding
  Quantization](https://huggingface.co/blog/embedding-quantization) (2024) measures the same
  trade-offs on MTEB; compare their retention numbers with ours.

## Walk me through it

Paste this into a fresh Claude session:

> I'm learning retrieval evaluation and vector quantisation. Read
> `docs/lab/05-eval-and-quantization.md` and the files it points to: `eval/questions.jsonl` (and
> `eval/questions.example.jsonl` for the format), `scripts/lib/eval-set.ts` (`loadQuestionSet`,
> `questionVectors`, `scoreRanking`), `scripts/eval-retrieval.ts` (the four systems, the two scopes,
> `bootstrap`, `compare`), `scripts/lab/quantization.ts`, `scripts/lab/mrl-truncation.ts`,
> `scripts/lib/vec-lab.ts`, `truncateAndNormalise` in `src/lib/llm/embed.ts`,
> `scripts/lab/embed-parity.ts`, `getLocalEmbedConfig` in `src/lib/llm/config.ts`, and the `--local`
> path in `scripts/embed.ts`. Walk me through it one concept at a time: how the question set and its
> expected items were built; hit@k, recall@k and MRR; why there is a sessions-only scope; the paired
> bootstrap interval; why RRF let a lone VEC #1 lose on q10; int8 scaling per vector against
> `'unit'`; binary quantisation and rescoring; Matryoshka truncation; why `EMBED_DIMS` stayed at
> 2,560; and the second runtime: model quantisation against vector quantisation, last-token pooling
> and the EOS token, the two pre-registered gates, and why the local vectors are healed. Ask me to
> predict before you reveal, show the exact code, and quiz me at the end. Don't change any files.
