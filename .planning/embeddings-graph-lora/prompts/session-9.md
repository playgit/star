---
model: fable
effort: max
rationale: "over-merging silently corrupts the graph, the gate is a 20-sample manual check, and the thresholds set here persist"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model fable` and `/effort max` (autopilot applies it automatically).

---

# Session 9 of 15 — Entity resolution

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4 (esp. §3 rows on merges, node embeddings, `FORK_OF`), then §5 "Session 9"; `TRACKER.md` — confirm Session 8 is ✅, mark row 9 🟡.
2. `CLAUDE.md`; `src/lib/kg/{schema,types,norm}.ts`, `scripts/build-graph.ts`, `scripts/extract-graph.ts` (the validated `kg_raw` JSON shape), `src/lib/tech.ts` (`extractTech`, `KEYWORD_TECH`), `src/lib/llm/embed.ts` (`embedDocuments`, `fromBlob`), `config/kg-overrides.json`.
3. Wanda reachable (embedding the node strings needs it; the cache makes re-runs offline).

## Objective

Turn thousands of LLM-named mentions into one clean set of nodes and evidenced edges — and make every merge decision inspectable and tunable, because *that* is the lesson.

## Do

1. **`src/lib/kg/resolve.ts`** (pure functions; `embed: (texts) => Promise<Float32Array[]>` injected):
   1. **Seeds** (before any LLM entity): Project nodes (aliases: name, slug, group_slug, every link text from `PROJECT_LINK_RE` over knowledge docs), Technology nodes for `TECH_LABELS` (aliases: the label + each `KEYWORD_TECH` keyword), `seeds.ExternalSystem` from overrides; all `how='seed'`.
   2. **Canonical keys** via `normName`/`canonicalKey` (Component/Decision/Problem project-scoped to the session's project; Concept/ExternalSystem global); plural folding pass (key ending in `s` whose singular exists in the same type → alias).
   3. **Deterministic mapping**: Technology surface → `extractTech(name)`: exactly one label → alias `how='tech-map'`; zero → new Technology node (listed in the report so `KEYWORD_TECH` can grow); ≥ 2 labels → drop (it's a list). Unknown Project → retype to ExternalSystem. Apply overrides `merge` / `split` (never embedding-merge these keys) / `retype`.
   4. **Exact-key union-find**; display name = most frequent surface form (ties → shortest); description = longest among the top-3 most-mentioned sessions.
   5. **Embedding merge** within type (and project scope for scoped types): embed `"{type}: {name} — {description}"` per cluster through a laptop-only cache `data/kg-embed-cache.sqlite` (gitignored; key = sha1 of the text; add to `.gitignore`); candidate pairs = top-10 nearest by brute-force dot product over `Float32Array`s (~4k × 4k × 2560 ≈ seconds); merge `a,b` iff same type (+ same `project_id` for scoped types) **and** cosine ≥ `THRESHOLD[type]` (Technology 0.92, ExternalSystem 0.88, Component 0.86, Concept 0.85, Problem 0.88, Decision 0.90; env `KG_THRESHOLD_<TYPE>`) **and** the lexical guard (token-Jaccard ≥ 0.2, or one normalised name contains the other, or a shared token ≥ 5 chars); union-find again; a cluster may not exceed 12 raw keys (refusals logged `cluster-size`); record `how='embed:<cos>'`.
   6. **Stats + edges**: `mention_count`, `session_count`, `first_seen`/`last_seen`; map relation endpoints through aliases; drop self-loops; aggregate by `(src, dst, rel)` → `evidence_count` = distinct sessions = `weight`; every surviving `(relation, session, quote, field)` → `kg_mentions` with `edge_id`; entity-only mentions → `kg_mentions` with `node_id`; Session→entity `MENTIONS` edges derived from mentions.
2. **`scripts/build-graph.ts`** gains the LLM layer (deterministic → resolution → nodes/edges/mentions in the same wipe-and-rebuild transaction; `degree` excludes doc edges; `meta.kg_prompt_version`, `kg_params` JSON of thresholds/knobs) and the **learning knobs**: `--threshold-<type> X`, `--report-merges` (the 40 merges closest to the threshold ± 0.04 with names/descriptions/cosine, and the 40 nearest refusals), `--no-lexical-guard`, `--embed-recipe name|name+type|full`, `--no-project-scope`, `--no-tech-map`, `--link-not-merge` (keep candidates apart, joined by `SAME_AS` edges with weight = cosine), `--no-embed-merge` (offline fallback); every knob prints a before/after count table; always print the `kg_aliases.how` histogram, nodes by type, edges by rel×source, isolated LLM-node %, quote-verified rate (from `kg_raw`), top-20 by degree.
3. **Build and tune**: full build; read `--report-merges`; adjust one or two thresholds or add overrides; rebuild; record the thresholds used and the 20-sample precision check in `docs/lab/07-entity-resolution.md` (canonicalisation, union-find, why embeddings + a lexical guard, the threshold/recall trade-off with real examples from the report, what each knob showed).

## Boundaries

No UI, no copilot. Don't re-extract (read `kg_raw`). Don't ship node vectors in `star.db`. Don't touch extraction prompts.

## Learning note (part of the gate)

`docs/lab/07-entity-resolution.md` in the `PLAN.md` §4 template: **What & why** (canonicalisation, union-find, why embeddings *plus* a lexical guard, the threshold/recall trade-off with real pairs from `--report-merges`, what each knob showed, the 20-sample precision check) · **Predict** ("will 'FTS rebuild' and 'FTS drop' merge at 0.85?", "which type needs the highest threshold?") · **Try** (`--report-merges` at the Concept threshold ± 0.03; `--no-lexical-guard` and count new merges; `--link-not-merge` then browse a `SAME_AS` pair) · **Quiz** · **Read** (a survey on entity resolution/record linkage; the union-find algorithm) · **Walk me through it** (`src/lib/kg/resolve.ts`, `scripts/build-graph.ts`). Glossary: *entity resolution, alias, union-find, lexical guard, over-merge*.

## Verification gate

- `docs/lab/07-*.md` has all six template sections; glossary updated.
- `npm run graph:build` completes (< 2 min with a cold embed cache; seconds warm); the `how` histogram, type/rel tables and top-20 are printed.
- Sample 20 `embed:*` merges from `kg_aliases` (list them in the note): ≥ 90 % are genuinely the same entity.
- Isolated LLM nodes < 15 %; top-20 by degree contains the expected hubs (TypeScript, Next.js, SQLite, LM Studio, star, the copilot…); `SELECT COUNT(*) FROM kg_nodes WHERE name LIKE '%@%'` = 0.
- `--link-not-merge` and `--no-lexical-guard` runs are recorded in the note with their count deltas (then rebuild with the chosen settings).
- `npx tsc --noEmit && npm run lint` clean.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 9 → ✅ + log entry (thresholds chosen); one commit.
3. Output `prompts/session-10.md` (without frontmatter; mention `/model sonnet` `/effort high`).
