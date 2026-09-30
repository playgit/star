# Star learning lab

Star is also a hands-on course. While it grows semantic search, an embedding atlas, a knowledge
graph and a fine-tuned model, every technique arrives with three things: the feature itself, a
runnable experiment under `scripts/lab/` (later also `lab/lora/`), and a note in this folder. The
note explains how the technique is built *in this repo* and gives you a way to test yourself on it.
Where a technique can be measured, it is: the eval set (Session 5) turns "feels better" into
recall and MRR numbers.

The build plan is `.planning/embeddings-graph-lora/PLAN.md`. Each note names the session that
wrote it. [The arc](#the-arc-what-each-technique-cost-and-what-it-bought) is the closing chapter:
every technique side by side, what it cost and what the measurements say it bought.

## Notes

| # | Note | Technique | Written in | Status |
|---|---|---|---|---|
| 01 | [Embeddings and chunking](01-embeddings-and-chunking.md) | vectors, cosine, instruct prefix, Matryoshka, sqlite-vec; context headers, card chunks, hash reconcile | Sessions 1–2 | ✓ |
| 02 | [Hybrid search and RRF](02-hybrid-search-and-rrf.md) | BM25 + KNN, reciprocal-rank fusion, chunk → parent grouping, provenance, degradation; similar items (card vs centroid), the copilot's retrieval | Sessions 3–4 | ✓ |
| 03 | [The atlas](03-atlas.md) | dimensionality reduction, UMAP and what it keeps, seeding, k-means++, clustering in 2D vs 2,560-d, LLM cluster labels, map colouring | Session 6 | ✓ |
| 05 | [Eval and quantisation](05-eval-and-quantization.md) | the eval set; hit@k, recall@k, MRR; paired bootstrap intervals; int8 and binary vectors, rescoring, Matryoshka truncation; the `EMBED_DIMS` decision; a second runtime for the same model (a Q8_0 GGUF in LM Studio against Wanda), pooling metadata, and a pre-registered gate for the offline fallback | Session 5; the fallback 2026-09-29 | ✓ |
| 06 | [Knowledge graphs](06-knowledge-graphs.md) | nodes, edges, provenance, closed vocabulary, canonical keys, deterministic edges; LLM extraction with structured output, quote verification and drop rates; reading the graph: force layouts, what the marks encode, level of detail, server-rendered hover cards | Sessions 7, 8, 11 | ✓ |
| 07 | [Entity resolution](07-entity-resolution.md) | seeds and canonical keys, union-find, the tech-map's variants vs members, blocking, embedding merges with a lexical and a co-occurrence guard, thresholds and what they trade, judging precision | Session 9 | ✓ |
| 08 | [GraphRAG](08-graphrag.md) | 1-hop entity expansion from search hits, evidence-backed graph tools for the copilot, item-level RRF, why naive fusion hurts retrieval | Session 12 | ✓ |
| 09 | [LoRA](09-lora.md) | rank decomposition and the parameter count, paraphrase augmentation, RAFT contexts and `--raft-p`, the whole-session holdout, tool fidelity; the training config line by line, the val-loss curve, the four-arm eval and its LLM judge; fusing, the LM Studio export, and the copilot feel test | Sessions 13–15 | ✓ |
| 10 | [Redaction](10-redaction.md) | suppression vs redaction vs pseudonymisation, deny-list vs allow-list and who pays for each mistake, the last label of a dotted token as the discriminator, pass ordering and idempotence; write-path seams, the pre-push guard, and the derived-data invalidation cascade (`text_hash` → vectors → UMAP → `kg_raw`) | `.planning/hostname-redaction` Sessions 2–3 | ✓ |
| 11 | [Name redaction](11-name-redaction.md) | a deny-list built by a five-net survey plus human approval, not a shape rule; the candidate detector as a warning (`people_unclassified`) against the listed-name block; grammar-aware pseudonymisation (a role per person, first and later mentions, slugs, case-sensitive handles, word-names); free-page residue and proving a file clean with a byte-grep and `dbstat`; a git history rewrite and what it cannot recall | `.planning/name-redaction` Sessions 1–6 | ✓ |

There is no note 04: Session 4 extends note 02, and Sessions 10, 11, 14 and 15 add to the notes
they build on. Notes 10 and 11 come from two later roadmaps (`.planning/hostname-redaction`,
`.planning/name-redaction`) rather than from the fifteen-session one. Every note carries all six template sections (audited in Session 15: 8
notes, 8 Quiz sections with every answer folded, 8 Walk-me-through prompts naming only files that
exist; note 10 follows the same template).
**The arc** below is Session 15's closing chapter — the comparison across every technique, what
each one cost and what it bought.

## The arc: what each technique cost, and what it bought

*Written in Session 15, the last of the roadmap. Every number here is from a file in the repo —
`eval/results/*.json`, `lab/lora/results/*.md`, `meta` and `dbstat` in `data/star.db` — not from
memory.*

Star started with one retrieval system: FTS5 BM25 over whole sessions. Fifteen sessions later it
has five more. This is the tape.

### Retrieval, measured

All five rows are the same 45 hand-validated questions (`eval/questions.jsonl`, sha `4bdb7251e2`),
k = 10, over the same 5,767-chunk index, **fused at RRF k = 60 with equal weights — the default as
it stood in Session 15**. Reproduce them with `npm run eval -- --rrf-k 60 --weights 1,1`; the table
after this one is today's shipped engine.

| system | hit@5 | hit@10 | recall@5 | recall@10 | MRR | ms/query | note |
|---|---|---|---|---|---|---|---|
| `keyword-doc` — BM25 over whole sessions (the v1 search) | 0.51 | 0.56 | 0.37 | 0.44 | 0.415 | 4.7 | the baseline everything is measured against |
| `keyword-chunk` — the same BM25, over chunks | 0.80 | 0.84 | 0.59 | 0.70 | 0.585 | 6.5 | **chunking alone**, no vectors: +0.26 recall@10 |
| `semantic` — KNN over 2,560-d vectors | **0.96** | 0.96 | **0.82** | 0.88 | **0.854** | 18.5 | 01 |
| `hybrid` — BM25 + KNN fused with RRF (k=60) | 0.89 | **0.96** | 0.72 | **0.878** | 0.825 | 24.1 | what `/search` and the copilot use |
| `hybrid+graph` — hybrid RRF'd with 1-hop graph expansion | 0.82 | 0.89 | 0.64 | 0.75 | 0.587 | 25.7 | **worse.** Off by default (08) |

Two readings that matter more than the ranking:

- **Chunking was the single biggest win, and it is free.** `keyword-doc` → `keyword-chunk` is
  +0.26 recall@10 and +0.17 MRR with the *same* retrieval algorithm, no model, no vectors, no new
  dependency — just stop making a 4,000-word session compete as one document, and put a context
  header on each piece. Everything downstream (vectors, the atlas, the graph's mentions, RAFT
  contexts) is built on those chunks. If you only ever do one thing from this lab, do that one.
- **Hybrid is not measurably better than semantic alone on this set.** The paired bootstrap says
  so: recall@10 +0.003 (95% CI −0.046 … +0.056), MRR −0.029 (−0.113 … +0.057), 5 questions better,
  7 worse, 33 identical. Hybrid stays the default anyway, for a reason the eval set cannot score —
  it is the arm that still works when Wanda is unreachable, and the arm that finds an exact
  identifier (`vec_chunks`, `ENOBUFS`, a commit hash) that no embedding places well. "Not
  measurably better, and strictly more robust" is a real reason to ship something, as long as you
  say it out loud rather than claiming a win the numbers don't show.

#### Re-measured 2026-09-20, after redaction — and the fusion knob finally turned

`.planning/hostname-redaction` Session 3 re-ran the same 45 questions on the settled corpus: 5,985
chunks, because redaction re-embedded 329 of them and Star's own 29 session logs entered the index.
It also spent the decision Session 5 had deferred and Session 12 never re-tested. `RRF_K` is now
**10** and `DEFAULT_WEIGHTS` **bm25 1 : vec 3** (`src/lib/search.ts`), and
`scripts/eval-retrieval.ts` imports both, so `npm run eval` with no flags is this table:

| system | hit@5 | hit@10 | recall@5 | recall@10 | MRR | ms/query |
|---|---|---|---|---|---|---|
| `keyword-doc` | 0.53 | 0.56 | 0.37 | 0.43 | 0.415 | 4.9 |
| `keyword-chunk` | 0.78 | 0.84 | 0.59 | 0.69 | 0.583 | 6.8 |
| `semantic` | 0.96 | 0.96 | 0.82 | 0.88 | **0.854** | 17.2 |
| `hybrid` — **shipped**, k = 10, weights 1:3 | **0.96** | **0.98** | **0.82** | **0.90** | 0.845 | 23.1 |
| `hybrid+graph` | 0.91 | 0.96 | 0.73 | 0.85 | 0.657 | 25.7 |

**The rule was fixed before the measurement**, which is the only reason the result can be trusted:
adopt only if recall@5's paired interval excludes 0 *and* neither recall@10 nor MRR regresses, on
`hybrid` **and** `hybrid+graph`. Against the same corpus at k = 60 / 1:1:

| change | hybrid recall@5 | hybrid+graph recall@5 | verdict |
|---|---|---|---|
| `--rrf-k 10` alone | +0.11 [+0.04, +0.18] | · [−0.04, +0.06] | **fails** — one leg can't tell |
| `--weights 1,3` alone | +0.10 [+0.04, +0.17] | +0.02 [−0.07, +0.12] | **fails** — same leg |
| **both together** | **+0.13 [+0.05, +0.22]** | **+0.09 [+0.01, +0.17]** | **adopt** (recall@10 +0.02 / +0.14, MRR +0.02 / +0.09) |

Three things worth taking from that. **A pre-agreed rule turns a tempting number into a decision**:
each knob on its own produces a headline as good as the pair's on `hybrid`, and the rule is what
refuses it. **The two knobs do the same thing from different ends** — k = 10 sharpens the top of
each list, the 1:3 weight tilts the fusion toward the leg that was already carrying it — and
neither alone lifts the one system with a noisy third list. And **the gap to `semantic` is still
not a win**: hybrid's recall@10 edge is +0.022, 95% CI [0.000, +0.056], an interval that *touches*
zero. The honest sentence above is unchanged — hybrid ships because it degrades gracefully and
finds exact identifiers, not because 45 questions can separate it.

Redaction itself moved retrieval by almost nothing, which was the hoped-for answer: hybrid
recall@5 −0.03 [−0.07, +0.00], recall@10 · [−0.02, +0.01], MRR · [−0.01, +0.00]. That delta covers
both halves of this roadmap: Session 2 re-embedded the **329** chunks whose text the rule changed,
and Session 3 added Star's own **155** chunks (29 sessions, 1 project), taking the index 5,767 →
5,985. The two questions that name the GPU server by hostname — q04 (*"the 25
GbE link on wanda-gpu-2"*) and q34 (*"the wanda GPU server"*) — did not move at all: rr 1.00 and
recall@10 1.00 before and after, because both use the **bare label**, which PLAN §3 deliberately
left alone. A rule that had redacted bare labels too would have cost exactly those questions.

#### Re-measured 2026-09-25, after name redaction

`.planning/name-redaction` fixed its rule before the change: pass if no paired interval for
`hybrid` or `hybrid+graph` (recall@5, recall@10, MRR) lies entirely below 0. The baseline was taken
on the pre-backfill snapshot, so new sessions landing during the work couldn't blur it. The backfill
re-embedded 152 chunks and re-extracted 80 sessions' graph rows, and 6 sessions arrived in between
(6,430 → 6,461 chunks). The fusion defaults were unchanged.

| system | recall@5 | recall@10 | MRR |
|---|---|---|---|
| `hybrid` — shipped | · [+0.00, +0.00] | · [+0.00, +0.00] | · [+0.00, +0.00] |
| `hybrid+graph` | · [+0.00, +0.00] | · [+0.00, +0.00] | −0.01 [−0.03, +0.00] |

**Hybrid moved on no question at all.** `hybrid+graph`'s MRR is one question, whose first expected
item slipped from rank 1 to 2. Neither of its leading items was a re-extracted session: the graph
is re-resolved whole on every build, and the graph arm shifts with any change in its edges. So the
rule passes. As with hostname redaction, the honest answer is "no measurable difference", and for
the same reason: the rule rewrites a few identifying tokens in
passages whose subject is untouched, and none of the 45 questions names a person (note 11).

### Generation, measured

The same 45 questions again, this time as *answers* rather than rankings, scored 0–2 by
`qwen3.8-27b` against a reference built from `star.db` (`lab/lora/results/results-2026-09-20.md`):

| arm | judge (0–2) | halluc. link rate | tool parse | median s |
|---|---|---|---|---|
| `base-closed` — Qwen3-4B, no retrieval | 0.089 | 51% | 0% | 2.4 |
| `lora-closed` — + LoRA adapter, no retrieval | 0.044 | 9% | 100% | 0.9 |
| `base-rag` — Qwen3-4B + the hybrid search above | **0.733** | 9% | 0% | 4.1 |
| `lora-rag` — + LoRA adapter + the same retrieval | 0.689 | 2% | 55% | 1.6 |

**Retrieval is worth ~8× the judge score; fine-tuning is worth none of it.** Closed-book tuning
scored *below* the untouched base model, because tuning converts honest refusals into fluent
confabulations and the judge scores a confident wrong answer 0 where it scores "I don't know" 1.
What the adapter did buy is format: tool-call fidelity 0% → 100%, hallucinated links 51% → 9%, and
answers three times faster and a fifth as long. That is a real thing to have bought — it is just
not knowledge, and it is exactly what Ovadia et al. predicted.

And then the feel test (note 09, *Shipping it*) took even the format win back: inside the copilot's
multi-turn tool loop, the tuned model called the same tool five times in a row and printed a raw
`<tool_call>` block as its answer on 3 of 5 questions, where the untuned base answered all five.
A single-turn dataset teaches reaching for tools and never teaches stopping. `config/portfolio.json`
still points the copilot at Wanda's 27B.

### The bill

What each layer actually cost, on this laptop, for this corpus (1,128 sessions, 114 projects,
44 knowledge docs at the time of writing; 1,158 / 115 / 44 since Star indexed itself on
2026-09-20). "DB" is that layer's share of `data/star.db`, measured with `dbstat`.

| layer | build cost | recurring cost | DB | new deps | what it bought |
|---|---|---|---|---|---|
| **Chunking** (01) | an afternoon | ~0 (hash reconcile: an unchanged corpus sends nothing) | 12.2 MB (`chunks` + `chunks_fts`) | — | +0.26 recall@10 on keyword search alone |
| **Embeddings** (01) | ~2 min for the full corpus, 5,825 chunks through Wanda | one request per changed chunk | **80.5 MB** (vec0, 2,560-d float32) | `sqlite-vec` | +0.18 recall@10 over chunked BM25; similar-items; the atlas; the graph's merge step |
| **Hybrid search + RRF** (02) | a day | +6 ms/query | 0 | — | robustness, exact identifiers, and a keyword fallback that never 500s |
| **The eval** (05) | 45 questions written and validated by hand | 0 (question vectors cached) | 0 | — | the only reason any number on this page exists |
| **The atlas** (03) | ~4 s + one LLM naming pass per rebuild | rebuilt only when vectors changed | 0.1 MB | `umap-js` | one page that shows the shape of six years of work |
| **The graph** (06–08) | **131 min** of Wanda for 1,128 extractions + 85 s for the first resolve | new sessions only; resolve is 2.5 s offline after | 10.2 MB (`kg_*`, of which `kg_raw` is 4.5 MB) | `d3-force` | `/graph`, three copilot tools, evidence-backed answers to "how is X connected to Y" — and **−0.13 recall@10** when naively fused into ranking |
| **LoRA** (09) | 52 min dataset (1,202 Wanda calls, 1.65 M tokens) + **125 min** training + ~1 min fuse | retraining, whenever the corpus moves | 0 | a whole separate Python project: `uv`, CPython 3.12, `mlx`, `mlx-lm` — plus 7.5 GB per fused model on disk | tool-call format and terseness, no knowledge, and a model that is now unshipped |
| **Redaction** (10) | a day for the rule + a day to wire and backfill | ~0 — it is in the write path, so `npm run ingest` is the sweep; the guard is 1.2 s | 0 | — | the corpus can be shown to anyone: 1,496 leaks → 0, a pre-push gate that exits 1, and Star's own 29 logs finally in the index |
| **Name redaction** (11) | ~37 min of Wanda for the survey, a human reading 2,463 candidates, two approval gates, a ~26 min backfill (20 of it re-extracting 80 sessions), and a git history rewrite | ~4 s per sync for the report and the guard; a new name needs triage | 0 (and the `VACUUM` removed 246 free pages) | — | 427 listed-name leaks → 0 on every surface, including the file's bytes, the box, the knowledge history and a recreated public repo; a warning for the next unknown name |

`data/star.db` went from 12 MB to 119 MB across the roadmap, and **80 of those megabytes are one
table** (65.7 MB today: the redaction rebuild set vec0's `chunk_size` to 256, which cost nothing
and returned ~15 MB of preallocation): vec0 preallocates 1,024 vector slots per partition, at 2,560 dims that is ~10 MB a block,
and eight blocks are allocated for 5,825 vectors. `npm run lab:quant` shows int8 would hold 99.8%
of the float top-10 at a quarter of that; `lab:mrl` shows 1,024 dims would hold most of it too.
Neither was adopted, because 119 MB rsyncs to the devserver in seconds and accuracy that is free
is worth more than disk that is cheap. That is the trade — not a fact, a choice, and the labs are
there so it can be re-made when the corpus is 10× bigger.

### Five surprises

1. **Chunking beat embeddings.** The largest single jump in the whole roadmap came from splitting
   documents, not from adding a model (row 1 → row 2 above).
2. **Hybrid's win is a robustness win, not a ranking win.** The bootstrap interval crosses zero
   against pure semantic search. Nobody who ships "hybrid search" says this out loud. *(Still true
   after the 2026-09-20 re-tune: better-fused hybrid closes the recall@5 gap and edges recall@10 by
   +0.022, but at 95% CI [0.000, +0.056] the interval still touches zero. Tuning fusion moved the
   number and not the verdict.)*
3. **Graph context makes ranked retrieval worse.** Equal-weight RRF between a good ranked list and
   a topically-related candidate list dilutes the good list. The graph is genuinely valuable — for
   *connection* questions, answered by tools with evidence — and genuinely harmful as a naive
   retrieval fusion, and those two facts live comfortably together (note 08).
4. **Fine-tuning made a model that hallucinates less and is trusted less.** Halving the
   hallucinated-link rate while *lowering* the judge score is only a paradox if you think a
   well-formed link is the thing being measured. `/projects/sqlite-vec` is beautifully formatted
   and does not exist.
5. **The eval caught none of the worst failure.** Four arms, 45 questions, six metrics — and the
   thing that actually made the tuned model unshippable (it never stops calling tools) only showed
   up when five questions were asked through the real copilot. Offline evals measure the shape of
   the harness you built them in.

### Open questions, and the next experiments

Each of these is a session's worth of work, and each has a lab script or a knob already in place.

- **Train on `data/plain` and re-run the four arms.** The RAFT-vs-plain ablation is why three
  dataset variants exist, and Session 14 could not separate "RAFT didn't help" from "RAFT helped
  and 45 questions can't see it". `uv run mlx_lm.lora -c` with `data: data/plain`, ~2 h.
- **A multi-turn tool dataset.** The single concrete fix for the failure above: training lines that
  contain a tool *result* and the synthesis after it, not just the call. `make_dataset.py`'s tool
  examples already know the schemas; they stop one message too early.
- ~~**Weight the RRF legs.**~~ **Done, 2026-09-20** (see *Re-measured* above). It was two commands,
  and the answer was the one the note feared: BM25 earns its place in the *fallback*, not in the
  ranking. Shipped at 1:3 with k = 10. What is still open is the question underneath it — whether a
  set of 45 paraphrase-heavy questions can tell a fusion win from a vector win at all.
- **A bigger eval set.** Every "no measurable difference" on this page is a statement about 45
  questions. 150 would move several of them, and `scripts/eval-retrieval.ts` needs no changes —
  only more hand-validated rows, which is the expensive part and the whole point.
- **Graph-aware fusion that isn't naive.** Note 08's result kills equal-weight RRF, not the idea.
  Weighting the graph list below the ranked list, or using it only to *re-rank* the top 10 rather
  than to contribute candidates, are both an afternoon and both testable with the same eval.
- **int8 or 1,024-d vectors when the corpus is 10× bigger.** `lab:quant` and `lab:mrl` already
  print the exact recall cost on a scratch copy; the decision is a `STAR_DB_PATH` away.

### Walk me through everything

The whole-course review prompt. Paste into a fresh Claude session in this repo:

> "I'm reviewing everything I built in the Star learning lab: chunking and embeddings, hybrid
> search with RRF, the UMAP atlas, retrieval evaluation, a knowledge graph with LLM extraction and
> entity resolution, GraphRAG, and a LoRA fine-tune. Read `docs/lab/README.md` (especially 'The
> arc') and then all eight notes, `01` through `09`, plus the files they point to. Teach it back to
> me as one connected story, in build order, one technique at a time: what problem it solved, how
> it is built in this repo (show me the exact code), what it cost and what the measurements say it
> bought. At each step ask me to predict the result before you show me the number, and hold me to
> the places where the honest answer is 'no measurable difference' — there are three of them. End
> with the five surprises in `docs/lab/README.md`: make me explain each one in my own words, and
> tell me where I'm wrong. Don't change any files."


## Lab commands

```bash
npm run lab:cosine   # embed 6 sentences; cosine matrix by hand vs sqlite-vec; raw vs instruct query
npm run lab:chunks   # what chunking makes of the whole corpus: counts, splits, lengths, storage
npm run search -- "query" [--mode hybrid|keyword|semantic] [--kind K] [--project slug] [--rrf-k K]
                     # the /search engine in a terminal: each hit's BM25 rank, vector rank, similarity, RRF score
npm run search -- --similar ID [--kind K] [--strategy card|centroid]   # nearest items to one item (DB only)
npm run eval [-- --rrf-k K --weights 1,1 --depth N --compare eval/results/<file>.json]
                     # the 45-question eval: four systems, hit@k / recall@k / MRR, paired intervals, deltas
npm run lab:quant    # float32 vs int8 vs binary (+ rescoring) on scratch copies of the index
npm run lab:mrl      # Matryoshka truncation to 1024/512/256/128: recall, score drift, Similar block, size
npm run atlas [-- --cluster-space hd --clusters N --seed N --labels none --level chunks]
                     # the /atlas map: exact kNN → UMAP → k-means++ → LLM labels; prints how much of
                     #   each neighbourhood the map kept (writes the atlas tables: use a scratch copy)
npm run graph:build  # the knowledge graph: the deterministic layer + kg_raw resolved into nodes, aliases and
                     #   evidenced edges (~85 s the first time while it embeds node strings via Wanda, then
                     #   ~2.5 s offline from data/kg-embed-cache.sqlite); prints the resolution report and self-checks
npm run graph:build -- --report-merges [--report-type concept] [--threshold-concept 0.85]
                     # the merges and refusals nearest each threshold; knobs: --no-lexical-guard,
                     #   --no-cooccur-guard, --link-not-merge, --no-project-scope, --no-tech-map, --tech-map-members,
                     #   --embed-recipe name|name+type|full, --no-embed-merge (each prints a side-by-side with the defaults)
npm run lab:kg-merges [-- --sample 20 --seed 7 | --outcome lexical | --node "LM Studio" | --type T]
                     # read the last build back: every embedding merge, a seeded sample to judge, the refusals
npm run lab:kg-resolve   # the resolver's unit test on made-up sessions with a fake embedder (pure)
npm run lab:redact   # the redaction rule: every survey false positive, each private suffix and its
                     #   subdomain mode, the email ordering cases, the IP cases, and idempotence (pure)
npm run lab:redact-people   # the people rule on made-up names: grammar, handles, word-guards,
                     #   Kam kept, emails first, every compilePeople refusal, idempotence (pure)
npm run redact -- --people-files <paths>   # listed names (by id) + unlisted candidates in files on
                     #   disk; exit 1 on a listed hit. Run it over staged files before a commit
npm run redact:report   # the dry run over every text column and the on-disk sources: each rule with
                     #   before/after prose, rows per column, and the `unclassified` domains to triage
npm run redact:check    # the guard. Silent and 0 when clean; exits 1 on any surviving leak
npm run redact -- --changed-sessions | --stale-enriched [--apply] | --sweep [--apply]
                     # the worklists: sessions whose text would change (read this BEFORE the sweep),
                     #   enrich-owned columns to invalidate, and rows re-ingesting cannot reach
npm run lab:kg-norm [-- "Name" Type]   # normName / canonicalKey / verifyQuote / privacy / validator cases (pure)
npm run graph:extract -- --dry-run --session ID   # the extraction prompt for one session (no network)
npm run graph:extract -- --stats     # over every kg_raw row: quote-drop rate, downgrades, types, tokens (offline)
npm run graph:extract [-- --limit N --project slug --force --no-schema]
                     # ask Wanda's qwen3.8-27b for entities + quoted relations → kg_raw (resumable)
npm run eval -- --systems hybrid,hybrid+graph --label graph
                     # adds hybrid+graph: hybrid's ranked items, item-level RRF'd with a
                     #   1-hop-entity-expanded candidate list — see note 08 for why it's worse, not better
COPILOT_GRAPHRAG=1 npm run dev
                     # opt-in: round-0 graph-context prefetch folded into the copilot's system prompt (off by default)
```

The LoRA lab is Python (`lab/lora/`, a separate `uv` project on CPython 3.12 — MLX has no 3.14
wheels — that `src/` never imports). Note 09; `lab/lora/README.md` has the rest:

```bash
cd lab/lora && uv sync
uv run make_dataset.py --limit 20 --out /tmp/ds20   # 20 records, to read by eye before the real run
uv run make_dataset.py                              # star.db → data/{plain,raft,mix}/{train,valid,test}.jsonl
                     #   ~1,200 qwen3.8-27b calls on Wanda, 45-60 min, resumable via data/gen-cache.jsonl;
                     #   RAFT distractors come from the app, so run STAR_RETRIEVE_API=1 npm run dev alongside
uv run make_dataset.py --assemble-only --raft-p 0.5 # re-cut the dataset from the cache: offline, seconds
uv run retrieve.py "query" -k 5 [--rag fts]         # the app's hybrid search, or an offline BM25 fallback
uv run mlx_lm.lora -c config/lora-qwen3-4b.yaml     # the real run: 1500 iters ~= 0.61 epoch, ~2 h on an M4 Max
                     #   (config/lora-qwen3-1.7b-smoke.yaml is the same shape in 8 min — run it first)
uv run evaluate.py --adapter adapters/qwen3-4b      # the four arms + LLM judge, ~30 min → results/results-<date>.md
uv run evaluate.py --rescore results/results-<date>.json   # add a metric to a finished run, offline
./export.sh adapters/qwen3-4b star-copilot-4b       # fuse the adapter into the base → export/ → ~/.lmstudio/models/star/
```

To feel the fused model rather than read about it, swap the copilot's endpoint — `COPILOT_*` env
beats `config/portfolio.json`, so no code changes and nothing is deployed:

```bash
lms load star-copilot-4b --identifier star-copilot-4b     # `lms ls --json` → path star/<name>, key <name>
COPILOT_LLM_URL=http://localhost:1235/v1 COPILOT_MODEL=star-copilot-4b \
  COPILOT_DISABLE_THINKING=1 npm run dev                  # then ask the panel the same five questions
```

Lab scripts that embed text call Wanda (`https://wanda-gpu-2.lat.internal.ru.com`), so they need the
VPN and `COPILOT_API_KEY` in `.env.local`. `lab:cosine` doubles as the ten-second check that both
are working. `lab:chunks` is offline and read-only: it builds every chunk in memory and never
touches the index. `search` needs Wanda for its semantic and hybrid modes only. Without Wanda it falls
back to keyword search and says so. Keyword mode and `--similar` work offline. `eval` embeds its
questions once and caches them in `eval/.cache/`. After that, `eval`, `lab:quant` and `lab:mrl` run
offline and only read the DB. Build a what-if index (fewer sections, fewer dimensions) on a
scratch copy through `STAR_DB_PATH`, never on `data/star.db` (note 05, Try 3). The same goes for
`atlas` experiments: the map itself is offline, but a run rewrites the atlas tables, and naming the
clusters calls Wanda (`--labels none` doesn't). `graph:build` embeds node strings through Wanda the first
time only: they are cached in `data/kg-embed-cache.sqlite` (laptop-only, never shipped), and every knob run
rewrites the `kg_*` tables, so experiment on a scratch copy (note 07). `graph:extract` asks Wanda's chat
model, not the embedder. Its `--dry-run` and `--stats` are offline, but `--force` overwrites `kg_raw` rows, and each
one costs about a minute of GPU time to ask again.

## How to study

**The cadence** (recommended, not enforced). Run Sessions 1–6 one at a time and leave a
30-minute lab hour after each, before the next session starts:

1. Read the new note's **What & why** with the files it names open beside it.
2. Answer **Predict** on paper, *before* running anything.
3. Do **Try**: run the commands, turn the knobs, compare what you see with what you predicted.
4. Take the **Quiz** without opening the answers, then check them.
5. If anything is still fuzzy, paste the note's **Walk me through it** prompt into a fresh Claude
   session. It is written to teach, not to change files.

Autopilot is fine for Sessions 7–15; their notes follow the same template, so the lab hour works
the same way whenever you get to it.

**When all eight notes are done**, read [The arc](#the-arc-what-each-technique-cost-and-what-it-bought)
in one sitting — it is the only place the techniques are compared against each other rather than
against a baseline — and then paste the
[Walk me through everything](#walk-me-through-everything) prompt into a fresh Claude session for a
whole-course review. That prompt is deliberately harder than the per-note ones: it asks you to
defend three "no measurable difference" results and five surprises in your own words.

**The template.** Every note has exactly these six sections:

1. **What & why** (300–600 words): the technique, how it is built here (file paths, function
   names), and the design choices and what they trade off.
2. **Predict**: 2–3 questions to answer before running the lab or the feature.
3. **Try**: 2–3 concrete experiments, each a command, a knob to change and the observation to
   look for.
4. **Quiz**: 5 short questions, answers folded in `<details>` blocks.
5. **Read**: 1–3 primary sources, each with one line on what to take from it.
6. **Walk me through it**: a paste-ready prompt for a fresh Claude session.

## Glossary

Complete as of Session 15 — every term the eight notes use, in the order the course meets them.
Notes 10 and 11 (the two redaction roadmaps) added their terms at the end.

- **Embedding**: a fixed-length list of numbers (here 2,560 float32s) that a model assigns to a
  piece of text so that texts with similar meaning get nearby vectors. The model's output layer
  *is* the meaning representation; nothing is looked up.
- **Dot product**: `Σ aᵢ·bᵢ`. For unit vectors it equals cosine similarity, so it is the whole
  similarity computation.
- **Cosine similarity**: the cosine of the angle between two vectors, `a·b / (‖a‖‖b‖)`, from −1
  to 1. It ignores length and compares direction only. sqlite-vec's `vec_distance_cosine` returns
  `1 − cosine`, a distance (0 = same direction).
- **L2-normalised / unit length**: scaled so that `‖v‖ = √(Σ vᵢ²) = 1`. qwen3-embedding-4b returns
  unit vectors, which is why a dot product is enough.
- **Asymmetric embedding / instruct prefix**: queries and documents are embedded differently.
  Documents go in raw; a query is wrapped as `Instruct: <task>\nQuery: <q>` so the model encodes
  what is being *searched for*. The task text is `DEFAULT_QUERY_INSTRUCT` in `src/lib/llm/config.ts`.
- **Matryoshka (MRL)**: a training method under which the first *k* components of a vector are
  themselves a usable, coarser embedding. Truncate to 1024/512/256, re-normalise, and trade a
  little accuracy for a much smaller index (`truncateAndNormalise` in `src/lib/llm/embed.ts`).
- **vec0**: sqlite-vec's virtual-table type. It stores vectors inside the SQLite file and answers
  `WHERE embedding MATCH ? AND k = N` with the N nearest rows. It can also carry *partition keys*
  (a separate index per value), *metadata columns* (filterable during the KNN) and *auxiliary
  columns* (`+col`, stored but not filterable).
- **KNN (k-nearest neighbours)**: "the k stored vectors closest to this one". vec0 does it by
  brute force (exact, no approximation), which is fine at Star's scale of a few thousand chunks.
- **Chunk**: one embedded piece of a document. Here a chunk is a one-line context header, a blank
  line and one section of a session, project or knowledge doc, at most 3,000 characters
  (`src/lib/chunking.ts`). Retrieval finds chunks; the UI shows their parents.
- **Context header**: the line a chunk starts with (`{project} · {title} · {date} — Decisions`). It
  puts the chunk's identity into its vector and its keyword index, because a bare section often
  never names its project.
- **Card chunk**: the one chunk per parent (`is_card = 1`) that stands for the whole thing: a
  session's headline and value bullets, a project's tagline, tech and overview, or a knowledge
  doc's first section. Similar-items and the atlas use one point per parent, and this is it.
- **Reconcile (hash reconcile)**: comparing the chunks the data *should* produce with the chunks the
  index *has*, by key (`kind:ref_id:section:seq`) and text hash (sha256). The result is new →
  insert, changed → drop the vector and re-embed, unchanged → nothing, vanished → delete. It is why
  a no-change sync sends zero requests and a one-line edit sends one (`scripts/embed.ts`).
- **Partition key**: a vec0 column (`kind TEXT PARTITION KEY`) that splits the index into one
  sub-index per value. A KNN with `AND kind = 'session'` only scans that partition. vec0
  allocates storage per partition, 1,024 vectors at a time.
- **Metadata column**: a vec0 column (`project_id`, `is_card`, `ref_id`) that a KNN's `WHERE` can
  filter on while it searches. It can't hold NULL, so "no project" is stored as 0.
- **Auxiliary column**: a vec0 column prefixed `+` (`+section`) that is stored with the vector
  and returned by queries, but can't be filtered on. It is cheap, and safe for long text.
- **BM25**: the standard keyword ranking. A document scores for each query word it contains, more for
  a rare word (IDF). Repeats of a word add less and less (k1), and long documents are discounted (b).
  FTS5's `bm25()` returns the score negated, so lower is better (`keywordChunkSearch` in
  `src/lib/search.ts`).
- **Dense retrieval**: finding documents by how near their embeddings are to the query's, rather than
  by shared words. The vectors are "dense": every dimension carries a value. A keyword index is the
  "sparse" alternative, with one dimension per word, almost all zero. Here: `embedQuery` +
  `vectorSearch`.
- **Hybrid search**: running keyword and dense retrieval on the same query and fusing their rankings.
  Each covers the other's blind spot: typos and paraphrase for keywords, exact identifiers for
  vectors.
- **RRF (reciprocal-rank fusion)**: merging ranked lists by summing `1/(k + rank)` over the lists each
  item appears in, with k = 10 since 2026-09-20 (k = 60 before). It uses positions only, so lists whose scores can't be compared (BM25,
  cosine) fuse without calibration. Agreement wins: #2 in both lists (2/62) beats #1 in one (1/61)
  (`rrfFuse`).
- **Recall leg**: one retriever in a hybrid system, whose job is to *find candidates* (recall), not to
  order them. Here BM25 and the KNN each contribute their top 60 chunks (`depth`), and fusion decides
  the order. Nothing outside the legs' top 60 can appear in the results.
- **Provenance**: the record of where a result came from. On `/search`, why a hit ranked (badges: the
  rank in each list, the similarity, the fused score, the section that matched best). In the graph,
  the session, field and quote behind an edge (`kg_mentions`), so a reader can check the claim.
- **Item-to-item similarity (similar items)**: a KNN whose query is a stored vector instead of an
  embedded question: "what is nearest to *this* session?". It needs no embedding call. On every
  session and project page, and behind the copilot's `find_similar` (`similarItems`).
- **Centroid**: the mean of a set of vectors. For similar items it is rescaled to unit length and
  stands, as a query, for everything an item says (all its chunks) rather than its card alone, and it
  can prefer a different neighbour (note 02, Try 5). In k-means it is a cluster's centre, the mean of
  its members, and the atlas draws each cluster's name at its centroid on the map.
- **Eval set (relevance judgements)**: questions paired with the items that answer them
  (`eval/questions.jsonl`). The expected sets were found by reading the data, not by running the
  systems under test. An item nobody judged counts as a miss even when it would help, so every eval
  undercounts a little.
- **hit@k**: 1 if any expected item is in the top k, else 0, averaged over the questions. It asks
  whether the answer was on the page at all.
- **recall@k**: the share of a question's expected items that made the top k, averaged. It is
  stricter than hit@k whenever a question has several answers.
- **MRR (mean reciprocal rank)**: the mean of 1 / (rank of the first expected item), with 0 if none
  is in the top k. 1.0 is first place every time. It is what a reader that stops at the first good
  hit, such as the copilot, experiences.
- **Paired bootstrap interval**: score two systems on the same questions and take the per-question
  differences. Resample the questions with replacement 2,000 times, and the middle 95% of the
  resampled means is the interval. If it crosses 0, the set can't tell the two apart
  (`scripts/eval-retrieval.ts`, `bootstrap`).
- **int8 (scalar) quantisation**: store each component as an 8-bit integer instead of a 32-bit
  float, 4× smaller. The scale decides the damage. Scaling each vector to its own largest component
  keeps 99.8% of the float top 10 here, and a fixed [−1, 1] range keeps 97.3% (`lab:quant`).
- **Binary quantisation**: keep one sign bit per dimension, 32× smaller, and compare with Hamming
  distance (bits that differ). It is fast and coarse: 83% of the float top 10 here.
- **Rescoring**: fetch a cheap index's top N (binary, say), then re-rank those candidates with exact
  vectors. The top 100 binary candidates rescored with int8 recover 99.6% of the float top 10, from
  23 MB instead of 80.
- **vec0 `chunk_size`**: how many vector slots vec0 allocates at a time per partition (1,024 by
  default). It costs no accuracy. With 256-slot blocks the index shrinks from 80 MB to 60 MB,
  because fewer slots sit empty.
- **Dimensionality reduction**: placing high-dimensional points (here 2,560-d vectors) in few
  dimensions (here 2) while keeping some of their structure. Something is always lost, so every method
  chooses what to keep. PCA keeps the directions of greatest variance; UMAP and t-SNE keep
  neighbourhoods.
- **UMAP (Uniform Manifold Approximation and Projection)**: builds a weighted graph of each point's
  nearest neighbours, then lays it out in 2D by pulling neighbours together and pushing random pairs
  apart. It keeps local structure (here 47% of each point's 15 nearest survive, against 1% at random)
  and makes no promise about far distances (rank correlation 0.34). Seeded here, so a re-run gives the
  same map (`scripts/atlas.ts`, note 03).
- **k-means**: splits points into k clusters by alternating two steps until nothing moves (Lloyd's
  algorithm): assign each point to its nearest centre, then move each centre to the mean of its points.
  It reaches a local optimum that depends on the starting centres.
- **k-means++**: a way to choose k-means' starting centres. The first is picked at random; each later
  one with probability proportional to its squared distance from the nearest centre so far, which
  spreads them out. The atlas also keeps the best of 10 runs (`src/lib/atlas/kmeans.ts`).
- **Inertia**: k-means' objective, the sum of each point's squared distance to its cluster's centre.
  Lower is tighter. It only compares runs in the same space with the same k, and it always falls as k
  grows, so it can't choose k by itself.
- **Neighbourhood preservation**: the share of each point's k nearest neighbours in the original space
  that are also among its k nearest after a reduction, averaged over the points. `npm run atlas` prints
  it for k = 15.
- **Map colouring**: colouring regions so that no two regions that touch share a colour, as on a
  political map. The atlas uses it to show 13 clusters with 8 hues: only touching clusters need hues a
  reader can tell apart, and the drawn labels carry each cluster's name (`assignClusterSlots` in
  `src/lib/atlas/palette.ts`).
- **Knowledge graph**: named things (nodes) and typed relations between them (edges), stored so that
  they can be traversed: "what uses X", "what is two hops from Y". Here it lives in `kg_*` tables in
  star.db, built by `scripts/build-graph.ts` (note 06).
- **Node**: one thing in the graph, with a type from a closed list (Project, Technology, Component,
  Concept, Decision, Problem, ExternalSystem, plus the document types Session and Knowledge). A row
  in `kg_nodes`.
- **Edge**: a directed, typed relation from one node to another (`Project USES Technology`), with a
  `source` saying where it came from and a `weight` saying how often it was seen. One row per
  `(src, dst, rel)` in `kg_edges`.
- **Canonical key**: the exact-match identity of a node, `Type:normalised name`, with a project slug
  for project-scoped types (`Component:star/search.ts`). Two surfaces with the same key are the same
  node without any judgement call (`canonicalKey` in `src/lib/kg/norm.ts`).
- **Degree**: a node's number of distinct neighbours. Here only edges between entity nodes count, so
  a project's sessions don't inflate it.
- **Structured output (constrained decoding)**: making a model's reply fit a format by construction.
  The server turns a JSON schema into a grammar and, at each step, masks the tokens that would break
  it, so the reply always parses and enum fields hold only allowed words. It fixes the shape, not
  the truth (`response_format: json_schema` in `scripts/extract-graph.ts`, note 06).
- **Quote verification**: checking that the evidence a model cites is really in the source. Here
  every extracted relation carries a verbatim quote, and `verifyQuote` (`src/lib/kg/norm.ts`) looks
  for it after normalising both sides: a substring, or ≥ 80% of the quote's words in order inside one
  window. A relation whose quote isn't found is dropped, and the drop rate is extraction's quality
  number.
- **Prompt version**: a label stored with every LLM output (`kg_raw.prompt_version`, `kg-v1`) that
  says which prompt made it. Outputs from different prompts aren't comparable, so changing the prompt
  means bumping the version, and the resumable worklist then re-asks everything.
- **Entity resolution** (record linkage, deduplication): deciding which mentions name the same
  real-world thing. Here it turns 11,374 extracted mentions into 7,546 new nodes plus the seeds they
  reach (`resolveGraph` in `src/lib/kg/resolve.ts`, note 07).
- **Alias**: one surface form that resolves to a node, stored as a key in `kg_aliases` with `how` it
  joined: `seed`, `exact`, `compact`, `tech-map`, `retype`, `plural`, `override` or `embed:<cosine>`.
- **Union-find (disjoint sets)**: a structure that keeps each key's parent and answers "which group
  is this in?" by following parents to a root. `union` points one root at another, so merges are
  transitive. With path compression, each operation is near-constant time.
- **Blocking**: comparing each record only with plausible candidates instead of all pairs. Here that
  means a unit's 10 nearest units of the same type and project: 54,536 pairs, not millions.
- **Lexical guard**: a surface check a merge must pass besides the cosine: shared words,
  containment or a long common word; agreeing numbers; and "X-compatible" never joining X. It stops
  topic-alike names ("OpenAI-style API" / "Qwen3.6-27B-FP8", cosine 0.967) from merging.
- **Co-occurrence guard** (cannot-link): two things one session names both of never merge. The model
  listed them apart in one reply, so it already decided they differ. At the plan's thresholds, all 20
  merges it blocks were wrong.
- **Over-merge**: two different things resolved to one node, so both sets of edges and mentions get
  mixed. It is silent, unlike a missed merge, which leaves a visible duplicate. Sibling names
  ("Create Node modal" / "Edit Node modal") are the usual cause, at any threshold.
- **Force-directed layout**: positions found by simulating physics on the graph — nodes repel,
  edges pull like springs, and the arrangement settles where those balance (`d3-force`:
  `forceManyBody`, `forceLink`, `forceCollide`, `forceCenter`). Distance means *connectedness*, not
  similarity, and the picture you get is a property of the energy model as much as of the graph.
- **Alpha (cooling)**: a force simulation's temperature. It decays each tick and the layout stops
  when it reaches `alphaMin` (about 300 ticks at d3's defaults); `alphaTarget(0.3)` holds it warm
  while a node is being dragged.
- **Ego graph**: one node plus everything within *n* hops of it — the neighbourhood view on
  `/graph/<id>` (depth 1, ≤ 60 nodes) and on a project page, as against `/graph`'s filtered slice
  of the whole graph.
- **Level of detail (LOD)**: drawing less when less fits. On the graph canvas a label appears only
  if the node's in-view degree reaches `labelMin`, or the zoom passes 1.6, or it is hovered,
  selected or the focus — and then only if it doesn't collide with a label already placed.
- **GraphRAG**: retrieval-augmented generation where the retriever draws on a knowledge graph's
  connections, not just document text. The full method (Edge et al. 2024) summarises whole graph
  communities; Star's GraphRAG-lite (`buildGraphContext`, note 08) skips that and does only a
  1-hop entity expansion from documents already found by search.
- **1-hop expansion**: from a set of seed entities, follow each one's edges out exactly one step to
  its neighbours, keeping the strongest few (`getNeighbours(id, 1, {limit})`). Two hops would reach
  neighbours-of-neighbours; Star's graph context stops at one to stay small and stay close to what
  the seed sessions actually said.
- **Evidence-backed edge**: a graph edge traceable to the specific session (and quote, for an
  LLM-extracted relation) that justified it, via `kg_mentions`. Not every edge has one — a
  deterministic `tech`-sourced edge (Session 9's tech-map) has no quote, so a graph tool reporting
  it says it can't cite a date rather than inventing one.
- **LoRA (low-rank adaptation)**: fine-tuning that freezes the model's weight matrix `W` and learns
  a small correction beside it, `h = Wx + (B·A)x·(α/r)`. `B` starts at zero, so an untrained adapter
  is exactly the base model. 14.68 M trainable parameters for rank 16 over 7 projections × 16
  layers of Qwen3-4B — 0.365% of it, as mlx-lm reports at the top of the run (note 09).
- **Rank (`r`)**: the inner dimension of `B·A`, and the size of the adapter. A rank-16 update on a
  `d_out × d_in` matrix costs `r(d_in + d_out)` parameters instead of `d_in · d_out`. `α/r`
  (`scale`) decouples the learning rate from the choice of rank.
- **Adapter**: the trained `A`/`B` matrices on their own — one `adapters.safetensors` of tens of MB
  that is loaded *beside* an unmodified base model, or fused into it for export.
- **SFT (supervised fine-tuning)**: training on `(prompt, wanted answer)` pairs, as against
  pre-training on raw text or RLHF on preferences. Star's SFT data is `{"messages": [...]}` chat
  lines, and `mask_prompt` makes the loss count only the assistant turn.
- **RAFT (retrieval-augmented fine-tuning)**: training with a retrieved `Context:` block in the
  prompt, where the *oracle* chunk is present only with probability `p` (Star: `--raft-p 0.8`). The
  `1 − p` distractor-only examples are what stop the model collapsing when retrieval misses
  (arXiv 2403.10131).
- **Oracle chunk / distractor**: in a RAFT example, the chunk that actually contains the answer,
  versus the plausible-but-wrong chunks around it. Star's distractors are the real top hits of a
  hybrid search for that question, taken from *other* records — which makes them hard on purpose.
- **Holdout / leakage**: items deliberately kept out of training so a later measurement means
  something. Star holds out every session the eval's 45 questions expect (75 ids) — from every
  split, from projects' headline lists, from RAFT contexts, from the tool examples. Leakage is any
  route by which a held-out item's *text* reaches a training line; the assertion reads each line's
  `meta.refs`, which lists them all.
- **Paraphrase augmentation**: training on many restatements of the same fact so the gradient points
  at the fact rather than at one surface form. Ovadia et al. (2312.05934) found it is most of what
  closes fine-tuning's gap to RAG on factual recall — hence the `paraphrase` example form.
- **Hallucinated-link rate**: the share of `/projects/…` and `/sessions/…` links a model emits whose
  target isn't in the database. The number to watch when tuning teaches link *format* faster than it
  teaches the actual inventory (Session 14).
- **Epoch**: one full pass over the training set. Star's run is `iters × batch_size / len(train)` =
  `1500 × 4 / 9797` ≈ **0.61 of an epoch** — deliberately under one, because the dataset already
  carries 2–3 paraphrases of every fact and a second pass is where a small adapter starts
  memorising surface forms instead of learning a style.
- **Gradient checkpointing**: dropping most of the forward pass's stored activations and
  *recomputing* them during the backward pass. Roughly 30% more compute for a large cut in peak
  memory — it is what lets a 4B bf16 model train at 2,048 tokens in 16.6 GB on a laptop
  (`grad_checkpoint: true`).
- **Catastrophic forgetting**: fine-tuning overwriting capabilities the base model had, until it
  answers everything in the new domain's voice. LoRA bounds it three ways — frozen base weights and
  a rank-16 ceiling, under one epoch, and only the last 16 of 36 layers adapted — and the adapter
  can simply be unloaded.
- **LLM-as-judge**: scoring open-ended answers with another model against a reference, because
  string matching can't tell a right answer from a right answer worded differently. Star's judge is
  `qwen3.8-27b` on Wanda returning `{score: 0|1|2, reason}` under `json_schema`. It carries the
  known biases — **self-preference** for its own model family (it is judging two Qwen3 models) and
  a preference for **fluency** over correctness — which is exactly why the same table also carries
  exact-match and hallucinated-link columns computed from the database (arXiv 2306.05685).
- **Fusing (weight merging)**: folding a trained adapter back into the base weights,
  `W' = W + (B·A)·(α/r)`, and writing an ordinary model folder. You do it because runtimes like LM
  Studio won't hold an adapter beside a model; you pay for it in composability — a fused model is
  7.5 GB and there is no route back to the base, where an adapter is 58 MB and unloads
  (`lab/lora/export.sh`, note 09).
- **Tool fidelity**: the share of lookup-shaped prompts a model answers with a *well-formed* tool
  call rather than prose. It measures format, not judgement: a model can score 100% here and still
  call the same tool five times without ever synthesising an answer (note 09, *Shipping it*).
- **Feel test**: running the real product against a change, by hand, after the offline eval has
  already passed. Star's is five questions through `POST /api/copilot/chat` with the links checked
  against `star.db`. It exists because an offline eval measures the shape of the harness it was
  written in — the tuned model's multi-turn failure was invisible to all four arms of
  `evaluate.py` and obvious in the first minute of the feel test.
- **Closed-book**: answering with no retrieved context, from the weights alone. The
  `*-closed` arms. Its opposite here is an arm with a `Context:` block from the app's own hybrid
  search.
- **Robustness win vs ranking win**: a change that does not improve the metric but removes a
  failure mode the metric cannot see. Hybrid search over pure semantic search is Star's example —
  statistically indistinguishable on 45 questions, and the only arm that still answers when the
  embedding endpoint is unreachable. Worth shipping, not worth claiming as an accuracy gain.
- **Suppression / redaction / pseudonymisation**: three different transformations. Suppression drops
  the record; redaction blanks the span (`[redacted]`); pseudonymisation swaps it for a stable
  stand-in that keeps the original's *shape* and *distinctness*. Star pseudonymises hostnames
  (`tm.expertsplus.ai` → `tm.client-a.example`) because several sessions are *about* the difference
  between two domains, which the other two transformations erase (note 10).
- **Deny-list vs allow-list**: a deny-list rewrites only what is listed and fails *open* (an unknown
  domain ships); an allow-list rewrites everything not known-safe and fails *closed* (technical
  prose gets corrupted). Pick the direction whose mistakes land on whoever can detect them — Star
  uses a deny-list plus an `unclassified` triage report.
- **`.example` / RFC 2606**: the reserved TLD every pseudonym ends in, so a stand-in hostname can
  never resolve to a real machine. It is also what makes `redactText` idempotent: `EXEMPT_DOMAINS`
  classifies `.example` exempt, so the rule recognises its own output.
- **Write-path seam**: the point where a rule is enforced on the way *into* the store, rather than
  by a script someone must remember to run. Star has four (`scripts/ingest.ts` ×3,
  `scripts/knowledge-sync.ts`), which is what makes a plain `npm run ingest` the sweep.
- **Invalidation cascade**: the chain of derived layers a single text edit invalidates —
  `sessions` → `chunks` (`text_hash`) → `vec_chunks` → `atlas_*` → `kg_raw` → `kg_*`. Some layers
  reconcile themselves by hash; the atlas is always rebuilt whole, and the enrich-owned columns have
  no hash at all, which is why `redact --stale-enriched` exists (note 10).
- **Survey-driven deny-list**: a deny-list whose entries can't be recognised by shape, so they are
  found first. Several independent nets (context patterns, labels, a dictionary, an LLM) propose
  candidates, and a person approves the list. Star's people list has 65 entries out of 2,463
  candidates. The LLM is a net, never the rule (note 11).
- **Candidate detector (as a warning)**: a cheap, deterministic scan for name-shaped tokens that are
  in no list. It reports `people_unclassified` and never blocks or rewrites; a *listed* name surviving
  (`people_leaks`) is what blocks the push. Tuned for precision, because a warning that always fires
  gets ignored (note 11).
- **Grammar-aware pseudonymisation**: replacing a name with a role that fits the sentence: "a
  tester" on first mention and "the tester" after, "another tester" when two share a role, "two
  testers" for a list, the slug `tester` inside a path or `@handle`. Idempotent because
  `compilePeople` refuses a role that contains a listed name (note 11).
- **Word-guard**: a listed name that is also an ordinary word ("Will", "May", "Mark") matches only
  capitalised and never in a calendar, verb or noun context (note 11).
- **Free-page residue**: the bytes of deleted or rewritten rows that SQLite leaves in free pages
  (with `secure_delete` off). A row-level check passes while the file still holds the text, and
  `.backup` ships it. `VACUUM` removes it; a word-bounded byte-grep with `dbstat` page attribution
  proves it (note 11).
- **History rewrite**: rewriting every commit that holds the text (`git filter-repo`) so the
  repository no longer serves it. It changes every descendant SHA, and it can't recall copies made
  before it: other clones, forks, a forge's unreachable objects, event archives, or a model trained
  on the old text (note 11).
