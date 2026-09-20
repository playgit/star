# Embeddings, Hybrid Search, Atlas, Knowledge Graph & LoRA Lab — Build Plan

> **Status:** scaffolded 2026-09-18 from the approved plan-mode plan; 15 sessions. Sessions 1–5 ✅ 2026-09-18, Sessions 6–11 ✅ 2026-09-19, Session 12 ✅ 2026-09-20. Run the next with `/session`.

## 1. Context

Star holds 1,087 session summaries, 114 projects and 44 hand-written knowledge docs — ~3.7 MB of
markdown (~930k tokens) about everything Kam has built. Today it is searchable only through FTS5
(`ftsQuery()` in `src/lib/queries.ts` ANDs up to 8 prefix terms, so natural-language questions
often return nothing) and the copilot's `search_knowledge` returns whole 2.4 KB documents rather
than the relevant section. Semantic search was on the day-one wish list
(`config.lmstudio.embeddingModel` is declared and unused), and the copilot design guide's own
threshold for reaching for embeddings — "a few hundred chunks" (`docs/copilot-design-guide.md` §8.2)
— is exceeded ~10×.

**Two goals, equal weight.** (1) Make the portfolio explorable and questionable in new ways:
hybrid search with visible provenance, an embedding atlas, an evidence-backed knowledge graph, a
GraphRAG-style copilot. (2) Use the build as a hands-on course in embeddings, vector databases,
hybrid retrieval, dimensionality reduction, knowledge graphs and LoRA fine-tuning — with an eval
set so every technique gets a number, not a vibe. **The learning artefacts (`docs/lab/` notes,
`scripts/lab/` experiments, provenance badges, merge reports, tunable knobs) are deliverables, not
extras.**

**Source of truth.** This PLAN.md supersedes the plan-mode file it was scaffolded from
(`~/.claude/plans/i-want-to-experiment-vivid-naur.md`); the two agree, and where a session finds
they don't, this file wins.

**Frozen / signed off (do not change):**
- The ingest parser (`src/lib/parse-session.ts`), tech extraction (`src/lib/tech.ts` — only *add*
  exports), the enriched columns and their ownership by `scripts/enrich.ts`.
- The deploy model: read-only container, one `star.db` shipped by `scripts/push-db.sh`, code by
  `scripts/deploy.sh`. `push-db.sh` stays unchanged (never add `VACUUM`/`.dump` — the `sqlite3` CLI
  has no `vec0` module; `.backup` and `PRAGMA journal_mode` are fine).
- The copilot's SSE protocol (`src/app/api/copilot/chat/route.ts` events, caps in
  `src/lib/copilot/shared.ts`) and existing tool schemas (`search_sessions`, `search_knowledge`,
  … keep their parameter schemas; only implementations change).
- The UI conventions in `CLAUDE.md`: server components + `force-dynamic`, client JS only in
  islands, islands needing server rows call a server action returning **rendered JSX**, `.tip`
  never carries a transform, dark-only tokens (text wears ink tokens, never series colours), all
  long-form DB text through `<Markdown>`/`<MarkdownInline>`.
- `*.local.md` is never ingested; **no Person entities** anywhere (graph or training data).

**Environment (verified 2026-09-18):**
- **Wanda** `https://wanda-gpu-2.lat.internal.ru.com/v1`, key = `COPILOT_API_KEY` (in `.env.local`
  and in the container env). `qwen3-embedding-4b`: 2560-dim, L2-normalised, 8192-token input
  silently truncated, **asymmetric** (docs raw; queries prefixed `Instruct: {task}\nQuery: {q}`),
  array batches OK (read results by `index`), Matryoshka-truncatable. `qwen3.8-27b`: GPU, ~12
  concurrent, 128K ctx, tool calling, `response_format: json_schema` works, thinking off by
  default. Gateway timeout 200 s, **no retries**, unknown params silently dropped. Full guide:
  `https://wanda-gpu-2.lat.internal.ru.com/llms.txt` (fetch with `curl -k`; the cert is internal-CA).
- **Laptop**: Node 25.2, better-sqlite3 12.11 (SQLite 3.53, `loadExtension` present), arm64. LM
  Studio has `qwen/qwen3.8-27b` + `nomic-embed-text-v1.5`. Python 3.14 system + `uv` (CPython
  3.12.11 already managed); no MLX yet; `lms` at `~/.lmstudio/bin`.
- **Container**: `node:22-slim` (glibc — never alpine), `output: "standalone"`, `STAR_READONLY=1`,
  `:ro` mount, `journal_mode=DELETE`; `scripts/` + `config/` `.dockerignore`d (runtime config is
  env-only); `NODE_EXTRA_CA_CERTS`, `COPILOT_LLM_URL`, `COPILOT_API_KEY` already in
  `docker-compose.yml`. **Devserver is x86_64.**
