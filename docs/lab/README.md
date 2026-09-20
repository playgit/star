# Star learning lab

Star is also a hands-on course. While it grows semantic search, an embedding atlas, a knowledge
graph and a fine-tuned model, every technique arrives with three things: the feature itself, a
runnable experiment under `scripts/lab/` (later also `lab/lora/`), and a note in this folder. The
note explains how the technique is built *in this repo* and gives you a way to test yourself on it.
Where a technique can be measured, it is: the eval set (Session 5) turns "feels better" into
recall and MRR numbers.

The build plan is `.planning/embeddings-graph-lora/PLAN.md`. Each note names the session that
wrote it.

## Notes

| # | Note | Technique | Written in | Status |
|---|---|---|---|---|
| 01 | [Embeddings and chunking](01-embeddings-and-chunking.md) | vectors, cosine, instruct prefix, Matryoshka, sqlite-vec; context headers, card chunks, hash reconcile | Sessions 1–2 | ✓ |
| 02 | [Hybrid search and RRF](02-hybrid-search-and-rrf.md) | BM25 + KNN, reciprocal-rank fusion, chunk → parent grouping, provenance, degradation; similar items (card vs centroid), the copilot's retrieval | Sessions 3–4 | ✓ |
| 03 | [The atlas](03-atlas.md) | dimensionality reduction, UMAP and what it keeps, seeding, k-means++, clustering in 2D vs 2,560-d, LLM cluster labels, map colouring | Session 6 | ✓ |
| 05 | [Eval and quantisation](05-eval-and-quantization.md) | the eval set; hit@k, recall@k, MRR; paired bootstrap intervals; int8 and binary vectors, rescoring, Matryoshka truncation; the `EMBED_DIMS` decision | Session 5 | ✓ |
| 06 | [Knowledge graphs](06-knowledge-graphs.md) | nodes, edges, provenance, closed vocabulary, canonical keys, deterministic edges; LLM extraction with structured output, quote verification and drop rates; reading the graph: force layouts, what the marks encode, level of detail, server-rendered hover cards | Sessions 7, 8, 11 | ✓ |
| 07 | [Entity resolution](07-entity-resolution.md) | seeds and canonical keys, union-find, the tech-map's variants vs members, blocking, embedding merges with a lexical and a co-occurrence guard, thresholds and what they trade, judging precision | Session 9 | ✓ |
| 08 | [GraphRAG](08-graphrag.md) | 1-hop entity expansion from search hits, evidence-backed graph tools for the copilot, item-level RRF, why naive fusion hurts retrieval | Session 12 | ✓ |
| 09 | [LoRA](09-lora.md) | rank decomposition and the parameter count, paraphrase augmentation, RAFT contexts and `--raft-p`, the whole-session holdout, tool fidelity; the training config line by line, the val-loss curve, the four-arm eval and its LLM judge | Sessions 13–14 | ✓ |

There is no note 04: Session 4 extends note 02, and Sessions 10, 11 and 14 add to the notes they
build on. Session 15 closes this index with a comparison across every technique: what each one
cost and what it bought.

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

Grows with every note.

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
  item appears in, with k = 60. It uses positions only, so lists whose scores can't be compared (BM25,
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
