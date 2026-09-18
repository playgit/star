---
model: opus
effort: max
rationale: "prompt iteration plus verifyQuote fuzzy matching; quality is judged by reading outputs"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort max` (autopilot applies it automatically).

---

# Session 8 of 15 — Graph extraction

> Shortcut: run **`/session`** and it does everything below automatically. This session launches a ~70–100 min Wanda batch — start it as early as possible and do the docs while it runs (headless runs must wait for it synchronously).

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 8"; `TRACKER.md` — confirm Session 7 is ✅, mark row 8 🟡.
2. `CLAUDE.md`; `src/lib/kg/{schema,types,norm}.ts`, `src/lib/llm/{client,config}.ts`, `scripts/enrich.ts` (progress/flags style), `scripts/embed.ts` (resumable worklist style), `config/portfolio.json` (`gitAuthors`), `config/kg-overrides.json`.
3. Wanda reachable (see Session 1's curl). `https://wanda-gpu-2.lat.internal.ru.com/llms.txt` (`curl -k`) for the `json_schema` / thinking / timeout behaviours.

## Objective

Extract entities and *evidenced* relations from every session with `qwen3.8-27b`, store the raw results resumably in `kg_raw`, and run the full batch on Wanda.

## Do

1. **`scripts/extract-graph.ts`** (`npm run graph:extract`; flags `--limit N --project slug --since YYYY-MM-DD --force --url --model --concurrency 8 --dry-run --no-schema`; env `KG_LLM_URL`, `KG_LLM_MODEL`, `COPILOT_API_KEY`; defaults Wanda `https://wanda-gpu-2.lat.internal.ru.com/v1`, `qwen3.8-27b`, timeout 180 s (gateway is 200 s), `max_tokens` 2000, temperature 0.1, `chat_template_kwargs: {enable_thinking: false}`): `loadLocalEnv()`; `PROMPT_VERSION = "kg-v1"`; worklist `SELECT s.* FROM sessions s LEFT JOIN kg_raw r ON r.session_id=s.id AND r.prompt_version=? WHERE r.session_id IS NULL [filters] ORDER BY s.date`; `pool(…, concurrency)` with `withRetry`; one `kg_raw` row per success (validated JSON, token counts from `usage`, `dropped_relations`); progress every 25 like enrich; `--dry-run` prints the rendered prompt for one session and exits.
2. **Input assembly** (cap 6,000 chars): headline in full; summary ≤ 3,000; decisions ≤ 2,000; remaining_work ≤ 1,000; unused budget rolls forward; total < 80 chars → store an empty extraction so it isn't retried.
3. **System prompt** — write it in full in the script (essentials): you extract a knowledge graph from ONE work-session log; reply with ONLY JSON matching the schema. Entity types with one-line definitions + examples: Project (current project given; others only when named), Technology (prefer the known labels' spelling), Component (module/service/script/page/table/file-area inside a project), Concept (pattern/technique), Decision (phrased as the choice), Problem (bug/blocker/failure mode), ExternalSystem (outside system/machine/service/API). **NEVER extract people, names, emails, usernames, credentials or tokens.** Relations (src → dst) with the allowed type pairs from `types.ts`. Rules: names are 1–5-word noun phrases keeping the text's casing; use the current project's name exactly as given when the project is the src; **every relation MUST include `quote`, a verbatim 10–200-char substring of the session text — a relation without a real quote is discarded, so do not invent one**; at most 12 entities and 15 relations, prefer what shaped architecture, direction or a fix; `description` one factual sentence ≤ 160 chars, no markdown.
   **User template**: `Current project: {name} (slug: {slug})`, `Known technology labels (prefer these spellings): {TECH_LABELS}`, date/title/headline, then `## Summary`, `## Decisions`, `## Remaining work`.
   **`response_format`**: `{type: "json_schema", json_schema: {name: "kg_extraction", strict: true, schema}}` with `entities: [{name (2–80), type ∈ enum, description (≤ 200)}]` (maxItems 12) and `relations: [{src, dst, rel ∈ enum, quote (10–220)}]` (maxItems 15), `additionalProperties: false`. `--no-schema` = plain prompt + `parseJsonReply` fallback (for LM Studio).
4. **Post-validation** (extend `src/lib/kg/norm.ts`; the validator is pure and reused by Session 9): truncate arrays to limits; `verifyQuote` against the assembled input → drop failures and count them (record `field`); relation endpoints must match an entity in the same reply by `normName` (else create the entity if the allowed table makes its type unambiguous, else drop); type-pair mismatch → downgrade to `RELATES_TO` (counted); keep entities only if referenced by a surviving relation, present in the text by `normName`, or of type Decision/Problem; privacy screen: drop entities matching an email pattern, any `config.gitAuthors` local-part, or the `ban` list. Print the drop counts per run.
5. **Iterate** on `--limit 25 --project star` (and one other project) until the quote-drop rate is < 25 % and naming looks consistent (Technology names mostly hit `TECH_LABELS`); inspect 5 `kg_raw` rows by hand. Then launch the **full run in the background** (`npm run graph:extract > /tmp/kg-extract.log 2>&1 &` or the harness's background mode; ~70–100 min at concurrency 8) and, while it runs, write the "Extraction" half of `docs/lab/06-knowledge-graphs.md` (or `06b-extraction.md`): why quotes are mandatory, structured output on Wanda, the validator, drop-rate as a quality signal, cost/time maths. Update `CLAUDE.md` (Wanda-first extraction; `PROMPT_VERSION` bump re-extracts everything; never run the batch on LM Studio).

## Boundaries

No resolution/merging (Session 9). No UI. Don't run the batch against LM Studio (`--limit 20` there only for prompt iteration). Don't change the deterministic build.

## Learning note (part of the gate)

Extend `docs/lab/06-knowledge-graphs.md` with an **Extraction** part inside each template section: **What & why** (why quotes are mandatory, structured output on Wanda, the validator, drop-rate as a quality signal, the cost/time maths) · **Predict** ("what fraction of relations will fail quote verification?", "which entity type will the model over-produce?") · **Try** (`--dry-run` on the longest session; `--force --limit 3` with `--no-schema` and compare; count `Technology` names not in `TECH_LABELS`) · **Quiz** (+3) · **Read** (a paper on LLM-based relation extraction / OpenIE evaluation; the vLLM structured-output docs) · walkthrough prompt extended with `scripts/extract-graph.ts`. Glossary: *structured output, quote verification, prompt version*.

## Verification gate

- `docs/lab/06-*.md` extended as above.
- `npm run graph:extract -- --dry-run --limit 1 --project star` prints a sane prompt; `--limit 25` completes on Wanda; 5 inspected `kg_raw` rows look right (real entities, real quotes, no people).
- Quote-drop rate < 25 % over the full batch (`SELECT SUM(dropped_relations), COUNT(*) FROM kg_raw`); `SELECT COUNT(*) FROM kg_raw WHERE json LIKE '%@%'` = 0 (or explained).
- Full run complete: a re-run reports 0 pending; `--force --limit 3` re-extracts exactly 3 and leaves the rest untouched.
- `npx tsc --noEmit && npm run lint` clean; note written.

## Finish

1. Confirm the gate passed (include the batch's token totals and wall time in the summary).
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 8 → ✅ + log entry; one commit.
3. Output `prompts/session-9.md` (without frontmatter; mention `/model fable` `/effort max`).
