# Embeddings, Atlas, Knowledge Graph & LoRA Lab — Tracker

> The last action of every session is to (1) confirm its verification gate passed, (2) update the row below, and (3) surface the next session's kickoff prompt. If a gate fails, mark the row ⛔, record the blocker here, and **stop** — do not start the next session. If you need a decision the plan doesn't settle and cannot ask for it, mark the row ⛔ with `Needs decision: <question — options>` and **stop**.

Plan: `PLAN.md` (authoritative). Prompts: `prompts/session-N.md`. Session logs go to the shared `.planning/sessions/` (with `**Roadmap:** .planning/embeddings-graph-lora`).

## Status board

| # | Session | Status | Key artifacts | Verification | Notes |
|---|---|---|---|---|---|
| 1 | Foundations + canary deploy | 🟡 | `src/lib/llm/{client,config,embed}.ts`, `scripts/lib/env.ts`, `src/lib/md-sections.ts`, sqlite-vec in `db.ts`/`next.config.ts`/`Dockerfile`/compose, `scripts/lab/cosine-by-hand.ts`, `docs/lab/01` | tsc+lint; `enrich` 0-pending; build traces sqlite-vec; `lab:cosine` sane; deploy log clean | |
| 2 | Embed pipeline | ⬜ | `src/lib/chunking.ts`, `scripts/embed.ts`, `scripts/lab/chunk-stats.ts`, `sync-data.sh` [n/5], first full index pushed | idempotent re-run; readonly-open check; `sync` no-change skips Wanda | |
| 3 | Hybrid search | ⬜ | `src/lib/search.ts`, `ftsQuery` OR fallback, `scripts/search.ts`, `/search` modes + provenance badges, `docs/lab/02` | CLI tables 3×3; degrade path no 500 | |
| 4 | Similar items + copilot retrieval | ⬜ | `SimilarBlock`, async `runTool`, hybrid `search_sessions`/`search_knowledge`, `find_similar`, help rewrite, deploy | copilot rows; `VEC #` on the box | |
| 5 | Eval harness + quantisation labs | ⬜ | `eval/questions.jsonl`, `scripts/eval-retrieval.ts`, `lab:quant`, `lab:mrl`, `docs/lab/05`, `EMBED_DIMS` decision | 4-system table; decision recorded | needs Kam to validate the question set |
| 6 | Atlas | ⬜ | `scripts/atlas.ts`, `atlas_*` tables, `/atlas` + `AtlasMap`, `--series-*` tokens, `docs/lab/03` | deterministic re-run; highlight; works on box | |
| 7 | Graph schema + deterministic build | ⬜ | `src/lib/kg/{schema,types,norm}.ts`, tech/shared exports, `build-graph.ts` (deterministic), `kg-overrides.json`, `docs/lab/06` | node/edge counts exact | |
| 8 | Graph extraction | ⬜ | `scripts/extract-graph.ts`, prompt v1 + schema + validators, `kg_raw` full run | drop rate < 25 %; 0 pending; no emails | ~70–100 min Wanda batch in background |
| 9 | Entity resolution | ⬜ | `src/lib/kg/resolve.ts`, embed cache, merge report + knobs, full build, `docs/lab/07` | 20-sample merge precision ≥ 90 %; isolated < 15 % | |
| 10 | Graph read API + node pages | ⬜ | `src/lib/kg/queries.ts`, `/graph/[id]`, project chips, minimal `/graph`, `--kg-*` tokens, help | pages usable without JS | |
| 11 | GraphView island + `/graph` | ⬜ | `GraphView.tsx`, `graph/actions.ts`, full `/graph`, ego graphs | hover/drag/zoom; Docker build; works on box | |
| 12 | Graph copilot + GraphRAG + pipeline | ⬜ | graph tools, prompt tier, `graphrag.ts`, `eval` hybrid+graph, `sync-data.sh` graph gate, `docs/lab/08`, CLAUDE/README | 5 graph questions; sync skips at 0 pending | |
| 13 | LoRA I — lab scaffold + dataset | ⬜ | `lab/lora/` (uv, `llm.py`, `retrieve.py`, `make_dataset.py`), `/api/retrieve` (gated), `data/mix/*.jsonl`, `docs/lab/09` | samples read well; holdout assertion passes | ~35–50 min generation in background |
| 14 | LoRA II — train + evaluate | ⬜ | LoRA configs, smoke + full adapter, `evaluate.py`, `results/results-<date>.md` | val loss falls; 4-arm results | 75–125 min training; unload LM Studio first |
| 15 | LoRA III — ship + write-up | ⬜ | `export.sh`, LM Studio model, copilot on tuned model, `docs/lab/README.md` | `lms ls`; tools parse; write-up linked | |

Legend: ⬜ Not started · 🟡 In progress · ✅ Done · ⛔ Blocked

## Open items / blockers

- [ ] VPN/LAN access to Wanda is required for sessions 1 (lab:cosine), 2, 5, 8, 9, 13, 14 — check `curl -sk https://wanda-gpu-2.lat.internal.ru.com/v1/models -H "Authorization: Bearer $COPILOT_API_KEY"` before starting.
- [ ] Session 5: Kam validates/edits the drafted `eval/questions.jsonl` before the numbers are trusted (a headless run continues with the draft and says so).
- [ ] Session 13/14: confirm MLX wheels for the uv-managed CPython 3.12 install on this macOS; `lms unload -a` before training.
- [ ] Session 11: `d3-force` becomes a runtime dependency — the mac lockfile preflight in `deploy.sh` must pass.
- [ ] Study cadence (Kam, not a session task): after each of Sessions 1–6, do the new note's Predict → Try → Quiz before starting the next session; use its "Walk me through it" prompt in a fresh Claude session when something is fuzzy. See `PLAN.md` §4 "The learning layer".

## Session log

(none yet — Session 1 is next)
