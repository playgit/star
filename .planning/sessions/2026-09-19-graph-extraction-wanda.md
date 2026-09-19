# Session: Graph extraction on Wanda (roadmap S8)

**Date:** 2026-09-19
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`
**Runtime:** `opus/max (autopilot attempt 1)`

## Summary

Session 8 of the embeddings/graph/LoRA roadmap built LLM graph extraction and ran it over the whole
corpus on Wanda's `qwen3.8-27b`.

- **The script.** `npm run graph:extract` (`scripts/extract-graph.ts`) sends each session (title,
  headline, then summary/decisions/remaining work at 3,000/2,000/1,000 characters, with the budget
  rolling forward) under a strict `response_format: json_schema`. Thinking is off and temperature 0.1.
- **The validator.** Every reply goes through `validateExtraction` (new, pure, in
  `src/lib/kg/norm.ts`). It cuts the arrays to the limits and runs a privacy screen: emails,
  `user@host`, credential-shaped tokens, author local-parts and `ban`. Each relation's verbatim quote
  goes through `verifyQuote`. Endpoints resolve by `normName`, a type pair `REL_PAIRS` doesn't allow is
  downgraded to RELATES_TO (keeping `was`), and unanchored entities are dropped. The result is
  upserted into `kg_raw` as a `StoredExtraction`.
- **Iteration.** The first prompt was already far inside the gate on the two stand-ins for the
  missing `star` project: marvin-base 25 sessions, 0.8% quote drops; nexusos 25, 0.4%. So no rewrite
  was needed.
- **The batch.** 1,067 sessions in **130.8 min** at concurrency 8, 0 failures,
  **1,804,001 prompt + 1,155,144 completion tokens** (~147 completion tokens/s). With the iteration rows
  and the re-asks, the stored totals are 1,884,865 + 1,209,544.
- **Over all 1,117 rows:** 10,842 relations proposed, 10,649 kept.
  - **Quote-drop rate 1.4%** (150). 122 of those are "…" elisions.
  - 944 downgrades (8.9%), 8 relations and 1 entity dropped for privacy.
  - 11,374 entities: Component 31%, Decision 20%, Technology 16%.
- **Gate checks.** A re-run reports `pending=0`. `--force --limit 3` re-asked exactly sessions 73, 74
  and 372, and the other 1,114 rows are byte-identical to the snapshot. `kg_raw` holds 0 emails, and
  its 45 rows containing `@` are all explained. `tsc` and lint are clean.
- **Docs.** Note 06 has its Extraction parts in all six sections. There are 3 new glossary terms.
  CLAUDE.md and README cover the new commands and the extraction gotchas.
- Not deployed and no `push:db`: there is no UI for the graph yet.

## Changes

- `scripts/extract-graph.ts` (new): the extraction step.
  - Flags: `--limit`, `--project`, `--since`, `--session`, `--force`, `--dry-run`, `--stats`,
    `--no-schema`, `--url`, `--model`, `--concurrency`. Env: `KG_LLM_URL`, `KG_LLM_MODEL`,
    `COPILOT_API_KEY`.
  - `PROMPT_VERSION = "kg-v1"`; the system prompt's relation lines are rendered from `REL_PAIRS`.
  - The request: `SCHEMA` / `RESPONSE_FORMAT`, plus a `SHAPE` line that only `--no-schema` adds.
    `assembleInput` / `clip` build the input.
  - A worklist SQL with a LEFT JOIN on `kg_raw`, and an upsert.
  - A reply that doesn't parse is asked once more at twice `max_tokens`.
  - A preflight `GET /models` with a VPN hint, and a refusal of more than 25 sessions against a local
    URL. `--project star` explains that Star doesn't index itself.
  - Progress every 25 with an ETA. The `report()` shows drops by reason, downgrades by original rel ×
    type pair, rels, quote fields, entity types, the Technology-label share and tokens. The last
    line is `pending=<n>`.
- `src/lib/kg/norm.ts`: `hasPersonalData` (email / `user@host` / secret regexes, incl. `hf_…` with a
  capital), `EXTRACTION_LIMITS`, `ValidationContext` and `validateExtraction`. Existing functions are
  unchanged.
- `src/lib/kg/types.ts`: `VerifiedRelation` (`field`, `was?`), `RelationDropReason`,
  `EntityDropReason`, `DroppedRelation`, `ExtractionStats`, `StoredExtraction`.
- `src/lib/kg/schema.ts`: comments only. The `kg_raw` comments now describe the validated JSON,
  `model = NULL`, and `dropped_relations` = quote failures.
- `src/lib/llm/client.ts`: `chatComplete` (returns `content`, `finishReason` and `usage`, and takes
  `extra` body fields). `chatOnce` delegates to it; request bodies were verified byte-identical against
  a fake server (enrich and atlas shapes).
- `scripts/lab/kg-norm-check.ts`: 13 new cases (7 privacy, 6 validator), 37/37 pass.
- `package.json`: `graph:extract` → `tsx scripts/extract-graph.ts`.
- `docs/lab/06-knowledge-graphs.md`: the header; an "Extraction (Session 8)" part in What & why;
  Predict 4–6 with answers from the batch; Try 4–6; Quiz 6–8; Read (Wadhwa et al. 2023, the vLLM
  Structured Outputs docs, Willard & Louf 2023 + XGrammar); the walkthrough prompt; two older lines
  fixed (who fills `kg_mentions`, who reads `ban`).
- `docs/lab/README.md`: index row 06, lab commands, the graph:extract paragraph, glossary
  (*structured output*, *quote verification*, *prompt version*).
- `CLAUDE.md`: commands (`graph:extract`, `graph:build`, `lab:kg-norm`), an architecture paragraph on
  the graph, `chatComplete`, and a "Graph extraction runs on Wanda…" gotcha.
- `README.md`: usage step 5 (the knowledge graph), `lab:kg-norm`.
- `.planning/embeddings-graph-lora/PLAN.md`: status line, "Verified in Session 8" (§1), "As built in
  Session 8" (§2), the §5 Session 8 as-run note. `TRACKER.md`: row 8 ✅, session log, open items.
- `data/star.db` (gitignored): 1,117 `kg_raw` rows (3.6 MB of JSON, file 110.8 → 115.4 MB).

## Decisions & Rationale

- **Substitute projects for `star`**: marvin-base (infra, 71 sessions) and nexusos (web app, 181).
  This is the TRACKER open item's default. Two unlike projects exercise both Technology naming styles
  (26% vs 76% on a known label).
- **No prompt rewrite.** v1 gave 0.8% / 0.4% quote drops and consistent names on the first pass. Two
  experiments were measured and rejected:
  - a "write compact JSON" instruction: ignored under the grammar, since the model still indents
    (~20% of the characters);
  - a "portfolio projects named in this log" hint: project names match generic words in other
    projects' sessions ("management" 160×, "claude.md" 140×, "network" 136×), so it would mislead.
- **Concurrency stays 8** though the batch took 131 min, not the planned 70–100. The model decodes at
  15–18 tok/s per request, and Wanda (~12 slots) is shared with the copilot and other users.
- **`kg_raw.json` = the validated reply plus `dropped` and `stats`**, not the raw text. Session 9
  reads `entities`/`relations`. The dropped relations (except privacy ones) keep the evidence for a
  later validator change. `was` keeps the model's intent on downgrades, so widening `REL_PAIRS` needs
  no re-extraction.
- **`dropped_relations` counts quote failures only.** That makes the gate's
  `SUM(dropped_relations)` the quote-drop count; the other reasons are in `json.stats`.
- **The privacy screen goes beyond the spec.** It also catches `user@host` (ssh targets like
  `admin@gx10`, a `user:password@localhost` DSN) and credential-shaped tokens (one session holds a
  truncated `hf_…` token). It screens quotes as well as names, so `kg_raw` never stores an email. A
  description with personal data is blanked, and privacy drops are counted but never stored.
- **npm-scope `@` stripped from a leading `@scope/pkg` name**, because `normName` drops it anyway. Other
  `@`s in names were left for Session 9: the validator couldn't change mid-batch.
- **`--no-schema` gets a `SHAPE` line; the kg-v1 prompt doesn't.** Try 5 showed that without the
  schema the model names the relation `type`, so all 26 relations fell to RELATES_TO. The schema-mode
  system prompt was verified byte-identical afterwards, so no version bump was needed. No batch row
  was made without the schema.
- **`chatComplete` in the shared client** rather than a private fetch: extraction needs `usage`,
  `finish_reason` and `response_format`, and `chatOnce` now delegates with identical bodies.

## Remaining Work

- **Session 9 (resolution)** reads `kg_raw`:
  - 944 downgrades: USES Component→Concept 183, DEPENDS_ON Component→Concept 93, USES Project→Concept
    93, PART_OF Project→Component 81 (reversed direction), DECIDED Project→Concept 80 (a decision typed
    as Concept). `was` is there to widen `REL_PAIRS` or retype.
  - Surface variants with different keys, e.g. "Node Intake page" (32) / "NodeIntakePage" (28) in
    nexusos.
  - Portfolio projects typed as something else ("sovereign-translate" as Technology in session 205).
  - Entity names with `@` (`@dnd-kit`, "Use @tailwindcss/vite plugin"): its gate wants no `@` in
    `kg_nodes.name`.
  - Technology names off the labels: 45% (Playwright 96, vLLM 33, Prisma 22, LiteLLM 19, Traefik 18,
    Caddy 14, k3s 12…). One model name ("qwen3.8-27b") is typed as a Technology.
- **Session 10:** 61 kept quotes mention "Kam". This is verbatim session text, already shown on
  `/sessions`, not an entity. Hostnames on kamstar.net (`transmeet.kamstar.net`) are entities; Kam's
  call whether to `ban` them (TRACKER open item).
- **Session 12:** `graph:extract` with nothing pending makes no network call and ends `pending=0`.
  A pending session costs ~7 s of batch time at concurrency 8, a cold full run ~2¼ h. A sync gate
  should count first (`--dry-run`'s last line says how many are pending).
- `--no-schema` against LM Studio itself is untested; it was run on Wanda only.
- A re-ask isn't deterministic at temperature 0.1: session 73 gave 10 relations, then 12.

## Resumption Context

Key files to review when picking this up:
- `scripts/extract-graph.ts` (prompt, schema, `assembleInput`, `report`)
- `src/lib/kg/norm.ts` (`validateExtraction`, `hasPersonalData`), `src/lib/kg/types.ts` (`StoredExtraction`)
- `docs/lab/06-knowledge-graphs.md` (Extraction parts)
- `.planning/embeddings-graph-lora/prompts/session-9.md`

Suggested opening prompt for next session:
> "Run `/session .planning/embeddings-graph-lora`: Session 9 (entity resolution over the kg-v1 `kg_raw` rows)."
