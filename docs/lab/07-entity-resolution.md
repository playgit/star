# 07: Entity resolution

> Written in Session 9 of `.planning/embeddings-graph-lora`. Lab: `npm run graph:build`
> (`scripts/build-graph.ts` + `src/lib/kg/resolve.ts`). The first build takes ~85 s, because it
> embeds 7,665 node strings through Wanda into `data/kg-embed-cache.sqlite`. After that a build runs
> offline in ~2.5 s. Also `npm run lab:kg-merges` (reads a build back: every merge, a seeded sample,
> the refusals, one node's aliases) and `npm run lab:kg-resolve` (the resolver's unit test, pure).
> Every knob run rewrites the `kg_*` tables, so experiment on a scratch copy:
> `sqlite3 data/star.db ".backup /tmp/kg.db"`, then `STAR_DB_PATH=/tmp/kg.db npm run graph:build -- …`.

## What & why

**The problem.** Extraction (note 06) left 11,374 entity mentions in 1,117 sessions, and the model
names one thing many ways: "Node Intake page" and "NodeIntakePage", "Postgres" and "PostgreSQL 16".
"vLLM" is a Technology in one session and an ExternalSystem in the next. It also names different
things alike, such as "Create Node modal" and "Edit Node modal". *Entity resolution* decides which
mentions are one thing. A miss leaves a duplicate node you can see. An *over-merge* makes two things
one node whose edges mix both, and nothing downstream notices.

**Keys, then union-find.** `resolve.ts` is pure. `build-graph.ts` hands it `kg_raw` and an embedder
and writes what comes back. Every mention gets a canonical key (note 06; Component, Decision and
Problem are scoped to their project), and every rule that says "these keys are one thing" is a
`union` in a **union-find**. Each key keeps a parent pointer, `find` follows them to a root, and
`union` points one root at the other, so merges are transitive for free. The deterministic rules
run first, each recorded as the alias's `how`:

| rule | what it does | here |
|---|---|---|
| seeds | the identities to resolve onto: every project (slug, name, name parts such as "Capacity Crunch", group, link texts), every `TECH_LABEL` with the KEYWORD_TECH spellings of it, the config's ExternalSystem seeds | 269 `seed` aliases |
| types | a Project name off the catalog becomes an ExternalSystem; a catalog project's slug or name becomes that Project whatever it was typed; one type per name across Technology, ExternalSystem and Concept | 6, 18 and 32 names (`retype`) |
| compact fold | keys equal once spaces, hyphens, slashes and case go | 43 (`compact`), e.g. NodeIntakePage |
| tech-map | a label plus a version or a generic word | 3 (`tech-map`): PostgreSQL 16, node:24-alpine, shadcn/ui |
| overrides, plurals | `merge` in `config/kg-overrides.json`; `x`s → `x` | 1 (`override`), 3 (`plural`) |

**The tech-map changed from the plan.** `extractTech` maps "Playwright" to *Testing*, and both
"Traefik" and "Caddy" to *Reverse Proxy*. Several labels are categories, and their keywords name
members. Folding members into the category is categorisation, not resolution: Traefik and Caddy would
become one node. So a name joins a label only when it spells the label (`isTechVariant`: postgres,
yes; playwright, no) with nothing but noise left over. The 49 members (Playwright 96 mentions,
Traefik 23, Caddy 18) stay themselves, with a `RELATES_TO` edge (source `tech`) to their category.
`--tech-map-members` is the literal rule.

**Embeddings, with guards.** The rules leave 7,743 units (exact-key groups). Each is embedded as
`"{type}: {name} — {description}"`, and each unit's 10 nearest units of its type (and project)
become candidates. That is *blocking*: 54,536 pairs are scored instead of millions. Pairs are taken
most-similar first. A pair merges when its cosine reaches `THRESHOLD[type]` and the guards pass:

- **The lexical guard** (`lexicalGuard`). The names must share some surface: token Jaccard ≥ 0.2,
  containment, or a shared word of ≥ 5 letters. Their numbers must agree, and "X-compatible" or
  "X-style" never joins X. Cosine alone measures *topic*: "OpenAI-style API" and "Qwen3.6-27B-FP8"
  score 0.967, and "Qwen3-Next-80B-A3B-Instruct" and "Qwen3.6-27B" score 0.985. The guard refused 66
  pairs above their thresholds.
- **The co-occurrence guard.** No session may name two members of one cluster: the model listed
  "ClubStore" and "PgClubStore" in one reply because they are two things. At the plan's thresholds it
  blocks 20 merges, all wrong, among them AIBPT.md / AIBPT2.md at 0.995 and "Services we provide" /
  "Services we consume" at 0.925. It blocks no right one.