- **Packages**: `sqlite-vec` 0.1.9 (optional platform deps; its CJS entry resolves
  `sqlite-vec-<os>-<arch>/vec0.so` by a computed string, so Next's tracer cannot see it),
  `umap-js` 1.4.0, `d3-force` 3.0.0 + `@types/d3-force`. Next 16 matches
  `outputFileTracingIncludes` keys with `picomatch(…, {contains:true})`, so a `"/**/*"` key applies
  to every route.
- **sqlite-vec facts verified in Session 1** (scratch DBs, the laptop build, a local linux image and
  the box):
  - A `TEXT PARTITION KEY` works (`kind`), including in KNN (`AND kind = ?`), so no fallback is needed.
  - `k = ?` may be a bound parameter.
  - vec0 rejects a REAL for the `chunk_id` primary key and for INTEGER metadata, and better-sqlite3
    binds every JS number as REAL, so **inserts must bind them as `BigInt`**. Filter values in a
    KNN `WHERE` accept plain numbers.
  - vec0 preallocates vectors in 1,024-slot blocks per partition, about 10 MB at 2,560-d. An
    empty table costs nothing; a partition's first vector costs one block.
  - Next's server imports sqlite-vec's ESM entry (`index.mjs`), and the tracer ships only that
    file.
  - The tracing include landed as the glob `./node_modules/sqlite-vec-*/**`, which covers
    linux-x64 in the image and darwin-arm64 in local builds.
  - `sqlite3` CLI `.backup` and `PRAGMA journal_mode=DELETE` work with vec0 shadow tables present.
- **Verified in Session 2** (the full index on the laptop, a read-only snapshot, the box):
  - **vec0 INTEGER metadata rejects NULL** ("Expected integer for INTEGER metadata column
    project_id, received NULL"). Knowledge docs about no single project (overview, themes, FAQ) are
    stored with `project_id = 0` in `vec_chunks`. `chunks.project_id` keeps the NULL, and no project
    has id 0, so a KNN filtered by a real project never matches them.
  - vec0 also supports `UPDATE` of a metadata column, `SELECT chunk_id, embedding` read-back (a raw
    little-endian float32 blob), and `DROP TABLE` + recreate inside a transaction (it rolls back
    cleanly). `embed --rebuild` relies on the last two.
  - The full index is 5,579 chunks at 1,087 sessions and took 2 min 15 s at ~41 chunks/s (batch 32 ×
    concurrency 2, 173 requests, 0 failures). This session's syncs then added 30 sessions, for 5,767
    chunks at 1,117 sessions (still 8 vec0 blocks). Actual size:
    vec0 = 80.5 MB (8 blocks: session 6, project 1, knowledge 1), `chunks` 9.3 MB, `chunks_fts`
    2.8 MB, so `data/star.db` 12 → ~110 MB.
  - Node's `fetch` reaches Wanda even without `NODE_EXTRA_CA_CERTS`, and so does `curl` without
    `-k`. TLS is no obstacle for the Finder-launched sync.
- **Verified in Session 3** (the laptop DB, a read-only snapshot, the dev server):
  - **FTS5 `snippet()` returns NULL on contentless tables.** That covers `chunks_fts` and also
    `sessions_fts`, so the old `/search` never showed a snippet. Search builds snippets in JS
    (`highlightSnippet`). `chunks_fts` stays contentless: an external-content table answers
    `COUNT(*)` from `chunks`, which would blind `embed.ts`'s drift check.
  - **KNN costs.** About 15 ms over the session partition (5.5k × 2,560) and about 1.5 ms over
    project or knowledge. A KNN with no `kind` constraint also works (18 ms), but the per-kind form
    was kept. `SELECT embedding FROM vec_chunks WHERE chunk_id = ?` accepts a plain number (reads
    don't need BigInt), and so do a subquery and `IN`.
  - **An OR query with a one-letter prefix term is cheap.** `"I"*` matches 5,605 of 5,767 chunks and
    the query still runs in about 7 ms.
  - **Query embedding** takes about 380 ms warm from the laptop and about 1.4 s cold (first call in
    a process). Hybrid totals about 420 ms, with BM25 at 1–25 ms and the three KNNs at 25–30 ms.
  - **There is no `star` project.** `config/portfolio.json` `skipEntries` excludes this repo, so
    `getProject("star")` is undefined and none of Star's own sessions are ingested. Sessions 8
    (`--project star`), 9 (hub list), 10 (`findPath('star', …)`, `/graph?project=star`) and 12 ("How
    is Star connected to LM Studio?") name it. They need a substitute project, or Kam decides to
    index Star (see TRACKER open items).
- **Verified in Session 4** (the laptop DB, the dev server, the box):
  - **Card calibration.** Random pairs of session cards have a median cosine similarity of 0.35
    (p5–p95 0.24–0.51); project cards 0.44 (0.28–0.63). A session's nearest neighbour has a median
    of 0.72 (0.60–0.85), and its 6th nearest 0.62. The UI's similarity tooltips quote these.
  - **Card vs centroid** similar sessions overlap 2/6 (212), 4/6 (562) and 5/6 (773). Cards are
    enrich's value-language, so their neighbours share an outcome. The centroid's neighbours share a
    subject.
  - **Copilot payloads.**
    - `search_sessions`: 20 hits with ≤ 500-char excerpts are 12–14 KB raw, so the top 10–12
      survive `RESULT_CAP` (8,000).
    - `search_knowledge`: 5 sections are 4.4–6.9 KB.
    - Knowledge sections: 153, median 629 chars, 21 over 1,500 (all 9 theme sections), max
      3,753. Whole docs: median 3,572, max 8,478.
  - **The container embeds queries through Wanda:** `/search` and the copilot run hybrid on the box
    with no fallback notice.
  - **`controller.enqueue` after a stream's `cancel()` throws** ("Controller is already closed").
    The copilot route's `finally` would hit it after a client Stop: a pre-existing issue, recorded
    as a TRACKER open item.
- **Verified in Session 5** (the eval and labs on the laptop DB, plus scratch copies re-indexed offline):
  - **The eval set**: 45 questions, validated by Kam on 2026-09-18, spanning 26 projects.
    - Wording: 25 paraphrase, 14 exact, 6 keywords. Four twin pairs ask the same thing both ways.
    - 108 expected items (86 sessions). 8 questions expect only a project or a knowledge doc.
  - **Hybrid against the old search.** Hybrid recall@10 is 0.88 against `keyword-doc` 0.44, +0.44
    [+0.31, +0.57] as a paired bootstrap interval; sessions only, 0.90 against 0.55. MRR is 0.83
    against 0.42.
  - **Hybrid against semantic.** They are indistinguishable on this set: recall@10 +0.00
    [−0.05, +0.06], MRR −0.03 [−0.11, +0.06], hit@5 0.89 against 0.96.
  - **Fusion knobs.** Anything that turns BM25 down (rrf-k 5–10, weights 1,3, depth 20) lifts
    hybrid's top 5 a little. rrf-k 10: recall@5 +0.07 [+0.00, +0.14]. Weights 2,1 hurt: recall@10
    0.77.
  - **Weak spot: "what is X" questions.** A project or doc crowds out behind its many sessions
    (q41).
  - **Storage** (semantic top 10 compared with float32):
    - int8 scaled per vector: 0.998, 20 MB; the `'unit'` range: 0.973.
    - binary: 0.829, 2.7 MB; binary → int8 rescore of 100 candidates: 0.996, 23 MB.
    - MRL at 1024 / 512 / 256: 0.88 / 0.80 / 0.68.
    - vec0 `chunk_size=256`: 80 → 60 MB at no accuracy cost.
    - The non-vector part of `star.db` is 24.2 MB (`dbstat`).
  - **1024 dims end to end** (`embed --rebuild` on a copy): hybrid can't be told apart on the eval.
    At 256, hybrid recall@10 −0.06 [−0.12, −0.01].
  - **Truncation inflates cosines**: +0.013 at 1024. A session's nearest card moves 0.72 → 0.74 at the
    median, and 14% of Similar neighbours change.
  - Dropping the `changes` sections (−1,142 chunks) changes nothing beyond noise.
  - The eval runs in ~8 s cold (embedding 45 questions) and ~4 s cached. `lab:quant` and `lab:mrl`
    take ~4 s each.
- `tsx` scripts do **not** load `.env.local` (only `next dev` does).
- `globals.css` had only `--cell-0..4` + `--accent`/`--good`. Session 6 added `--series-1..8`
  (eight, not the ten first planned: the `dataviz` skill caps categorical hues at eight); the
  `--kg-*` tokens come in Session 10 (pick hues with the `dataviz` skill against `#0d0d0d`).
- **Verified in Session 6** (the laptop DB, a read-only production snapshot, the box):
  - **The atlas costs seconds.** 1,275 card vectors: exact kNN 1.3 s, UMAP 500 epochs 1.7 s,
    k-means++ < 0.1 s; `npm run atlas` 3.4 s without labels and ~12 s with 13 Wanda labels
    (`chat`, 4 at a time). `--level chunks` (5,767 points) takes 33 s, 26 s of it the exact kNN.
  - **Seeded end to end:** two runs on the same DB give byte-identical `atlas_points`. umap-js takes
    a `random` function and draws every random number through it (random init, no spectral step).
  - **What UMAP keeps here:** 46.8% of each point's 15 nearest (2,560-d) are among its 15 nearest on
    the map (random: 1.2%); far distances correlate at Spearman ρ 0.34 (0.12 at chunk level).
    Clustering on the map gives contiguous regions (97.3% of a point's map neighbours share its
    cluster); clustering in 2,560-d gives 80.8%.
  - **The embedding space is project-shaped:** 67% of an item's 15 nearest neighbours are from its
    own project (5% by chance), and 7 of 13 clusters are ≥ 90% one project. Part of it is the context
    header (`{project} ({slug}) · …`) that every card chunk starts with.
  - **Palette:** the dataviz dark categorical hues pass on `#0d0d0d` for adjacent pairs (CVD ΔE ≥ 8.4,
    normal ≥ 19.3, all ≥ 3:1) and fail all-pairs; pairwise, 9 of 28 pairs fail the hard gates and 2
    sit in the CVD floor band (`CLASH` / `FLOOR` in `src/lib/atlas/palette.ts`).
  - **Page weight:** `/atlas` is ~350 KB of HTML (75 KB gzipped) for 1,275 points; 1.4 MB at chunk
    level.
- **Verified in Session 8** (graph extraction on Wanda, the laptop DB):
  - **`qwen3.8-27b` decodes at 15–18 tokens/s per request**, much slower than the plan's "~70–100 min"
    assumed. A session's reply is ~1,000–1,500 completion tokens, so one request takes 30–80 s, and 8
    in flight give ~147 completion tokens/s in all, one session every 7.4 s. The batch of 1,067 sessions took
    131 min with 0 failures (1.80 M prompt + 1.16 M completion tokens); the whole corpus takes about 2¼ h.
  - **`response_format: json_schema` with `strict: true` works through the LiteLLM gateway**, including
    `enum`, `minLength`/`maxLength` and `maxItems`, with no 400s. Under the grammar the model still
    pretty-prints its JSON (~20% of the characters are indentation). "Write compact JSON" in the system
    prompt changed nothing.
  - **Quotes are nearly always verbatim under the schema.** The quote-drop rate is 1.4% over the
    batch (150 of 10,842). 122 of the failures are elisions ("…"), which aren't verbatim. Most of the
    rest quote the prompt's header. A re-ask at temperature 0.1 gives a slightly different reply.
  - **Privacy in the corpus.** 17 sessions hold email addresses, some `user@host` ssh targets
    (`admin@gx10`), one dev DB connection string with a password, and one truncated Hugging Face token.
    The validator's screen covers all four (`hasPersonalData`).
- **Verified in Session 9** (entity resolution over the 1,117 kg-v1 rows, the laptop DB):
  - **Cosine measures topic, not identity.** Inside one type, short names of related things sit very
    close: "Qwen3-Next-80B-A3B-Instruct" / "Qwen3.6-27B" 0.985, "OpenAI-style API" / "Qwen3.6-27B-FP8"
    0.967, AIBPT.md / AIBPT2.md 0.995. A threshold alone can't separate them; the lexical guard
    (words, containment, numbers, "X-compatible is not X") refused 66 pairs above their thresholds.
  - **Co-occurrence is the strongest negative evidence.** At the plan's thresholds, 20 merges joined two
    things one session names both of, and all 20 were wrong (ClubStore / PgClubStore, "Services we
    provide" / "Services we consume"). The guard blocks no right one.
  - **Precision by construction step** (every merge read; "the same thing as the portfolio talks about
    it"): plan thresholds 75/110 (68%), + co-occurrence 75/90, + Component 0.88 / Concept 0.86 55/65,
    + "X-compatible" 55/64 (86%, the method alone), + 9 `split` pairs 55/55. Component precision is flat
    (~84%) from 0.86 to 0.90: its errors are siblings ("Create Node modal" / "Edit Node modal").
  - **The 20-sample** (seed 7, final 55 merges): 20/20 by my reading; a blind second rater (fresh Claude,
    no tools) gave 12 same, 7 borderline (granularity: model family vs size, a checkpoint, a recurring
    problem), 1 different ("uvicorn backend" / "uvicorn").
  - **Recipes change what a threshold means.** At the same thresholds, `name` gives 153 merges and
    `name+type` 305 (vs 55 for `full`): a short `"Type: name"` string shares its prefix with every unit.
    "FTS rebuild" / "FTS drop" is 0.575 by name, 0.790 with the type, 0.847 with descriptions.
  - **Embeddings aren't bit-stable.** Of 7,665 texts embedded twice, 2,460 came back identical and the
    rest drifted by up to 6e-4 (1 − cos). A cold rebuild gave the same nodes, edges and mentions;
    only the `embed:<cos>` labels moved.
  - **Cost.** 7,665 unit texts, 120 requests of ≤ 64 at concurrency 4, ~84 s (~91 texts/s); a warm build
    is ~2.5 s. 54,536 candidate pairs (top-10 per unit, blocked by type and project).
  - **The tech labels mix identities and categories.** `KEYWORD_TECH` maps Playwright → Testing and
    Traefik / Caddy → Reverse Proxy; 49 LLM Technology names (270 mentions) are members of a category
    label, and only 3 are spelling variants of a label.
  - **Project names are messy.** Three projects are called "CLAUDE.md", "Astrolabe" is one project's
    name and another's slug, and names carry descriptions ("Capacity Crunch - playable walkthrough
    demo"). A session's own project name wins over every alias (the validator's rule).

## 2. Target architecture

```
ingest ──► enrich ──► knowledge:sync ──► embed ──► atlas ──► graph:extract ──► graph:build ──► push:db
(scan)     (LM Studio)  (knowledge/)      (Wanda     (umap-js   (Wanda qwen3.8-27b,  (deterministic +   (rsync)
                                          embeddings) + k-means)  resumable kg_raw)    resolved edges)
                                                │
star.db gains:  chunks + chunks_fts + vec_chunks(vec0)   atlas_points + atlas_clusters   kg_nodes/aliases/edges/mentions/raw + kg_nodes_fts
runtime reads:  src/lib/search.ts (BM25 + KNN + RRF)     /atlas island                   /graph, /graph/[id], copilot graph tools + GraphRAG-lite
lab/lora/:      synthetic Q/A + RAFT dataset from star.db → mlx_lm.lora → 4-arm eval on eval/questions.jsonl → LM Studio → copilot
```

Every new table ships **inside `data/star.db`**; nothing new is written at runtime. Every new
pipeline step is resumable and gated in `scripts/sync-data.sh` ("only run when there is something
to do"), and the whole chain still degrades gracefully when Wanda is unreachable (keyword-only
search with a visible notice; sync warns and continues).

### Shared plumbing (Session 1)
- `src/lib/llm/client.ts` — factored out of `scripts/enrich.ts`: `Endpoint {baseUrl, model, apiKey?}`,
  `postJson()` (Bearer auth, `AbortSignal.timeout` + `anySignal()` moved from `src/lib/copilot/llm.ts`),
  `withRetry()` (enrich's backoff: fatal 4xx rethrow, else `min(2000·2^(n-1), 15000)`), `pool()`,
  `chatOnce()` (strips `<think>`), `parseJsonReply()`, `tidyError()`, `embedBatch()` (POST
  `/embeddings`, sort by `index`, assert equal lengths). `enrich.ts` keeps only the LM-Studio-specific
  `modelStates/pickModel/warmUp` + prompts; its behaviour stays byte-identical.
- `src/lib/llm/config.ts` — `getEmbedConfig()` with the precedence pattern of
  `src/lib/copilot/config.ts`: `EMBED_URL → embeddings.baseUrl → COPILOT_LLM_URL`,
  `EMBED_MODEL → embeddings.model → "qwen3-embedding-4b"`, `EMBED_API_KEY → COPILOT_API_KEY`,
  `EMBED_DIMS → embeddings.dims → 2560`, query timeout `EMBED_QUERY_TIMEOUT_MS → 8000`;
  `getChatEndpoint()` (Wanda `copilot` block by default). New `config/portfolio.json` block
  `"embeddings": {baseUrl, model, dims: 2560, batchSize: 32, concurrency: 2, timeoutMs: 180000}`.
  `docker-compose.yml` gains `- EMBED_MODEL=qwen3-embedding-4b` (URL/key fall back to the copilot's).
- `src/lib/llm/embed.ts` (runtime-safe) — `DEFAULT_QUERY_INSTRUCT` as a code constant (laptop and
  container must agree), `embedDocuments(texts)`, `embedQuery(q)` (instruct prefix, LRU 256, 8 s
  timeout), `truncateAndNormalise(v, dims)` (MRL), `toBlob`/`fromBlob` (copy — never alias Node's
  Buffer pool), `EmbedUnavailableError`.
- `scripts/lib/env.ts` — `loadLocalEnv()` = `process.loadEnvFile(".env.local")` if present (real env wins); never imported from `src/`.
- `src/lib/md-sections.ts` — `splitSections()` moved out of `src/lib/copilot/help.ts` (help.ts imports it).

### Vector layer (Sessions 1–2)
```sql
CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL,            -- 'session'|'project'|'knowledge'
  ref_id INTEGER NOT NULL, project_id INTEGER,           -- parent row id; owning project
  section TEXT NOT NULL, seq INTEGER NOT NULL DEFAULT 0, -- 'card'|'summary'|'decisions'|'next'|'changes'|'<## heading>'|'intro'
  is_card INTEGER NOT NULL DEFAULT 0,                    -- 1 = representative chunk per parent
  text TEXT NOT NULL, text_hash TEXT NOT NULL,           -- exactly what was embedded; sha256 = resumability key
  token_est INTEGER NOT NULL, date TEXT, embedded_at TEXT, embed_model TEXT,
  UNIQUE(kind, ref_id, section, seq));
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, section, content='');   -- rowid = chunks.id
CREATE VIRTUAL TABLE IF NOT EXISTS vec_chunks USING vec0(
  chunk_id INTEGER PRIMARY KEY,                          -- = chunks.id (rowid-aligned like the FTS tables)
  embedding FLOAT[2560] distance_metric=cosine,          -- dims from config at creation
  kind TEXT PARTITION KEY,                               -- ≤12 chars; if text partition keys prove unsupported, make it a metadata column
  project_id INTEGER, is_card INTEGER, ref_id INTEGER,   -- metadata → usable in KNN WHERE
  +section TEXT);                                        -- auxiliary (>12-char text must not be metadata — 0.1.9 bug area)
```
`getDb()` loads sqlite-vec on **every** connection (readonly too) inside try/catch; `vecAvailable()`
and `hasVecIndex()` let the runtime degrade. As built in Session 1, `hasVecIndex()` means "`vec_chunks`
exists **and** holds at least one vector", memoised on the DB file's mtime (main file + `-wal`).
`initSchema` creates `vec_chunks` at `getEmbedConfig().dims`. `rebuildChunksFts()` mirrors
`rebuildFts()`. Vectors are never rebuilt wholesale: the hash reconcile in `scripts/embed.ts` is the
rebuild, and `--rebuild` (dims/schema change) re-reads vectors from the old table. Size (measured in
Session 2): 5,579 × 10 KB = 54.5 MB of floats, stored in 8 blocks of 1,024 slots = 80.5 MB. With
`chunks` and `chunks_fts` the DB grows 12 → ~110 MB. `project_id` is 0, not NULL, in `vec_chunks`
for knowledge docs without a project (vec0 metadata can't be NULL).

Chunking (`src/lib/chunking.ts`, pure): every chunk = one-line context header + blank line + body.
As built, the 3,000-char cap covers the whole text, header included. Longer bodies split on
`\n\n` → `\n` (keeps list items whole) → sentence end → hard cut, into parts of even size, with
the header re-applied and `seq` numbering the parts. A card whose session has no headline uses
the summary's first ~300 chars, not just its first sentence.

| kind | section | header | body | card |
|---|---|---|---|---|
| session | `card` | `{project_name} ({slug}) · {title} · {date}` | headline + value_bullets (fallback: first sentence of summary) | ✓ |
| session | `summary` / `decisions` | header ` — Summary` / ` — Decisions` | the field | |
| session | `next` | ` — Remaining work & resumption` | remaining_work + resumption | |
| session | `changes` | ` — Changes` | `- {description ‖ path}` first 40 | |
| project | `card` | `{name} ({slug}) · {category}` | tagline, `Tech: …`, overview, description (+ readme_excerpt if distinct) | ✓ |
| knowledge | `intro` / `## heading` | `{title} ({kind}, {project}) — {heading}` | via `splitSections()` | first only |

### Retrieval layer (Sessions 3–4)
`src/lib/search.ts`: `search(q, mode, opts)` → `{effectiveMode, hits: UnifiedHit[], notice?, timings}`;
`keywordChunkSearch` (chunks_fts, OR query, `bm25(chunks_fts, 1.0, 3.0)`, `snippet(…)`, LIMIT 60);
`vectorSearch` (`WHERE embedding MATCH ? AND k = 60 AND kind = '…' [AND project_id = ?] [AND is_card = 1]
ORDER BY distance` — `k` is a validated integer literal; partition key only supports `=`, so one
KNN per kind merged by distance); `rrfFuse(lists, k=60)` (`Σ 1/(60+rank)`; parent score = max over
its chunks; provenance = the argmax chunk); `groupToParents`; `similarItems(kind, id, {limit 6,
strategy card|centroid})` (sync, no network). `ftsQuery(q, "and"|"or")`; doc-level searches rerun
with OR when AND finds nothing. Degradation → `effectiveMode: "keyword"` + notice, never a 500.

As built in Session 3:

- **Fusion.** `rrfFuse` takes *named* lists (`{ bm25, vec }`), and `FusedChunk.ranks` is a
  `Record<string, number>`, so Session 12's graph list is one more key. `SearchOpts.rrfK` (and the
  CLI's `--rrf-k`) exposes k; the default is unchanged.
- **Hit shape.** `UnifiedHit` is a union discriminated on `kind`, with a typed `row` (`SessionRow` /
  `ProjectRow` / `KnowledgeRow`, which gained `id`). `Provenance` also carries `seq`. `rrf_score`
  is null outside hybrid mode.
- **Snippets.** `ChunkHit` has no snippet: the keyword `snippet()` is NULL on contentless tables, so
  `Provenance.snippet` is made at grouping time, for the displayed hits only. It is the
  `highlightSnippet` window over the markdown-stripped chunk body, with `<mark>` tags, or the body's
  first ~200 characters when no query word is in the body. It is not the raw chunk body: read that
  with `SELECT text FROM chunks WHERE id = provenance.chunk_id` + `stripHeader`.
- **Search flow.** In hybrid mode `search()` runs BM25 while the query embedding is in flight. A
  failing KNN (e.g. a width mismatch) degrades like an unreachable endpoint, and an unknown project
  slug returns no hits with a notice.
- **Doc-level search.** `searchSessions` filters by project in SQL, before the LIMIT, so the OR
  fallback sees what the caller sees. `getProjects` applies its filters before deciding on the
  fallback.

As built in Session 4:

- **Similar items UI.** `SimilarBlock` (`src/components/Similar.tsx`) uses `similarItems` with the
  default `card` strategy, and `find_similar` does too, so the page and the copilot agree.
  - Sessions render through `SessionItem`'s `aside` slot; projects as a card grid.
  - The similarity badge is `<Badge end>`. `.tip-end` opens a right-end tip leftwards.
- **Copilot tools** (`src/lib/copilot/tools.ts`). `runTool` is async and awaits inside its
  try/catch.
  - `search_sessions` → `{count, mode, notice?, sessions:[{id, title, date, project, headline,
    section, snippet}]}`. The snippet is `excerpt(chunkBody(chunk_id), q, 500)`: plain text around
    the query's words.
  - `search_knowledge` → `{count, mode, notice?, results:[{slug, kind, title, project, section,
    content}]}`. The content is the matched section via `knowledgeSectionText`: markdown when it is
    ≤ 1,500 characters, else an excerpt. The budget shrinks until five fit `RESULT_CAP`.
  - `find_similar {kind, id?, slug?, limit?}` → `{kind, source, note, similar:[…]}`. Sessions give
    `{id, title, date, project, headline, similarity}`; projects give `{slug, title, last_session,
    category, headline, similarity}`.
  - `searchKnowledge` (doc-level FTS) no longer has a caller. It stays as a keyword baseline for
    the eval.
- **Section names.** `knowledgeSections` / `knowledgeSectionText` in `src/lib/chunking.ts` are the
  one source of knowledge-chunk section names ("intro", heading, "Heading (2)"). The index, the
  `/search` "Read this section" and the copilot all read through them.

### Eval (Session 5)

As built:

- **`eval/questions.jsonl`**: one JSON object per line, `#` comment lines. The format is documented
  in `eval/questions.example.jsonl`. A session is resolved by its file (relative to the scan root, or
  `git://…`) before its id.
- **`scripts/lib/eval-set.ts`**: `loadQuestionSet`, `questionVectors` (cache in
  `eval/.cache/embeddings.json`, keyed by model + `queryText`), `scoreRanking`, `meanScores`,
  `vecTableDims`.
- **`scripts/eval-retrieval.ts`**:
  - four systems in two scopes: all kinds, and sessions only;
  - reporting: the tag tables and a paired `bootstrap` (2,000 resamples, seed 42) against hybrid;
  - `--compare`: deltas plus paired intervals across runs;
  - output: `eval/results/<date>[-label].json`, one question per line.
- **`search()` gained two knobs**: `SearchOpts.queryVector` (skip `embedQuery`) and
  `SearchOpts.weights` → `rrfFuse(lists, k, weights)`. Both default to the old behaviour.
- **Labs.** `scripts/lib/vec-lab.ts` builds the scratch tables. `lab:quant` and `lab:mrl` work in
  in-memory vec0 copies only.
- **`embed.ts`** records `meta.embed_sections` right after the reconcile, so a run that only drops a
  section still records it.

### Atlas (Session 6), Graph (Sessions 7–12), LoRA lab (Sessions 13–15)
Designed in full in §5 (each session's Do list is the spec).

As built in Session 6:

- **`scripts/atlas.ts`** reads the card vectors, computes the exact 15-NN graph by dot product and
  hands it to umap-js (`setPrecomputedKNN`, self first at distance 0) instead of umap-js's approximate
  NN-descent. The layout is turned to its principal axis and scaled into [0, 1] with one factor.
  Clusters are numbered by size. Labels come from the copilot's chat endpoint (`getChatEndpoint`,
  `disableThinking`, 400 tokens, temperature 0.2) and are reused when a new cluster's members are
  ≥ 90% (Jaccard on chunk ids) an old cluster's; `--relabel` forces new ones. Duplicate names are
  re-asked. A failed label falls back to the cluster's top project names (`model = 'fallback'`).
  `meta.atlas_params` records n, k, seed, space, the UMAP settings, inertia and both preservation
  numbers.
- **Colour** (`src/lib/atlas/palette.ts`, computed server-side and memoised per atlas build in
  `getAtlas`): cluster mode is map colouring over `--series-1..8`. Clusters touch when ≥ 2 point pairs
  lie within 0.015 map units; touching clusters get a hue pair that passes the validator's gates
  (tier 2), else its CVD floor band (tier 1), else a greedy minimum-clash pass. Category and project
  modes show one focus (the category's badge colour, or `--accent`) against `--cell-0`, the skill's
  answer to a scatter's three-colour cap. Month is the `--cell-1..4` ramp over the latest 12 calendar
  months with work. Search hits are ringed in `--ink`, because `--accent` is also `--series-1`.
- **`/atlas`** takes `q`, `color`, `project`, `category` and `cluster` (focus: the rest dimmed). The
  server decides every point's swatch, dimming, ring and drawing order; the island only paints. The
  project select shows only in project mode; category focus is picked from the legend.
- **`sync-data.sh`** runs `npm run atlas` after step 4 when `EMBED_RAN=1` or `atlas_points` is empty,
  and a failure only warns.

As built in Session 7 (graph schema + deterministic build):

- **`src/lib/kg/`**: `types.ts` (`NODE_TYPES`, `LLM_RELS` + `STRUCTURAL_RELS` = `RELS`, `REL_PAIRS`,
  `relAllows`, `PROJECT_SCOPED`, `RawExtraction`, `GraphSlice`), `schema.ts` (`KG_DDL` with CHECKs built
  from those lists, `initKgSchema` called from `initSchema`, `rebuildKgFts`), `norm.ts` (`normName`,
  `canonicalKey`, `normQuoteText`, `quoteScore`, `verifyQuote`). Read-only opens never create the kg
  tables, so Session 10's queries must return nothing on a DB without them (as `atlas/queries.ts` does).
- **`normName`** beyond the spec: accents are dropped (NFKD, strip marks) and `x.js` / `x js` fold to
  `xjs`, which is what makes Next.js / NextJS / nextjs one key. Trailing dots and hyphens are trimmed.
  `canonicalKey` throws for a project-scoped type without a slug.
- **`verifyQuote(quote, text | {field: text})`** returns `{ok, field?, score}`: substring after
  `normQuoteText`, else the best ordered-token LCS over windows of ⌈m / 0.8⌉ tokens (`QUOTE_LCS_MIN`).
- **`scripts/build-graph.ts`**: Project keys are `Project:<slug>` (names collide: two "Summit"s, two
  Matomos). Technology nodes are the labels *in use* in `projects.tech` ∪ `sessions.tech` (57), not all of
  `TECH_LABELS` (69, incl. unused ones like Rust). Aliases compete by tier (Project: slug > name > group >
  link text; Technology: label > keyword surface expanded from the `KEYWORD_TECH` regexes); a same-tier
  tie between nodes drops the alias and prints it (6 today). `degree` = distinct neighbours over edges
  whose both ends are entity nodes (documents get 0). `evidence_count` = supporting sessions (tech),
  links (link), 1 (fk), 0 (group/fork). It self-checks every count and exits 1 on a mismatch.
- `package.json`: `graph:build`, `graph:extract` (a stub echo until Session 8), `graph`, `lab:kg-norm`.

As built in Session 8 (graph extraction):

- **`scripts/extract-graph.ts`** (`npm run graph:extract`).
  - The worklist is the sessions without a `kg_raw` row for `PROMPT_VERSION` (`kg-v1`), by date.
    `--force` takes every session in scope, and a success upserts the row.
  - Each request is `chatComplete` with `response_format: json_schema` (strict), thinking off,
    temperature 0.1, `max_tokens` 2000, a 180 s timeout and 3 attempts. A reply that doesn't parse
    is asked once more at 4000 tokens.
  - Flags beyond the spec: `--session ID` (for `--dry-run` on a chosen session) and `--stats` (an
    offline report over all rows: drop rates, downgrades by original rel and type pair, entity types,
    the Technology-label share, tokens).
  - Guards: a `GET /models` preflight fails fast off the VPN, more than 25 sessions against a local URL
    are refused, and `--project star` says why there is no such project.
- **Input.** Title, headline, then summary ≤ 3,000, decisions ≤ 2,000 and remaining work ≤ 1,000
  characters. Unused budget rolls forward, and what is left at the end goes back to any section that
  was cut. A cut ends on a line or sentence break when one falls in the last 20% of the budget.
- **The prompt.** The system prompt is in the script. Its relation lines are rendered from
  `REL_PAIRS`, so the prompt and the validator share one table. There is no "projects named in this
  log" hint: project names match generic words ("network", "remote", "management", "CLAUDE.md") in
  other projects' sessions far more often than they name a project.
- **`validateExtraction`** (`src/lib/kg/norm.ts`, pure, with `hasPersonalData` and
  `EXTRACTION_LIMITS`; 13 new cases in `lab:kg-norm`, 37 in all). It runs in this order:
  1. It cuts the arrays to the limits.
  2. It coerces names and types: markdown and wrapping quotes are removed, and an npm scope's `@` is
     dropped (`@scope/pkg` → `scope/pkg`).
  3. The privacy screen: emails, `user@host`, credential-shaped tokens (incl. `hf_…`), names with a
     `gitAuthors` local-part as a word, and `ban` (plain or `Type:name`). These are counted, never stored.
  4. `verifyQuote` against the fields sent.
  5. Endpoints by `normName`. The project's name or slug is the Project. Otherwise an endpoint is
     created when `REL_PAIRS` allows one type there.
  6. Self-loops and exact repeats are dropped. A pair the relation doesn't allow is kept as RELATES_TO
     with `was`.
  7. Entities are kept when a relation uses them, the text names them, or they are a Decision or a
     Problem.
- **`kg_raw.json` is a `StoredExtraction`** (`types.ts`): `{entities, relations: [{src, rel, dst,
  quote, field, was?}], dropped: [{src, rel, dst, quote, why, score?}], stats}`. Relation endpoints
  are the entities' display names. `dropped_relations` counts quote failures only. A session with less
  than 80 characters of text gets an empty row with `model = NULL`. There are none today.

As built in Session 9 (entity resolution):

- **`src/lib/kg/resolve.ts`** (pure; `resolveGraph(input, params, embed?)`). The seed/alias builders
  moved here from `build-graph.ts` (`projectAliasCandidates`, `techAliasCandidates`, `pickAliases`,
  `regexSurfaces`). The steps:
  - Seeds: projects (slug 0, name 1, name parts 2, group 3, link texts 4: `projectNameParts` reads
    "Capacity Crunch" out of "Capacity Crunch - playable walkthrough demo"), every `TECH_LABEL` with the
    KEYWORD_TECH surfaces that *spell* it (`isTechVariant`), and `seeds` from the overrides. A seed
    materialises when something resolves onto it.
  - Types: `ban` / `retype` overrides; a Project name off the catalog → ExternalSystem; a name that is
    its own project's slug or name, or another project's (with sessions) slug or name, → that Project;
    one type per name across Technology / ExternalSystem / Concept (a seed's type, else the majority).
  - Keys: seed alias (exact, then compact) → tech-map (a label plus versions / generic words only; a
    member of a category label stays itself with a `RELATES_TO`, source `tech`, edge to the label; a
    list-shaped multi-label name is dropped) → compact fold (`compactName`) → `merge` overrides →
    plural fold. Exact-key union-find makes units.
  - Embedding merge: `"{type}: {name} — {description}"` per unit, top-10 neighbours per type (and
    project for scoped types), most-similar first; merge when cos ≥ threshold and the lexical guard,
    the co-occurrence guard (cluster level), the seed rule (two seeds never merge), `split` and the
    12-unit cap pass. Every decision is a `PairDecision` in the report.
  - Assembly: display name = the most-used spelling (case-folded groups, `cleanDisplayName` strips
    `@`); description = the longest among the 3 sessions that mention the node most; edges per
    `(src, rel, dst)` with evidence = weight = distinct sessions and every quote a mention; Session →
    node `MENTIONS` edges (not to the session's own project); node mentions without a quote.
- **Thresholds** (`DEFAULT_THRESHOLDS`): Technology 0.92, ExternalSystem 0.88, **Component 0.88**
  (plan 0.86), **Concept 0.86** (plan 0.85), Problem 0.88, Decision 0.90.
- **`config/kg-overrides.json`**: `merge` `[["Project:meet", "Project:gx10-meet"]]`; `split` holds
  `"ExternalSystem:dev server"` (a single entry also skips the compact and plural folds) and 9 pairs,
  one per wrong merge found by reading all of them.
- **`scripts/build-graph.ts`**: the deterministic layer, then the LLM layer merged into it in the same
  wipe-and-rebuild transaction. A deterministic node keeps its `session_count` and dates and gains
  `mention_count` (and a description if it had none). An LLM relation that repeats a `tech` edge adds
  its sessions and quotes to it. `degree` still counts entity–entity edges only. `meta.kg_prompt_version`
  and `meta.kg_params` (thresholds, guards, recipe, model) are written. The report prints each step's
  counts, the `how` histogram (with cosine bands), nodes by type × origin (det / seed / llm), edges by
  rel × source, isolated %, the quote-verified rate, the top 20 by degree overall and with projects
  aside, and 14 self-checks. `kg-resolution.json` (the report plus every pair within 0.05 of its
  threshold) goes beside the DB.
- **Knobs**: `--threshold-<type>`, `--report-merges`, `--report-type`, `--no-lexical-guard`,
  `--no-cooccur-guard`, `--embed-recipe`, `--no-project-scope`, `--no-tech-map`, `--tech-map-members`,
  `--link-not-merge` (SAME_AS, source `embed`, added to `EDGE_SOURCES`), `--no-embed-merge`, `--no-llm`.
  A run with a knob also resolves with the defaults and prints both side by side.
- **`scripts/lib/embed-cache.ts`**: `data/kg-embed-cache.sqlite` keyed by (model, sha1 of the text),
  width checked; batches of `KG_EMBED_BATCH` (64) × `KG_EMBED_CONCURRENCY` (4). It holds ~78 MB for the
  default recipe; the `name` / `name+type` experiments took it to 232 MB of vectors.
- **Labs**: `npm run lab:kg-merges` (every merge, `--sample N --seed S`, `--outcome O`, `--node NAME`),
  `npm run lab:kg-resolve` (32 cases, pure, fake embedder).

As built in Session 10 (graph read API + node pages):

- **`src/lib/kg/queries.ts`**: an in-process cache of the whole graph (nodes + edges, keyed by DB
  mtime like `copilot/catalog.ts`). `resolveNode` tries `kg_nodes.canonical_key` before
  `kg_aliases.alias_key` (a node's own key isn't guaranteed to also be a stored alias), then falls
  back to `kg_nodes_fts`. `getGraphSlice({types, project, focus, depth, min, docs})` does an ego BFS
  when `focus` is given, or when `project` resolves to a node and no explicit `focus` is given;
  otherwise it's the induced subgraph of every node the filters keep. Capped at 400 nodes / 1,200
  edges: weakest edges drop first, then (if nodes are still over) the lowest-degree ones, with
  `truncated` reported either way. `project` needed two ids kept apart: `kg_nodes.project_id` is
  `projects.id` (used for the unrooted filter), while the ego-BFS fallback needs the project's own
  `kg_nodes.id` (via its canonical key) — the same value is not both.
- **`GraphNode`** (`kg/types.ts`) gained `mentionCount`/`firstSeen`/`lastSeen` (the schema always had
  the columns; Session 7's type just hadn't exposed them, and nothing else in the repo builds a
  `GraphNode` literal, so this was additive).
- **`/graph/[id]` and `/graph`** are plain server components with GET forms — no client JS on
  either, verified with `curl` (no JS engine at all). Both leave a slot comment for Session 11.
- **`--kg-*` tokens** (`globals.css`): fails the dataviz validator's all-pairs CVD gate at 8 hues,
  same as `--series` and the project category colours. Kept, because `NodeBadge` always pairs the
  colour with an icon and the type name — the same secondary-encoding argument `CategoryBadge`
  already ships under. The all-pairs gate is Session 11's problem (a force graph), not this one's.

As built in Session 11 (GraphView island):

- **`src/components/graph/GraphView.tsx`** is the only client island on the graph pages. d3-force
  lays the slice out *around the origin*, 300 ticks synchronously before the first paint (ticked to
  `alphaMin` instead under `prefers-reduced-motion`, which also turns dragging into plain ticks), and
  the canvas then fits that layout into its box with the same `fit()` model `AtlasMap` uses — so a
  resize changes the view transform, never the positions. The view is `{k, tx, ty}` applied with
  `ctx.setTransform`; the hover card is a positioned sibling with no transform anywhere near it.
- **Sizes are simulation units, capped past 2× zoom** (`grow = min(k,2)/k`). Radius
  `4 + 2·log2(1+mentions)` (+2 Project, max 22) and width `0.6 + 1.2·log2(1+weight)` (max 6) are the
  units `forceCollide` spaces nodes in, so k = 1 shows what the layout arranged; unclamped, k = 6
  made hubs discs and lit edges bands.
- **`src/app/graph/actions.ts`** returns *rendered* JSX (`createElement(NodeCard | EdgeCard, …)` from
  `src/components/graph/cards.tsx`), fetched 200 ms into a hover and cached by id client-side. Node
  descriptions and mention quotes are markdown and stay on the server, the `latest-actions.ts` rule.
- **`src/components/graph/tokens.ts`** holds `NODE_TYPE_TOKEN` / `NODE_TYPE_LABEL` / `nodeTypeColor`,
  so the island reads the `--kg-*` token names without pulling `NodeBadge`'s heroicons into the
  client bundle; `NodeBadge` re-exports them.
- **`getGraphSlice` gained `maxNodes`/`maxEdges`**, and `queries.ts` a `getEdge(id)` — an ego graph
  caps at 60 nodes, and an edge id alone had no reader for `edgeCard`.
- **The `--kg-*` all-pairs gate is still failed**, and the answer is the same as `CategoryBadge`'s:
  colour never carries identity alone. Hubs are labelled at rest, anything pointed at or zoomed to is
  labelled, every node is one hover from a card naming its type in words, and the server-rendered
  legend and table below the map are unchanged.
- **Two pre-existing defects surfaced**: a press on a node started a drag before it could be a click
  (fixed: a press that never moves is a click), and `kg_aliases` stores one surface twice for 48
  nodes (`docker-compose` under `Technology:` and `ExternalSystem:`), which made `/graph/<id>` emit a
  duplicate React key — the "also seen as" list now folds by surface.
- **`/graph`'s `types` accepts a comma-joined value** as well as the form's repeated params, so
  hand-written URLs (the lab note's exercises) resolve.

As built in Session 12 (graph copilot + GraphRAG-lite + pipeline):

- **`src/lib/kg/graphrag.ts`**: `buildGraphContext(sessionIds, {maxEntities, maxChars})` — pure
  reads over `queries.ts`'s cache, no LLM/network call. Used two ways: `search_sessions` always
  attaches it as `graph_context`; `COPILOT_GRAPHRAG=1` (off by default) additionally prefetches it
  from a round-0 hybrid search and folds it into the system prompt.
- **Three copilot tools** (`graph_neighbours`, `graph_path`, `entity_timeline`) read the same
  `queries.ts` functions the pages do (`getNeighbours`, `findPath`, `getEntityTimeline`,
  `resolveNode`); an unresolved name returns `candidates`, matching `resolveNode`'s own contract.
- **`hybrid+graph` (the eval) makes retrieval measurably worse, not better**: recall@10 0.88 → 0.75,
  MRR 0.83 → 0.59 on the 45-question set (both paired bootstrap intervals clear of 0), because the
  graph-expanded candidate list (6–30 items, unranked by relevance to the question) is fused with
  hybrid's own ranked list at equal RRF weight. This is the answer PLAN §3's fusion-parameters row
  said Session 12 would test, and it's also why `COPILOT_GRAPHRAG` stays off by default — see
  `docs/lab/08-graphrag.md`.
- **`sync-data.sh`'s graph step needed a real bug fixed to gate correctly**: `build-graph.ts` writes
  `kg_built_at` as `new Date().toISOString()` (`T`/`Z` separators); `ingest.ts`/`knowledge-sync.ts`
  (the latter newly instrumented this session) write their meta timestamps as SQLite's
  `datetime('now')` (space-separated). Plain bash string comparison would have always read a
  same-day space-separated stamp as "earlier" than a `T`-separated one, so the staleness check is
  computed over `datetime(value)` (SQLite-normalized), not the raw column.

## 3. Cross-cutting decisions & reconciliations

| Decision | Choice | Why |
|---|---|---|
| Embedding model | **Wanda `qwen3-embedding-4b`** for both index and query | Docs and queries must share a model; only Wanda is reachable from laptop *and* container. Nomic in LM Studio is a lab A/B model only. |
| Vector store | **`sqlite-vec` `vec0` inside `star.db`** | Real vector-DB concepts without breaking the one-file read-only deploy. |
| Vector storage precision | **float32, 2560-dim: kept after Session 5** (`EMBED_DIMS` unchanged) | 1024 ties on the eval, but at the chunk level 12% of the top 10 and 14% of Similar neighbours change, and cosines shift (+0.013), which breaks the tooltips' calibration. The container would need `EMBED_DIMS` in step. The 48 MB saved buys nothing at 105 MB. If size ever matters, int8 at full width is the better lever (0.998 of the top 10 at 20 MB), and so is vec0 `chunk_size=256` (−20 MB, lossless). See `docs/lab/05`. |
| Fusion parameters | **RRF k = 60, weights 1:1, depth 60: kept after Sessions 5 and 12**; `EMBED_SECTIONS` unset (all sections) | Vector-leaning settings (rrf-k 10, weights 1,3) lift recall@5 by ≈ 0.07, but the interval touches 0 on 45 questions, and the set is 25/45 paraphrases. Session 12's `hybrid+graph` (item-level RRF at equal weight) went the other way — recall@10 −0.13, MRR −0.24 — confirming equal-weight fusion isn't free to add a third, noisier list either; a weighted graph list is future work (`docs/lab/08`). Dropping `changes` bought nothing. |
| Pipeline order | ingest → enrich → knowledge:sync → **embed** → **atlas** → **graph** → push:db | Embed after knowledge:sync so one reconcile covers everything; `knowledge:push` = `knowledge:sync && embed && push:db`. |
| Query-time embedding in the container | Defaults to the copilot's URL + key (`EMBED_MODEL` is the only new env) | Zero compose surgery; container already trusts the CA. |
| Copilot tool schemas | **Unchanged** for existing tools; new tools added (`find_similar`, `graph_*`, `entity_timeline`) | The copilot's contract is frozen; implementations swap underneath. |
| Eval before atlas/graph | Session 5 precedes 6–12 | Its numbers decide storage size and fusion parameters that later sessions build on. |
| Graph nodes | Sessions and Knowledge docs are nodes too (`Session`, `Knowledge` types); doc types hidden by default in UI/path search | Uniform `/graph/[id]` and path search; no second entity model. |
| Node embeddings | **Not shipped** — laptop-only cache `data/kg-embed-cache.sqlite` (gitignored) | ~78 MB for the default recipe (the plan guessed 30–40) that the runtime never reads; the cache also makes builds reproducible (Session 9). |
| Entity merges | Physical by default, recorded in `kg_aliases.how`; `SAME_AS` only under `--link-not-merge` | A clean graph for users; the knob keeps the resolution visible for learning. |
| Entity-resolution settings (Session 9) | **Component 0.88, Concept 0.86**, the rest as planned; a lexical guard (words, numbers, "X-compatible is not X") and a co-occurrence guard; the tech-map aliases only spellings of a label (members get a `RELATES_TO` edge); wrong merges found by reading become `split` pairs | Every merge was read: the co-occurrence guard took precision from 68% to 83%, the thresholds and the hedge rule to 86%, and the splits pin the rest. Component precision is flat across thresholds (siblings), so 0.88 trades 18 right merges for 3 wrong ones on a precision-first view. Folding category members (Playwright → Testing) would be categorisation, not resolution (`--tech-map-members` keeps the literal rule). |
| `FORK_OF` | Only where an upstream is a catalog project (`config/kg-overrides.json` → `forkOf`) | `config.forks` has no upstreams; don't fabricate nodes. |
| Graph rendering | **`d3-force` + hand-rolled canvas** island (only new runtime dep) | ~25 KB, every colour a token; `react-force-graph-2d` stays the fallback with identical props. |
| Atlas rendering | Hand-rolled canvas island, `umap-js` at index time | Apple Embedding Atlas drags in Mosaic/DuckDB-WASM/Svelte for 1–6k points. |
| Atlas colour (Session 6) | **`--series-1..8`** (the dataviz skill's eight dark-surface hues) with **map colouring** for clusters; one-focus views for category and project; hits ringed in `--ink` | The skill allows eight categorical hues and three on an all-pairs scatter. Clustered on the map, regions are contiguous and labelled, so only touching regions need distinct, validated hues. |
| Atlas clustering space (Session 6) | **k-means++ on the 2D map** by default; `--cluster-space hd` stays an experiment | Map clusters are contiguous (97% vs 81%) and so can be labelled and coloured as regions. |
| LoRA base model | `mlx-community/Qwen3-4B-bf16` (1.7B for the smoke run); check for a newer small Qwen in `mlx-community` at session time and prefer it if the chat template matches | 1.7B drops link/tool formatting under light tuning; bf16 fuses to safetensors LM Studio's MLX engine loads directly. **Checked in Session 13** from its `config.json` (hidden 2,560 · 36 layers · MLP 9,728 · 32 q-heads / 8 kv-heads of 128): rank 16 over 7 projections × the last 16 layers is **14.7 M trainable params (0.37% of 4.02B), ~29 MB at bf16** — the roadmap's "≈ 30 M" was ~2× high, being the file size rather than the parameter count. **Session 14 checked `mlx-community` again and kept it**: the newest small Qwens there (`Qwen3.5-4B-bf16`, `Qwen3.5-2B-bf16`, 2026-03-02) are `Qwen3_5ForConditionalGeneration` — vision-language models with `vision_config`, image/video tokens and a multimodal chat template, so neither the template nor `mlx_lm.lora` matches, and §3's "otherwise" branch holds. Trained: `mlx-community/Qwen3-4B-bf16`, smoke on `mlx-community/Qwen3-1.7B-bf16`; mlx-lm reported **14.680 M trainable (0.365%)**, confirming the Session 13 arithmetic. See `docs/lab/09-lora.md`. |
| LoRA framing | RAG expected to win on facts; LoRA buys persona/format/vocabulary; RAFT-LoRA + RAG expected best; whole-session holdout | Ovadia et al. 2023 (arXiv 2312.05934), RAFT (arXiv 2403.10131). The hallucinated-link rate is the number to watch. |
| Python for the lab | uv-pinned CPython 3.12, never the system 3.14 | MLX wheel availability. |
| `/api/retrieve` | Dev-only route gated by `STAR_RETRIEVE_API=1`; never enabled in compose | The lab needs the app's real hybrid retrieval. |

No open decisions remain. A session that finds a genuinely new fork stops with ⛔ `Needs decision:`.

## 4. How the sessions work

Each session runs in a **fresh context window**. It (1) reads `PLAN.md`, `TRACKER.md` and its
`prompts/session-N.md`, confirming the prior session is ✅; (2) does its work inside its
Boundaries — never starting the next session's work early; (3) runs its **Verification gate** and
only proceeds on PASS; (4) writes the session summary to `.planning/sessions/` in the format the
`wrapup` skill defines (with the `**Roadmap:**` field), updates `TRACKER.md` (row → ✅, session-log
entry, open items), commits in one commit, and surfaces the next kickoff prompt. If a gate fails,
mark the row ⛔ with the blocker and **stop**. If it needs a decision this plan doesn't settle and
cannot ask, mark the row ⛔ with `Needs decision: <question — options>` and **stop**.

Long-running jobs (Session 8's Wanda extraction, 13's dataset generation, 14's training) are
launched **early** in their session and the non-dependent work proceeds while they run; a headless
(autopilot) session waits for them synchronously rather than ending its turn.

### The learning layer (part of every gate)

Star is also Kam's course in these techniques, so every session ships (or extends) a learning
note in `docs/lab/`, and the note is **not** an essay — it follows this template exactly:

1. **What & why** (300–600 words) — the technique, how it is built *in this repo* (file paths,
   function names), the design choices and what they trade off.
2. **Predict** — 2–3 questions to answer *before* running the lab script or the feature
   ("which of these two queries will semantic search rank higher, and why?").
3. **Try** — 2–3 concrete experiments with a command, a knob to change, and the observation to
   look for ("run `npm run eval -- --rrf-k 10` then `200`; which questions flip? explain").
4. **Quiz** — 5 short questions; answers folded in `<details>` blocks.
5. **Read** — 1–3 primary sources (the RRF paper, UMAP, the sqlite-vec docs, the Qwen3-Embedding
   report, Ovadia et al., RAFT, GraphRAG…), each with one line on what to take from it.
6. **Walk me through it** — a paste-ready prompt for a *fresh* Claude session:
   > "I'm learning <topic>. Read `docs/lab/NN-*.md` and the files it points to (<paths>). Walk me
   > through how it works in this repo one concept at a time: ask me to predict before you reveal,
   > show the exact code, and quiz me at the end. Don't change any files."

`docs/lab/README.md` is created in Session 1 (index of notes, a growing glossary, and "how to
study": the cadence below) and receives the cross-technique comparison in Session 15.

**Study cadence (recommended, not enforced):** run Sessions 1–6 one at a time with a 30-minute
lab hour after each — do the note's Predict → Try → Quiz, then the walkthrough prompt if anything
is fuzzy. Autopilot is fine for later phases; the notes still carry the template either way.
Sessions without a note of their own (4, 10, 11, 14) extend the relevant note's Try/Quiz sections.

> **Runtime profiles.** Each session carries a `Runtime:` line (model / effort) — advice for a human running it by hand (`/model`, `/effort`) and a contract for `/autopilot`, which applies it per session. When a run makes no tracker progress autopilot classifies it first — needs a human, environment failure, yielded early, or a genuine stall — and only a stall is escalated (same model at `max`, then the next model up). Each session's log entry records the `Runtime:` it actually ran at.

## 5. The 15 sessions

### Session 1 — Foundations + canary deploy

**Objective:** Land the shared LLM client, the embeddings config, and sqlite-vec wired end to end
(laptop *and* container) before a single vector exists, so every later session builds on proven plumbing.

**Do:**
1. `src/lib/llm/client.ts` — factor `pool/postChat→postJson/chatOnce/withRetry/parseJsonReply/tidyError/sleep` out of `scripts/enrich.ts`, add Bearer auth, `AbortSignal.timeout` + `anySignal()` (move it from `src/lib/copilot/llm.ts`, which imports it back), and `embedBatch()`. Refactor `enrich.ts` to import them; keep `modelStates/pickModel/warmUp`, the prompts, `ENRICH_*` env and the 2× retry exactly as they are.
2. `src/lib/llm/config.ts` (`getEmbedConfig`, `getChatEndpoint`), `src/lib/llm/embed.ts` (`DEFAULT_QUERY_INSTRUCT`, `embedDocuments`, `embedQuery` with LRU + 8 s timeout, `truncateAndNormalise`, `toBlob`/`fromBlob`, `EmbedUnavailableError`), `scripts/lib/env.ts` (`loadLocalEnv`), `src/lib/md-sections.ts` (`splitSections` moved; `help.ts` imports it). Add the `embeddings` block to `config/portfolio.json`.
3. `npm i sqlite-vec@^0.1.9` (+ `@types` if needed); `src/lib/db.ts`: `loadVec()` on every connection incl. readonly, `vecAvailable()`, `hasVecIndex()`, `createVecTable(db, dims)`, the `chunks`/`chunks_fts`/`vec_chunks` DDL in `initSchema` (vec table only when the extension loaded), `rebuildChunksFts()`. Verify text partition keys work in a scratch DB; fall back to a metadata column if not.
4. `next.config.ts`: `serverExternalPackages: ["better-sqlite3", "sqlite-vec"]`; `outputFileTracingIncludes["/**/*"] = ["./node_modules/sqlite-vec-linux-x64/**", "./node_modules/sqlite-vec-linux-arm64/**"]`. `Dockerfile` build stage after `npm run build`: a `RUN node -e "…sqliteVec.load(db); vec_version()…" && test -f .next/standalone/node_modules/sqlite-vec-linux-$(node -p process.arch)/vec0.so` smoke line. `docker-compose.yml`: `- EMBED_MODEL=qwen3-embedding-4b`. Check `grep -c '"node_modules/sqlite-vec-linux-x64"' package-lock.json` = 1.
5. `scripts/lab/cosine-by-hand.ts` (`npm run lab:cosine`): embed 6 sentences via Wanda, print the 6×6 cosine matrix computed by hand and via `vec_distance_cosine`, show the instruct-prefixed vs raw query effect, print dims and ‖v‖. This is also the 10-second Wanda smoke test.
6. `docs/lab/README.md` (index, glossary seed, "how to study" = the cadence and template from §4) and `docs/lab/01-embeddings-and-chunking.md` in the §4 template (the chunking half can be a stub completed in Session 2). Update `CLAUDE.md` (new client module, sqlite-vec gotchas: extension per connection, never VACUUM/.dump in push-db, tracer include) and `README.md` command list.
7. `npm run deploy` — the canary: a DB without `vec_chunks` is fine (`hasVecIndex()` false).

**Boundaries:** No chunking logic, no `embed.ts`, no UI. Don't touch `push-db.sh`. Don't change enrich prompts or behaviour.

**Verification gate:**
- `npx tsc --noEmit && npm run lint` clean.
- `npm run enrich` prints "Sessions to enrich: 0" and exits cleanly (proves the refactor without touching LM Studio's model).
- `node -e "…sqliteVec.load(db)…vec_version()"` prints `v0.1.9`; `npm run build && ls .next/standalone/node_modules | grep sqlite-vec` shows the platform package.
- `npm run lab:cosine` prints a sane matrix with dims 2560 and ‖v‖ ≈ 1; by-hand and `vec_distance_cosine` agree within 1e-5.
- After `npm run deploy`: `ssh devserver 'docker logs star-web-1 --tail 50'` has **no** "sqlite-vec not loaded" warning and the site serves.

**Runtime:** opus / max — first session of the subsystem; Docker/tracing/readonly plumbing needs debugging if the canary fails.

### Session 2 — Embed pipeline

**Objective:** Chunk every session/project/knowledge doc, embed them through Wanda into `vec_chunks`, gate it into `npm run sync`, and ship the first vectors to the devserver.

**Do:**
1. `src/lib/chunking.ts` — `sessionChunks`, `projectChunks`, `knowledgeChunks`, `splitLong`, `textHash`, `stripHeader`, `MAX_CHUNK_CHARS = 3000`, per the table in §2; `EMBED_SECTIONS` env allow-list (default all).
2. `scripts/lab/chunk-stats.ts` (`npm run lab:chunks`): dry chunk distribution — counts per kind/section, char/token histogram, longest chunks. Tune caps from real numbers.
3. `scripts/embed.ts` (`npm run embed`, flags `--plan | --dry-run | --limit N | --kind K | --ref ID | --force | --rebuild`): `loadLocalEnv()`; refuse if `!vecAvailable()`; refuse on `meta.embed_model`/`vec_dims` mismatch unless `--rebuild` (which drops/recreates `vec_chunks` and re-reads old vectors when only the schema changed); **reconcile** by `${kind}:${ref_id}:${section}:${seq}` + hash in one transaction (insert / update+delete vector / delete vanished; print `Chunks: N total — a new, b changed, c unchanged, d removed`); `--plan` prints `pending=<n>` and exits; zero pending → `Nothing to embed.` with no network call; one serial ping so 401/404 fails fast; batches of 32 (≤ 40k `token_est`) through `pool(…, 2)` + `withRetry` (halve once on timeout); validate length; `truncateAndNormalise` when `dims < 2560`; per-batch transaction `DELETE`+`INSERT INTO vec_chunks` + `UPDATE chunks SET embedded_at`; enrich-style progress; `rebuildChunksFts`; `meta.embed_model/vec_dims/last_embed`; count sanity; exit 0 with failures left pending.
4. `scripts/sync-data.sh` → **ingest → enrich → knowledge:sync → embed → push:db** (`[n/5]`): gate on `pending=` from `--plan`; resolve the key like embed.ts (`util.parseEnv` on `.env.local`, env wins); `curl -sf -H "Authorization: Bearer …" $EMBED_BASE/models` → run, else WARN "Wanda unreachable (VPN?) — N chunks left unembedded; pushing anyway" + a closing nudge. Update the header comment. `package.json`: `embed`, `embed:plan`, `knowledge:push = knowledge:sync && embed && push:db`.
5. First full index; `npm run push:db`. Finish `docs/lab/01`. `CLAUDE.md`: pipeline order, "ingest before embed", the `--plan` gate contract, `EMBED_SECTIONS`.

**Boundaries:** No search code, no UI. Don't change `enrich.ts` again. Don't touch `atlas`/graph.

**Verification gate:**
- `npm run lab:chunks` shows max chars < 3000 after splitting and ≈ 5–6k chunks.
- `npm run embed -- --dry-run`, then `--limit 50`, then full, then again → the last prints `Nothing to embed.`; `SELECT COUNT(*) FROM vec_chunks` = `COUNT(chunks WHERE embedded_at IS NOT NULL)`.
- Edit one knowledge section → `npm run knowledge:sync && npm run embed -- --plan` → `pending=1`.
- Readonly check: `sqlite3 data/star.db ".backup $SCRATCH/x.db" && sqlite3 $SCRATCH/x.db "PRAGMA journal_mode=DELETE"` then `STAR_READONLY=1 STAR_DB_PATH=$SCRATCH/x.db npx tsx -e "…getDb()…count(*) from vec_chunks"` succeeds with `vecAvailable()` true.
- `npm run sync` on a no-change run prints `[4/5] Nothing to embed` and pushes; the devserver container restarts clean (`docker logs` no sqlite-vec warning).

**Runtime:** opus / max — hash-reconcile + vec0 write path must be right; the idempotency and readonly-open checks catch most mistakes and the DB is regenerable.

### Session 3 — Hybrid search

**Objective:** Fuse BM25 and vector retrieval with reciprocal-rank fusion, and make the fusion *visible* on `/search`.

**Do:**
1. `src/lib/search.ts` per §2: `keywordChunkSearch`, `vectorSearch` (per-kind KNN, validated `k` literal, metadata filters), `rrfFuse` (k = 60, 1-based ranks), `groupToParents` (best chunk per parent, hydrate via `getSession`/`getProject`/new `getKnowledgeById` in `src/lib/copilot/knowledge.ts`), `search()` (modes, degradation with `notice`, `timings`), `similarItems`. `UnifiedHit.provenance = {bm25_rank, vec_rank, rrf_score, chunk_id, section, distance, snippet}` (bm25 snippet if matched, else first ~200 chars of `stripHeader(text)`).
2. `src/lib/queries.ts`: `ftsQuery(q, mode)`; `searchSessions`/`searchKnowledge`/`getProjects({q})` rerun with OR when AND yields 0 rows and > 1 term.
3. `scripts/search.ts` CLI: `npx tsx scripts/search.ts "q" --mode hybrid --kind session` → a provenance table.
4. `/search` page: params `q, project, mode (default hybrid), kind`; mode toggle = three `<Link>`s preserving params; header `"{n} results · {effectiveMode}"` + the notice; `SearchHitRow` + `ProvenanceBadges` (`BM25 #3`, `VEC #1 (0.81)`, `RRF 0.0325`, `§ decisions`) with `.tip` explanations, in `src/components/cards.tsx`. Keyword mode uses `keywordChunkSearch` (same granularity as the other modes).
5. `docs/lab/02-hybrid-search-and-rrf.md`.

**Boundaries:** No copilot changes, no similar-items UI (Session 4). Don't change tool schemas.

**Verification gate:**
- CLI provenance tables for 3 queries × 3 modes (e.g. "how did I handle diarization", "LDAP login", "why sqlite over postgres") show different rankings per mode and correct kind/project filters.
- `EMBED_URL=http://127.0.0.1:9 npm run dev` → `/search?q=x&mode=hybrid` returns keyword results + the visible notice, no 500; `/search?q=…&mode=semantic` likewise.
- `npx tsc --noEmit && npm run lint` clean; note written.

**Runtime:** opus / max — RRF/grouping design choices + KNN SQL; the CLI gate is semi-manual.

### Session 4 — Similar items + copilot retrieval

**Objective:** Put the vectors in front of the user on every detail page and behind the copilot's search tools, then deploy.

**Do:**
1. `src/components/Similar.tsx` — `SimilarBlock({kind, id})` server component; mount on `/sessions/[id]` ("Similar sessions", 6) and `/projects/[slug]` ("Similar projects"); similarity as `round((1-distance)*100)%`; renders nothing when `!vecAvailable()`.
2. `src/lib/copilot/tools.ts`: `runTool` async (`await impl(args)` inside the existing try/catch); `search_sessions` → `search(q,"hybrid",{kinds:["session"],project,limit:20})` with `snippet` = matched chunk body ≤ 500 chars (keys remain a superset of today's); `search_knowledge` → hybrid over knowledge chunks, `limit 5`, `content` = matched section ≤ 1500 chars; new `find_similar {kind, id?|slug?, limit?}`; `route.ts`: `await runTool`, `TOOL_LABELS.find_similar`; `prompt.ts`: one routing line for `find_similar` and mention search is semantic + keyword.
3. Rewrite `help_content/sessions-and-search.md` ("How search works under the hood" currently says not semantic).
4. `npm run deploy` (code) — the DB already carries vectors.

**Boundaries:** No new tool schemas beyond `find_similar`. No atlas, no eval. Don't change SSE events or caps.

**Verification gate:**
- `/sessions/<id>` shows 6 similar sessions (none = self); `/projects/nexusos` shows similar projects.
- Copilot: "what work touched diarization?" → activity row `search_sessions: N sessions`; on a session page "what is similar to this session?" → `find_similar`; answers link `/sessions/id`.
- `npm run deploy`; `curl -sk 'https://kampoc.gsq.internal:3050/search?q=diarization&mode=semantic' | grep -c 'VEC #'` > 0; copilot works on the box.
- `npx tsc --noEmit && npm run lint` clean.

**Runtime:** opus / high — wiring is specified down to the tool-result keys; the judgement is keeping the SSE route's async/try-catch semantics intact.

### Session 5 — Eval harness + quantisation labs

**Objective:** Give every retrieval choice a number: a validated question set, a scorer, and the storage-precision experiments that decide `EMBED_DIMS`.

**Do:**
1. `eval/questions.example.jsonl` (3 documented examples) and `eval/questions.jsonl`: draft ~40 candidates from the data (spread across projects; what/why/when/which/how forms; each with `expect.{sessions, session_files, projects, knowledge}` + `tags`), then **stop and have Kam validate/edit them** (interactive) — in a headless run, mark the draft clearly and continue with it.
2. `scripts/eval-retrieval.ts` (`npm run eval`): systems `keyword-doc` (today's `searchSessions`), `keyword-chunk`, `semantic`, `hybrid`; metrics hit@5/10, recall@5/10, MRR; flags `--systems --k --rrf-k --weights --depth --strategy card|centroid --label --compare prev.json`; writes `eval/results/<date>[-label].json`; question vectors cached in `eval/.cache/` (gitignored).
3. `scripts/lab/quantization.ts` (`npm run lab:quant`): in-memory scratch `vec0` tables `float[2560]` / `int8[2560]` (`vec_int8` after max-abs scaling) / `bit[2560]` (`vec_quantize_binary`) + coarse-then-rescore; recall@10 vs float truth on the eval questions; bytes/row. `scripts/lab/mrl-truncation.ts` (`npm run lab:mrl`): 1024/512/256 via `truncateAndNormalise`; recall@10 + DB-size projection.
4. Tune `rrf-k`, weights, `EMBED_SECTIONS` from the table; **decide `EMBED_DIMS`** (apply with `embed --rebuild` + `push:db` if changed) and record the decision in §3 of this PLAN and in `docs/lab/05-eval-and-quantization.md`.

**Boundaries:** No UI. No graph. Don't change `search.ts` semantics beyond parameters exposed as flags.

**Verification gate:**
- `npm run eval` prints a 4-system table and writes JSON; `--compare` shows deltas.
- `lab:quant` and `lab:mrl` each run < 1 min and print recall tables + sizes.
- `hybrid` ≥ `keyword-doc` on recall@10 (if not, the note explains why and what was tried).
- Decision on `EMBED_DIMS` recorded (kept or changed); if changed, `SELECT value FROM meta WHERE key='vec_dims'` reflects it and the devserver was re-pushed.

**Runtime:** opus / max — drafting good questions and reading the numbers is judgement; the gate is "numbers look sane".

### Session 6 — Atlas

**Objective:** A 2D map of the whole portfolio — sessions, projects and knowledge docs placed by meaning, clustered and labelled — as a dependency-free canvas island.

**Do:**
1. `src/lib/atlas/kmeans.ts` (k-means++, ~80 lines), `src/lib/atlas/queries.ts` (`getAtlasPoints`, `getAtlasClusters`, `getAtlasMeta`), `src/lib/atlas/palette.ts`.
2. `scripts/atlas.ts` (`npm run atlas [-- --level card|chunks] [--clusters N] [--cluster-space 2d|hd] [--labels wanda|lmstudio|none] [--seed 42]`): card vectors (≈1,245 points) → `umap-js` (`nNeighbors 15, minDist 0.1`, seeded `mulberry32`) → [0,1] with 2 % padding → k-means++ on 2D (`k = clamp(round(sqrt(n/2)/2), 8, 16)`, 10 restarts; `hd` variant) → labels from the 12 nearest points via `chatOnce(getChatEndpoint(), …)` → `atlas_points` + `atlas_clusters` (DDL in `db.ts`) in one transaction; `meta.atlas_*`. Hook into `sync-data.sh` inside the `EMBED_RAN=1` branch.
3. `/atlas` page (server, `force-dynamic`): GET `q, color (cluster|category|month|project), project`; `highlight` = hybrid hits for `q`; server-rendered legend.
4. `src/components/atlas/AtlasMap.tsx`: canvas sized by `ResizeObserver` × DPR; `{k,tx,ty}` via `ctx.setTransform` (no CSS transform near the tooltip); wheel zoom about cursor, drag pan, double-click reset; hover = nearest within 6 px; tooltip = absolutely positioned `<div>` sibling in a `relative` wrapper; click → `/sessions/id` | `/projects/slug`; cluster labels drawn last with a `--page` halo; colour modes read tokens at mount; highlight = non-hits 25 % alpha, hits ringed in `--accent`.
5. `--series-1..10` tokens in `globals.css` (load the `dataviz` skill to pick them), NAV entry `/atlas` (`MapIcon`), `help_content/atlas.md`, `docs/lab/03-atlas.md`.

**Boundaries:** No graph tables. No new npm runtime deps (umap-js is script-side only). Don't change search.

**Verification gate:**
- `npm run atlas` < 2 min, prints n/k/labels; `SELECT COUNT(*) FROM atlas_points` = card-chunk count; a re-run gives the same layout.
- `/atlas` hover/click/zoom work; `/atlas?q=diarization` rings ≥ 1 point; `/atlas?color=month` shows the gradient; no console errors.
- `npm run push:db` → `/atlas` works on the devserver.

**Runtime:** opus / max — k-means/UMAP seeding + a canvas island with interaction; visual, manual gate.

### Session 7 — Graph schema + deterministic build

**Objective:** The knowledge-graph tables and the edges we already *know* (projects, technologies, groups, forks, knowledge links, session membership), built and counted before any LLM is involved.

**Do:**
1. `src/lib/kg/schema.ts` (`KG_DDL`, `initKgSchema` called from `initSchema`, `rebuildKgFts`), `src/lib/kg/types.ts` (node/rel enums, allowed (src,dst) type table, `RawExtraction`, `GraphSlice`), `src/lib/kg/norm.ts` (`normName`, `canonicalKey`, `verifyQuote` — pure, unit-tested with a few inline cases run by a `lab` script).
   DDL: `kg_nodes(id, type, name, canonical_key UNIQUE, description, project_id, ref_id, first_seen, last_seen, mention_count, session_count, degree)`, `kg_aliases(alias_key PK, node_id, surface, how, n)`, `kg_edges(id, src, dst, rel, source, weight, evidence_count, first_seen, last_seen, UNIQUE(src,dst,rel))`, `kg_mentions(id, edge_id, node_id, session_id, knowledge_id, quote, field)`, `kg_raw(session_id PK, prompt_version, model, json, input_chars, prompt_tokens, completion_tokens, dropped_relations, extracted_at)`, `kg_nodes_fts(name, description, aliases, type, content='')`; CHECK constraints on `type` and `rel` as listed in §3/§2.
2. `src/lib/tech.ts`: `export const TECH_LABELS`, `export { KEYWORD_TECH }`. Move `PROJECT_LINK` from `src/components/copilot/suggestions.ts` to `src/lib/copilot/shared.ts` as `PROJECT_LINK_RE`.
3. `config/kg-overrides.json` (`merge`, `split`, `retype`, `ban`, `forkOf` e.g. `{"POCMatomo":"matomo"}`, `seeds.ExternalSystem`).
4. `scripts/build-graph.ts` deterministic layer: Project/Technology/Knowledge/Session nodes; edges `tech` (weight 1 + sessions carrying the label), `group` (`SIBLING_OF` both ways), `fork`, `link` (`MENTIONS` via `PROJECT_LINK_RE` over `knowledge.content`), `fk` (`IN_PROJECT`); wipe-and-rebuild transaction; `degree`; `rebuildKgFts`; `meta.kg_*`; stats printout. `package.json`: `graph:build`, `graph:extract` (stub that says "Session 8"), `graph`.
5. `docs/lab/06-knowledge-graphs.md`.

**Boundaries:** No LLM calls. No UI. No resolution logic beyond exact keys.

**Verification gate:**
- `npm run graph:build`: nodes = 114 Project + 57 Technology + 44 Knowledge + 1087 Session (1,117 at build time); `tech` edges = Σ labels over projects; `SIBLING_OF` = 8 (6 at build time: `open-translate` is not in the DB); `FORK_OF` = entries in `forkOf`; link `MENTIONS` weights sum to 122.
- Re-running gives identical counts; `npx tsc --noEmit && npm run lint` clean; note written.

**Runtime:** opus / high — DDL is settled and the count gate is strong, but `normName` sets the pattern later sessions copy.

### Session 8 — Graph extraction

**Objective:** Extract entities and *evidenced* relations from every session with `qwen3.8-27b`, store the raw results resumably, and run the full batch on Wanda.

**Do:**
1. `scripts/extract-graph.ts` (`npm run graph:extract`, flags `--limit --project --since --force --url --model --concurrency 8 --dry-run --no-schema`; env `KG_LLM_URL/KG_LLM_MODEL/COPILOT_API_KEY`; default Wanda `qwen3.8-27b`, timeout 180 s, `max_tokens` 2000, temp 0.1, thinking off; `PROMPT_VERSION = "kg-v1"`). Worklist = sessions lacking a `kg_raw` row for the version; one row per success; enrich-style progress.
2. Input ≤ 6,000 chars (headline; summary ≤ 3,000; decisions ≤ 2,000; remaining ≤ 1,000; budget rolls forward; < 80 chars → empty raw row).
3. System prompt: the seven entity types with one-line definitions + examples; **never people/emails/credentials**; relation vocabulary with allowed (src → dst) pairs; 1–5-word names keeping the text's casing; use the current project's name exactly; **every relation carries `quote`, a verbatim 10–200-char substring — no quote, no edge**; ≤ 12 entities / 15 relations; `description` ≤ 160 chars. User turn: project name/slug, `TECH_LABELS`, date/title/headline, the three sections. `response_format: json_schema` strict; `--no-schema` fenced-JSON fallback.
4. Post-validation in `norm.ts`: `verifyQuote` (normalise both sides; `includes` or ordered-token LCS ≥ 0.8; else drop + count); endpoints must name an entity in the reply (infer type from the allowed table or drop); type-pair mismatch → `RELATES_TO`; keep entities only if referenced, present in text, or Decision/Problem; privacy screen (emails, `config.gitAuthors` local-parts, `ban`).
5. Iterate the prompt on `--limit 25 --project star` until the drop rate is < 25 % and names look consistent; then launch the **full run in the background** (~70–100 min) and finish the docs while it runs. Write `docs/lab/06` section "Extraction" (or a new `06b`). *(As run: Star isn't indexed, so marvin-base and nexusos stood in. The first prompt already gave 0.8% and 0.4% quote drops, and the full run took 131 min for 1,067 sessions.)*

**Boundaries:** No resolution/merging (Session 9). No UI. Don't run the batch against LM Studio.

**Verification gate:**
- `--dry-run` shows a sane prompt for one session; `--limit 25` completes on Wanda; 5 inspected `kg_raw` rows look right.
- Quote-drop rate < 25 % over the batch (from `kg_raw.dropped_relations`); no entity name matches an email or an author name.
- Full run complete: re-run reports 0 pending; `--force --limit 3` re-extracts exactly 3.

**Runtime:** opus / max — prompt iteration + `verifyQuote` fuzzy matching; quality is judged by reading outputs.

### Session 9 — Entity resolution

**Objective:** Turn thousands of LLM-named mentions into one clean set of nodes and evidenced edges — and make every merge decision inspectable and tunable.

**Do:**
1. `src/lib/kg/resolve.ts` (pure; injectable `embed`): seeds (Project nodes with name/slug/group/link-text aliases; Technology nodes with `KEYWORD_TECH` aliases; override seeds) → canonical keys (project-scoped for Component/Decision/Problem) → deterministic mapping (`extractTech` one label → `tech-map`; zero → new node, reported; ≥ 2 → drop; unknown Project → ExternalSystem; overrides `merge/split/retype`) → exact-key union-find (display name = most frequent surface) → **embedding merge** within type/scope: embed `"{type}: {name} — {description}"` (cache `data/kg-embed-cache.sqlite`, gitignored), top-10 neighbours by brute-force dot product, merge if cosine ≥ `THRESHOLD[type]` (Technology 0.92, ExternalSystem 0.88, Component 0.86, Concept 0.85, Problem 0.88, Decision 0.90; env `KG_THRESHOLD_<TYPE>`) **and** the lexical guard (token-Jaccard ≥ 0.2, containment, or a shared ≥ 5-char token); clusters capped at 12 raw keys; `how='embed:<cos>'` → stats + edges (aliases → endpoints; drop self-loops; aggregate `(src,dst,rel)`; `evidence_count` = distinct sessions = `weight`; every surviving relation → `kg_mentions`).
2. `build-graph.ts` gains the LLM layer + knobs: `--threshold-<type>`, `--report-merges`, `--no-lexical-guard`, `--embed-recipe name|name+type|full`, `--no-project-scope`, `--no-tech-map`, `--link-not-merge`, `--no-embed-merge`; the end-of-build histogram of `kg_aliases.how`; top-20 by degree; isolated %.
3. Full build; one tuning pass using `--report-merges`; record thresholds used in `meta.kg_params` and the lessons in `docs/lab/07-entity-resolution.md`.

**Boundaries:** No UI, no copilot. Don't re-extract (use `kg_raw`). Don't ship node vectors in star.db.

**Verification gate:**
- `npm run graph:build` completes (< 2 min incl. cache-cold embedding); merges-by-`how` histogram printed.
- Sample 20 `embed:*` merges from `kg_aliases` → ≥ 90 % are genuinely the same thing (record the sample in the note).
- Isolated LLM nodes < 15 %; top-20 by degree contains the expected hubs (TypeScript, Next.js, SQLite, LM Studio, star…).
- `SELECT COUNT(*) FROM kg_nodes WHERE name LIKE '%@%'` = 0.

*(As run: the tech-map aliases only spellings of a label, and a category label's members (Playwright → Testing) stay their own nodes. A co-occurrence guard and a hedge rule joined the lexical guard. Component moved to 0.88 and Concept to 0.86. Nine `split` pairs came from reading every merge. The 20-sample scored 20/20 by my reading and 12 same / 7 borderline / 1 different from a blind second rater. The stand-in hubs: NexusOS for star, NexusOS's "AI Copilot" for the copilot. The cold build took 87 s.)*

**Runtime:** opus / max (Kam changed it from fable on 2026-09-19) — over-merging silently corrupts the graph, the gate is a 20-sample manual check, and the thresholds are set here for good.

### Session 10 — Graph read API + node pages

**Objective:** Make the graph explorable without any client JS: node pages, a project neighbourhood, and the query layer the island and the copilot will share.

**Do:**
1. `src/lib/kg/queries.ts`: in-process adjacency cache keyed by DB mtime (like `catalog.ts`); `resolveNode(nameOrId, type?)` (id → alias key → `kg_nodes_fts` top-5 candidates), `getNode`, `getGraphSlice({types, project, focus, depth, min, docs})` (BFS, cap 400 nodes / 1,200 edges dropping lowest-weight edges then orphans, `truncated` flag), `getNeighbours`, `findPath(a, b, maxHops 4)`, `getEntityTimeline`, `getEntitiesForSessions`, `getEdgeEvidence`.
2. `/graph/[id]` (server): type badge, name, description (`<MarkdownInline>`), home project, first/last seen, counts, "also seen as" aliases with `how`, `<AskButton>`, `<RegisterEntity kind="node">` (`PageEntity.kind` gains `'node'`); edges grouped by `rel` with evidence counts; Evidence list of sessions with quotes; (the ego mini-graph comes in Session 11 — leave a slot).
3. Project page section "Graph neighbourhood": chip row of the top 12 neighbours (badge-coloured, linking to `/graph/[id]`), "Explore in graph →" to `/graph?project=slug`.
4. NAV `/graph` (`ShareIcon`) pointing at a minimal `/graph` server page that renders the filter form + "Top nodes in view" table (the island lands in Session 11); `describePage` branches for `/graph` and `/graph/<id>`; `help_content/the-graph.md`; `src/components/graph/NodeBadge.tsx`, `GraphLegend.tsx` (server).
5. `--kg-*` tokens in `globals.css` (mirrored as `--color-kg-*`; validate with `dataviz`).

**Boundaries:** No canvas/d3 yet. No copilot tools. No pipeline changes.

**Verification gate:**
- With JS disabled: `/graph`, `/graph?project=star&depth=2`, `/graph/<id>` render filter form, table, node details and evidence with working links.
- `getGraphSlice` respects caps and reports `truncated`; `findPath('star','wanda-gpu-2')` returns a path with per-hop evidence.
- `npx tsc --noEmit && npm run lint` clean.

**Runtime:** sonnet / high — mirrors existing server pages and query patterns; the "renders without JS" gate is manual.

### Session 11 — GraphView island + `/graph`

**Objective:** The interactive force-directed graph — themed to the tokens, evidence on hover, exploration by click.

**Do:**
1. `npm i d3-force` (+ `@types/d3-force` dev). `src/components/graph/GraphView.tsx` ("use client"): d3-force simulation (`link` distance by weight, `manyBody` by degree, `collide`, `center`, weak `x/y`; ~300 pre-ticks; fully pre-ticked under `prefers-reduced-motion`); canvas at DPR; node radius `4 + 2·log2(1+mentions)` (Project +2); token colours read once at mount; edge width by weight, structural edges dashed; LOD labels; wheel zoom / drag pan / node drag with `fx,fy` + `alphaTarget`; hit-test via `simulation.find(mx, my, 12/k)`, edge hit-test when no node; hover card = absolutely positioned `<div>` sibling (wrapper `position: relative`, **no transform**) that after 200 ms calls a server action; click → select + dim non-neighbours + side panel ("Open node page", "Centre here"); double-click → `/graph?focus=id&depth=2`.
2. `src/app/graph/actions.ts` — server actions returning **rendered JSX**: `nodeCard(id)`, `edgeCard(id)` ("evidenced by N sessions" + up to 3 `[date · title](/sessions/id)` rows with quotes via `<MarkdownInline>`); cached in a `Map` ref client-side.
3. `/graph` page completed: GET `types` (default `Project,Technology,ExternalSystem`), `project`, `focus`, `depth`, `min`, `docs`, `q`; stats line; `<GraphView/>` above the server-rendered legend/table; `truncated` notice. Ego `<GraphView height=320>` on `/graph/[id]` and on the project page section (fallback chips stay).
4. `docs/lab/06` gets a "Reading the graph" section (or fold into `08` later).

**Boundaries:** No copilot tools. No pipeline changes. Don't add `react-force-graph`.

**Verification gate:**
- `/graph`, `/graph?project=star&depth=2`, `/graph/<id>`: hover cards load with evidence, drag/zoom/click work, no console errors; `.tip` tooltips elsewhere unaffected (check the contribution graph).
- `npm run build` clean; Docker build passes (`d3-force` in `dependencies`); `npm run deploy` and the pages work on the box (server actions OK through the gateway).

**Runtime:** opus / max — d3-force canvas + JSX-returning server actions + stacking-context gotchas; manual gate.

### Session 12 — Graph copilot + GraphRAG + pipeline + docs

**Objective:** Let the copilot walk the graph, measure whether graph context helps retrieval, and make the graph a normal part of `npm run sync`.

**Do:**
1. Tools in `src/lib/copilot/tools.ts` + `TOOL_SCHEMAS`: `graph_neighbours {name_or_id, depth?, types?}`, `graph_path {a, b}`, `entity_timeline {name, limit?}` (compact results ≤ ~2.5 KB; nodes carry `url: "/graph/<id>"`; ambiguous names return candidates); `route.ts` `TOOL_LABELS` ("Exploring graph", "Finding a connection", "Tracing timeline") + `labelFor`; `prompt.ts` fourth GRAPH tier with routing rules and "cite the evidencing session date".
2. `src/lib/kg/graphrag.ts`: `buildGraphContext(sessionIds, {maxEntities 8, maxChars 1200})`; hook 1: `search_sessions` result gains `graph_context`; hook 2: `COPILOT_GRAPHRAG=1` round-0 prefetch appended to the system string ≤ 800 chars (off by default).
3. `scripts/eval-retrieval.ts` gains system `hybrid+graph` (hits expanded by 1-hop entity neighbours' sessions, re-fused); run and record.
4. `scripts/sync-data.sh`: graph step after knowledge:sync — extract when pending > 0 **and** Wanda answers (else WARN + continue); build when `kg_built_at < last_ingest` or knowledge changed or extraction ran; `--no-embed-merge` fallback. Keep the LM Studio teardown logic untouched.
5. `docs/lab/08-graphrag.md`; `CLAUDE.md` (graph tables in star.db, Wanda-first extraction, `PROMPT_VERSION` bump semantics, node vectors laptop-only, the new gates), `README.md` page map + commands. `npm run deploy` + `push:db`.

**Boundaries:** No new UI. Don't change existing tool schemas. Don't touch LoRA.

**Verification gate:**
- Copilot answers "How is Star connected to LM Studio?", "What depends on FTS5?", "History of the copilot drawer", "Path between transmeet and wanda-gpu-2", "Which decisions touched SQLite?" using graph tools with `/graph/id` links; a nonsense entity returns candidates/none without a crash.
- `npm run eval` includes `hybrid+graph` and the note records the delta vs `hybrid` (either direction).
- `npm run sync` with 0 pending skips extraction and builds only when stale; `docker compose exec web node -e …` on the box counts `kg_nodes` > 0.

**Runtime:** sonnet / high — tools mirror existing ones and the bash gate mirrors the embed gate; the copilot checks are manual.

### Session 13 — LoRA I: lab scaffold + dataset

**Objective:** A `uv`-managed MLX lab that turns `star.db` into a leakage-safe SFT dataset (plain Q/A, paraphrases, RAFT, tool-fidelity), generated by `qwen3.8-27b`.

**Do:**
1. `lab/lora/`: `pyproject.toml` (`requires-python >=3.12,<3.13`; `mlx-lm`, `mlx`, `httpx`, `pyyaml`, `tqdm`, `rich`), `.python-version` = 3.12, `README.md` quickstart, `.gitignore` for `data/ adapters/ export/`; `uv sync`.
2. `llm.py` (OpenAI-compatible client: pool, `json_schema`, retry — Python twin of `client.ts`), `retrieve.py` (`GET /api/retrieve?q=&k=`; fallback FTS-only over `sessions_fts` via stdlib `sqlite3`). `src/app/api/retrieve/route.ts` — dev-only JSON over `search()`, gated by `STAR_RETRIEVE_API=1` (404 otherwise); never in compose.
3. `make_dataset.py --db ../../data/star.db --out data --n-qa 3 --n-para 2 --raft --raft-p 0.8 --holdout ../../eval/questions.jsonl --valid-frac 0.05 --concurrency 8`: records per session/project/knowledge; **whole-session holdout** of every `eval.expect.sessions` id (and held-out sessions excluded from project "top headlines"); generation prompt (answers only from the record, `[Name](/projects/slug)` / `[title](/sessions/id)` links, ISO dates, no people; `json_schema {qa, paraphrases}`); example forms in mlx-lm chat format with assistant content prefixed `<think>\n\n</think>\n\n`: QA, paraphrase statements (6 rotating templates), RAFT (`Context: [1]…[3]`, oracle chunk from `chunks` with p 0.8 among 2–3 distractors from `/api/retrieve`, citation when present), ~10 % tool-fidelity examples with real `<tool_call>` JSON for `search_sessions`; dedupe; `train/valid/test.jsonl` for `plain`, `raft`, `mix`; **assert no eval session id appears in any training line's metadata**.
4. Run on `--limit 20` records, read the samples, fix prompts; then launch the **full generation in the background** (~35–50 min on Wanda) and write `docs/lab/09-lora.md` (LoRA maths, why facts don't stick without augmentation, RAFT, expectations) while it runs.

**Boundaries:** No training. Don't modify `eval/questions.jsonl`. Nothing in `lab/` is imported by `src/`.

**Verification gate:**
- `uv sync` succeeds on 3.12; `uv run python -c "import mlx.core, mlx_lm"` works.
- 20-record sample inspected: link syntax right, no names/emails, think-prefix present, RAFT contexts contain the oracle at the expected rate.
- Full `data/mix/train.jsonl` exists (~10k lines); the holdout assertion passes and prints the held-out session count.

**Runtime:** opus / max — dataset prompts + RAFT construction; leakage is asserted but sample quality is read by eye.

### Session 14 — LoRA II: train + evaluate

**Objective:** Fine-tune, then answer the question the whole lab exists for — what did LoRA buy versus RAG on the same questions?

**Do:**
1. `config/lora-qwen3-1.7b-smoke.yaml` (200 iters) and `config/lora-qwen3-4b.yaml`: `model: mlx-community/Qwen3-4B-bf16` (or the newer small Qwen chosen per §3), `fine_tune_type: lora`, `data: data/mix`, `num_layers 16`, `batch_size 4`, `iters 1500`, `learning_rate 1e-4` cosine w/ 100 warm-up, `max_seq_length 2048`, `grad_checkpoint`, `mask_prompt`, `val_batches 25`, `steps_per_eval 200`, `save_every 250`, `lora_parameters {keys: q/k/v/o + gate/up/down, rank 16, scale 20, dropout 0.05}`. `lms unload -a` first.
2. Smoke run (`uv run mlx_lm.lora -c config/lora-qwen3-1.7b-smoke.yaml`, ~8 min): loss falls; `mlx_lm.generate --adapter-path` answers in the persona. Then the **full 4B run in the background** (75–125 min).
3. `evaluate.py --questions ../../eval/questions.jsonl --base … --adapter adapters/qwen3-4b --rag http://localhost:3000/api/retrieve --k 5 --judge-model qwen3.8-27b --out results/`: arms `base-closed`, `lora-closed`, `base-rag`, `lora-rag`; local generation via `mlx_lm.load(base, adapter_path)` with `enable_thinking=False`, `max_tokens 300`, temp 0; scores: LLM-judge `{score 0|1|2, reason}`, exact-match on slugs/dates/terms, hallucinated-link rate, tool-parse rate on 20 tool-shaped prompts, latency; `results/results-<date>.md` with the table + 10 worst deltas.
4. Run the eval once the adapter exists; record the numbers and the val-loss curve in `docs/lab/09`.

**Boundaries:** No export/LM Studio yet. Don't touch the app. Don't run LM Studio's 27B while training.

**Verification gate:**
- Smoke: loss decreases over 200 iters; a generated answer uses the copilot's link format.
- Full run: `adapters/qwen3-4b/adapters.safetensors` exists; val loss flattened or was still falling at 1500 (recorded).
- `results/results-<date>.md` has all four arms with judge mean, EM, hallucinated-link rate, tool-parse rate.

**Runtime:** opus / max — the config is given, but MLX/uv/memory debugging is likely and the judge pipeline has moving parts.

### Session 15 — LoRA III: ship + write-up

**Objective:** Put the tuned model where it can be felt (LM Studio → copilot) and close the course with one honest comparison across everything built.

**Do:**
1. `export.sh <adapter_dir> <name>`: `mlx_lm.fuse` → fused folder → `~/.lmstudio/models/star/<name>` (or `lms import`); optional GGUF via llama.cpp `convert_hf_to_gguf.py` (documented, not required); `lms load star/<name> --identifier <name>`.
2. Run the copilot against it: `COPILOT_LLM_URL=http://localhost:1235/v1 COPILOT_MODEL=<name> COPILOT_DISABLE_THINKING=1 npm run dev`; the same 5 questions with and without the adapter; verify tool calls still parse through `ThinkStripper`/tool handling.
3. `docs/lab/README.md` — add the final write-up to the existing index: the arc BM25 → chunked BM25 → vectors → hybrid → +graph → LoRA, with the eval tables side by side, what each technique cost (tokens, minutes, MB) and bought, the open questions, and a completed glossary. Every `docs/lab/NN-*.md` linked and checked against the §4 template. Update `README.md` ("Learning lab" section) and `CLAUDE.md` (lab commands, `STAR_RETRIEVE_API`).
4. Final tidy: `npm run sync` end-to-end; `npm run deploy`.

**Boundaries:** No new features. Don't retrain.

**Verification gate:**
- `lms ls` shows the model; the copilot answers via LM Studio with tool activity rows visible (tool-parse OK).
- `docs/lab/README.md` links every note and contains the comparison table; `npm run sync` and `npm run deploy` complete clean.
- Roadmap complete → tracker all ✅.

**Runtime:** opus / high — export is mechanical; the cross-technique write-up is synthesis with low blast radius.

## 6. File map

**New**
- `src/lib/llm/{client,config,embed}.ts`, `src/lib/md-sections.ts`, `src/lib/chunking.ts`, `src/lib/search.ts`, `src/lib/atlas/{kmeans,queries,palette}.ts`, `src/lib/kg/{schema,types,norm,resolve,queries,graphrag}.ts`
- `scripts/lib/env.ts`, `scripts/embed.ts`, `scripts/search.ts`, `scripts/atlas.ts`, `scripts/extract-graph.ts`, `scripts/build-graph.ts`, `scripts/eval-retrieval.ts`, `scripts/lab/{cosine-by-hand,chunk-stats,quantization,mrl-truncation}.ts`
- `src/app/atlas/page.tsx`, `src/components/atlas/AtlasMap.tsx`, `src/app/graph/page.tsx`, `src/app/graph/[id]/page.tsx`, `src/app/graph/actions.ts`, `src/components/graph/{GraphView,GraphLegend,NodeBadge}.tsx`, `src/components/Similar.tsx`, `src/app/api/retrieve/route.ts`
- `config/kg-overrides.json`, `eval/questions{,.example}.jsonl`, `eval/results/`, `help_content/{atlas,the-graph}.md`, `docs/lab/{README,01…09}.md`
- `lab/lora/` (`pyproject.toml`, `.python-version`, `README.md`, `llm.py`, `retrieve.py`, `make_dataset.py`, `evaluate.py`, `export.sh`, `config/*.yaml`, `results/`)

**Modified**
- `src/lib/db.ts`, `src/lib/queries.ts`, `src/lib/tech.ts` (exports only), `src/lib/copilot/{tools,prompt,knowledge,help,shared,llm}.ts`, `src/components/copilot/{suggestions,context,types}.ts(x)`, `src/app/api/copilot/chat/route.ts`, `src/app/search/page.tsx`, `src/app/sessions/[id]/page.tsx`, `src/app/projects/[slug]/page.tsx`, `src/app/layout.tsx`, `src/app/globals.css`, `src/components/cards.tsx`
- `scripts/enrich.ts` (refactor only), `scripts/sync-data.sh`, `package.json`, `package-lock.json`, `config/portfolio.json`, `next.config.ts`, `Dockerfile`, `docker-compose.yml`, `.gitignore`, `CLAUDE.md`, `README.md`, `help_content/sessions-and-search.md`

**Unchanged (frozen)**
- `scripts/ingest.ts`, `src/lib/parse-session.ts`, `scripts/push-db.sh`, `scripts/deploy.sh`, `scripts/knowledge-*.ts`, `src/lib/copilot/shared.ts` caps, SSE event protocol, existing tool schemas.

## 7. Verification

End-to-end, after Session 12 (and again after 15):

1. `npx tsc --noEmit && npm run lint && npm run build` clean; the Docker build passes the sqlite-vec smoke line.
2. `npm run sync` on a no-change day: ingest → "Nothing to enrich" → knowledge:sync → "Nothing to embed" → graph skipped/built-if-stale → push. **~2 min, not the < 1 min this plan first guessed** (measured 1 m 55 s in Session 15): ingest re-parses all 1,086 session files (~60 s), `push:db` rsyncs a 119 MB database (23 s), and `graph:build` always runs because every `ingest` bumps `meta.last_ingest` past `meta.kg_built_at` — so the staleness gate's skip branch is unreachable inside `sync`. The build is idempotent and costs 2.6 s, so this is a cosmetic wart, logged as an open item rather than fixed on the roadmap's last session.
3. Edit one knowledge section → `npm run knowledge:push` → `pending=1` → one vector re-embedded → the copilot's `search_knowledge` returns that section.
4. On the devserver: `/search?mode=hybrid`, `/atlas`, `/graph`, `/graph/[id]` render; `docker logs star-web-1` has no sqlite-vec warning; simulating an unreachable `EMBED_URL` shows the keyword notice rather than an error.
5. `npm run eval`: `hybrid` ≥ `keyword-doc` on recall@10 and MRR; `hybrid+graph` vs `hybrid` recorded either way.
6. Copilot smoke set (10 questions: factual, "similar to", "how is X connected to Y", "when did X first appear") answered with links, tool activity rows visible, no "Invalid Server Actions" on the box.
7. `docs/lab/README.md` presents the full comparison; every `docs/lab/NN-*.md` exists, is linked, and has all six template sections (What & why · Predict · Try · Quiz · Read · Walk me through it).