- **Seeds and splits.** Two seeds never merge, and `split` pairs never do. A cluster holds at most
  12 units.

**Judging the merges.** I read every merge with each side's own description and checked the source
text where the names weren't enough. The standard: the same thing as the portfolio talks about it. A
model and its FP8 checkpoint count as one, and so do two incidents of one recurring failure. A part
and its whole don't; nor do two sibling endpoints, an app and the model service it runs, data and the
endpoint that serves it, or v1 and v2.

| step | merges | right | precision |
|---|---|---|---|
| the plan's thresholds, lexical guard only | 110 | 75 | 68% |
| + co-occurrence guard | 90 | 75 | 83% |
| + Component 0.86 → 0.88, Concept 0.85 → 0.86 | 65 | 55 | 85% |
| + "X-compatible is not X" | 64 | 55 | 86% |
| + 9 `split` pairs from reading every merge (the build) | 55 | 55 | every error I found is pinned |

The ladder shows what the thresholds do (merges right / merges, with the guards on):

| type | 0.85 | 0.86 | 0.88 | 0.90 | 0.92 | 0.94 |
|---|---|---|---|---|---|---|
| Component | – | 39/46 | 21/25 | 13/15 | 6/7 | 3/3 |
| Concept | 7/10 | 5/6 | 4/5 | 2/2 | 1/1 | 1/1 |

Concept's errors sit at the bottom ("KV cache profiling" joined "KV cache pool" at 0.858), so
0.86 fixes them. Component's don't: its merges are ~84% right at any threshold, because its errors are
siblings ("Create Node modal" / "Edit Node modal" at 0.863, `/ask` / `/replan` at 0.897) that embed
close at any level. Moving to 0.88 is a trade, not a fix: 3 wrong merges fewer, 18 right ones lost.
It was chosen because an over-merge is silent and a miss is not. What does fix siblings is reading
`--report-merges` and adding a `split`. Expect about 86% from the method alone on new sessions.

**The result.** 8,884 nodes (7,546 from the LLM layer), 21,284 edges, 22,022 mentions. The 10,649
relations become 9,191 edges, each carrying its quotes, and 233 of them add quotes to a `tech` edge.
Isolated LLM nodes: 159 (2.1%). Projects top the degree list, because each owns its components,
decisions and problems (NexusOS 876). With projects aside, the hubs are Docker, TypeScript, React,
Node.js and Python, with SQLite 13th and Next.js 14th. LM Studio is only 48th (11 edges): Star's
own sessions, where it is central, aren't indexed.

### The precision check

`npm run lab:kg-merges -- --sample 20` (seed 7, fixed before drawing) over the final 55. Mine uses
the standard above. The second rater is a fresh Claude with no tools and a strict rubric, asked for
SAME / BORDERLINE / DIFFERENT.

| # | type | cos | alias → node | mine | rater |
|---|---|---|---|---|---|
| 1 | Component | 0.929 | public API endpoints → RISE public API | same | SAME |
| 2 | Problem | 0.898 | Dev backend version mismatch → Stale dev backend version | same (one recurring failure) | BORDERLINE |
| 3 | ExternalSystem | 0.896 | uvicorn backend → uvicorn | same (the running process) | DIFFERENT |
| 4 | Component | 0.907 | useLessonChatStore → lessonChat store | same | SAME |
| 5 | Decision | 0.957 | Use lg:grid-cols-2 breakpoint → lg:grid-cols-2 breakpoint | same | SAME |
| 6 | Problem | 0.894 | Stale version in dev backend → Stale dev backend version | same | BORDERLINE |
| 7 | Technology | 0.942 | qwen3-embedding-4b → Qwen3-Embedding | same (the only one in use) | BORDERLINE |
| 8 | Technology | 0.925 | Qwen/Qwen3.6-27B-FP8 → qwen/qwen3.6-27b | same (its checkpoint) | BORDERLINE |
| 9 | Concept | 0.899 | enable_thinking parameter → enable_thinking:false | same | SAME |
| 10 | Concept | 0.880 | Reduced motion compliance → Reduced motion | same | SAME |
| 11 | Component | 0.884 | Admin Manage Nodes page → Manage Nodes | same | SAME |
| 12 | Problem | 0.900 | render-litellm raises on unreadable fragment → render-litellm robustness | same | SAME |
| 13 | Concept | 0.882 | certificate management automation → certificate management | same (consecutive TLS-setup sessions) | BORDERLINE |
| 14 | Component | 0.891 | GET /api/nodes/unit-types → GET /nodes/unit-types | same | SAME |
| 15 | Component | 0.919 | Review Proposals page → matching v2 review page | same | SAME |
| 16 | Component | 0.944 | POST /language/translate/v2/document → document-translation endpoint | same | SAME |
| 17 | Component | 0.922 | platform-cors-parakeet → cors-parakeet | same (Traefik's namespaced name) | SAME |
| 18 | Concept | 0.956 | S3 component kit → S3 kit | same | SAME |
| 19 | Component | 0.905 | Kanban Dashboard → Kanban Board | same (it grew a fifth column) | BORDERLINE |
| 20 | Component | 0.908 | Platform Engineering lesson track → Platform Engineering curriculum | same (sessions 1099 and 1097 wrote its two halves) | BORDERLINE |

**20/20 by my reading; the rater gives 12 same, 7 borderline and 1 different: 19/20 if the borderlines
count as same, 12/20 if not.** The borderlines are granularity (family vs size, a checkpoint, a
recurring problem), and a stricter graph would need Technology near 0.95. Two earlier draws kept
this honest. The first, on the 58-merge build, gave me 19/20 and the rater 16/20. The second
surfaced "OpenAI" (OpenAI's own API) absorbing a self-hosted *OpenAI-compatible* endpoint at 0.949:
I had passed it reading the merged node's description. That sent me back through all 59 merges with
each side's own text, which found four wrong: the hedge rule and three `split` pairs.

### What the knobs showed

Against the defaults (55 merges, 7,673 LLM-layer nodes, 9,191 relation edges):

| knob | what changed |
|---|---|
| `--no-lexical-guard` | +25 merges |
| `--no-cooccur-guard` | +14 merges; 3 relations become self-loops (a merge swallowed both ends) |
| `--link-not-merge` | 0 merges, 57 `SAME_AS` edges (source `embed`, weight = cosine) |
| `--no-project-scope` | −200 nodes (Component −139, Decision −39, Problem −22): 134 scoped names recur across projects, and docker-compose.yml in 10 projects becomes one node |
| `--no-tech-map` | −3 `tech-map` aliases, −45 member links |
| `--tech-map-members` | −43 Technology nodes: Playwright, Vitest and pytest become Testing |
| `--threshold-concept 0.85` / `0.89` | +4 / −2 merges |
| `--threshold-component 0.86` | +22 merges |
| `--embed-recipe name` / `name+type` | 153 / 305 merges at the same thresholds |

The last row is the quiet lesson: **a threshold belongs to its recipe.** A short `"Component: x"`
string shares its prefix with every other unit of the type, so its cosines run high. A seeded 16 of
the `name+type` merges had 5 wrong ones, among them "matching engine" joining "v2 matching engine"
and two different Wanda hosts at 0.998. The 0.88 here means something only for `full`.

## Predict

1. Will "FTS rebuild" and "FTS drop" (both Concepts) merge at the plan's 0.85? At 0.86?
2. Which type needs the highest threshold, and why that one?
3. The model named "ClubStore" and "PgClubStore" in the same session, and their cosine is 0.910, above
   Component's 0.88. Do they merge?

<details><summary>Answers (after you've run it)</summary>

1. No, and no. With descriptions, the pair scores 0.847; as `"Concept: …"` alone, 0.790; by name,
   0.575. The lexical guard would let it through (both say "FTS"), so the threshold decides, by 0.003
   at the old value. The descriptions *raised* the score: both talk about full-text search.
2. Technology (0.92). Its names are short and the type is one topic: every LLM model name sits at
   0.93–0.99 to every other. Even 0.92 leans on the guards: 23 Technology pairs above it were refused
   by the lexical or number guard.
3. No: the co-occurrence guard refuses them. On the first build it had merged them, and the extracted
   relation "PgClubStore PART_OF ClubStore" became a self-loop, the loudest over-merge signal there is.
</details>

## Try

1. **Move the Concept threshold.** On a scratch copy, run
   `npm run graph:build -- --threshold-concept 0.85 --report-type concept`, then `0.89`. At 0.85,
   four pairs come in. Which two would you keep? ("SQLite WAL" ⇄ "WAL mode" and "lazy fetching" ⇄
   "lazy-loading" are right; "KV cache profiling" ⇄ "KV cache pool" and "Authorization Smoke Tests" ⇄
   "Authorization invariants" aren't.) At 0.89, which two right merges do you lose?
2. **Turn a guard off.** First read what the guard stopped, with
   `npm run lab:kg-merges -- --outcome lexical`. Then run `npm run graph:build -- --no-lexical-guard`
   (+25 merges) and `-- --no-cooccur-guard` (+14, 3 self-loops), and judge the newcomers with
   `npm run lab:kg-merges -- --sample 10 --seed 1`. How many would you keep?
3. **Link instead of merge.** Run `npm run graph:build -- --link-not-merge`, then
   `npm run lab:kg-merges -- --node "Exchange EWS"`. Its would-be aliases are now separate nodes with
   `SAME_AS` edges weighted by cosine. Which graph would you rather browse? Why does PLAN §3 still merge
   by default?
4. **Scope and recipe.** Run `--no-project-scope` and look up `docker-compose.yml` with `--node`.
   Then run `--embed-recipe name+type` and sample its 305 merges. Why do the same thresholds mean less?
5. **Add a case.** `npm run lab:kg-resolve` runs the resolver on made-up sessions with a fake
   embedder. Add a case for a merge or a refusal that surprised you
   (`scripts/lab/kg-resolve-check.ts`).

Rebuild with no flags when you're done (or delete the scratch copy).

## Quiz

1. Why union-find instead of keeping a list of merged pairs?
   <details><summary>Answer</summary>Merges are transitive: if A joins B and B joins C, A and C are one
   node, and a cluster is a connected component. Union-find answers "which cluster is this key in?" in
   near-constant time with path compression, for every one of 11,374 mentions, and makes the cluster
   caps and seed checks one `find` each.</details>
2. "OpenAI-style API" and "Qwen3.6-27B-FP8" have cosine 0.967. What is the cosine measuring there, and
   what stops the merge?
   <details><summary>Answer</summary>Topic, not identity: both are short names about LLM APIs, and in
   one type that dominates the vector. The lexical guard stops it: the names share no word, neither
   contains the other, and there's no long common token.</details>
3. What does the co-occurrence guard assume, and when would it be wrong?
   <details><summary>Answer</summary>That the model already resolved entities within one reply: two
   names it listed for the same session are two things. It would be wrong when a model lists a synonym
   separately in one reply ("the lesson chat panel, i.e. the AI chat panel"). Here it blocked 20
   merges, all wrong.</details>
4. Why is raising the Component threshold a trade and not a fix?
   <details><summary>Answer</summary>Component precision is flat (~84% from 0.86 to 0.90), because its
   errors are siblings that embed close at every level. Raising the threshold only removes merges: from
   0.86 to 0.88, 3 wrong and 18 right. It was worth it only because an over-merge is silent.</details>
5. Why are node vectors cached on the laptop and never shipped in star.db?
   <details><summary>Answer</summary>The runtime never reads them. They would add megabytes to every
   `push:db` for nothing. Re-embedding isn't bit-stable either: of 7,665 texts embedded twice, 2,460
   came back identical and the rest drifted by up to 6×10⁻⁴ (1 − cosine), enough to flip a pair that
   sits within a thousandth of a threshold. The cache makes the build reproducible and offline.</details>

## Read

- Binette & Steorts, *(Almost) all of entity resolution* (Science Advances, 2022; arXiv 2008.04443):
  the whole pipeline in one survey: blocking, pairwise scoring, clustering and evaluation. Here
  blocking is the 10 nearest units in a type, scoring is cosine plus guards, clustering is
  union-find, and evaluation is reading merges.
- Fellegi & Sunter, *A Theory for Record Linkage* (Journal of the American Statistical Association,
  1969): the original decision rule, with two thresholds, a "possible match" band between them and a
  human clerk for that band. `--report-merges`' nearest refusals and nearest merges are that band.
- Sedgewick & Wayne, *Algorithms* (4th ed.), §1.5 "Case Study: Union-Find": from quick-find to
  weighted quick-union with path compression, and why it's near-constant per operation. Tarjan (JACM,
  1975) has the full analysis.

## Walk me through it

> "I'm learning entity resolution. Read `docs/lab/07-entity-resolution.md` and the files it points to
> (`src/lib/kg/resolve.ts`, `scripts/build-graph.ts`, `scripts/lib/embed-cache.ts`,
> `config/kg-overrides.json`, `scripts/lab/kg-merges.ts`, `scripts/lab/kg-resolve-check.ts`). Walk
> me through how it works in this repo one concept at a time. Start with seeds, types and canonical
> keys and the union-find over them. Then the tech-map's variant/member split, the embedding step
> (blocking, thresholds, the lexical and co-occurrence guards, the cluster cap) and how edges and
> mentions are assembled. Ask me to predict before you reveal, show the exact code, and quiz me at
> the end. Don't change any files."
