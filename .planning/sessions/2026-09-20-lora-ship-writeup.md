# Session: LoRA III — ship the adapter, close the course

**Date:** 2026-09-20
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`
**Runtime:** `opus/high (autopilot attempt 1)`

## Summary

The last session of the 15-session roadmap. Wrote `lab/lora/export.sh` (fuse an adapter into its
base with `mlx_lm.fuse`, install the fused MLX folder under `~/.lmstudio/models/star/`, print the
`lms load` and `COPILOT_*` lines), ran it on `adapters/qwen3-4b` to produce `star-copilot-4b`
(7.5 GB), loaded it in LM Studio and put it in front of the real copilot. Then measured it: the
same five questions through `POST /api/copilot/chat` against three models — the fused LoRA, the
untuned Qwen3-4B base, and Wanda's `qwen3.8-27b` — with every emitted link checked against
`star.db`. Tool calls stream and parse through the copilot (the gate), but the tuned model loops on
one tool until `MAX_TOOL_ROUNDS` runs out and then prints a raw `<tool_call>` block as its answer on
3 of 5 questions, where the base answered all five. It is 3× faster and worse at every job the
copilot has, so it stays installed and unshipped; `config/portfolio.json` still points at Wanda.
Closed the course with **The arc** in `docs/lab/README.md` — every technique side by side with what
it cost (minutes, tokens, MB of `star.db` measured with `dbstat`, new dependencies) and what the
measurements say it bought — plus five surprises, six open experiments, a completed glossary and a
whole-course "Walk me through everything" prompt. Audited all eight notes against the PLAN §4
six-section template (no gaps found) and ran the full PLAN §7 end-to-end verification.

## Changes

- `lab/lora/export.sh` — **new.** Reads the base out of `adapter_config.json` (so a fused model can
  never be built on the wrong base), adds `--dequantize` only when that base's `config.json` has a
  `quantization` block, fuses to `export/<name>/`, copies to `~/.lmstudio/models/star/<name>/`,
  prints the next commands. `DEQUANT` is a string, not an array — macOS bash 3.2 trips over an empty
  array expansion under `set -u`.
- `docs/lab/09-lora.md` — new `### Shipping it: fuse, import, and what it feels like (Session 15)`:
  what fusing computes and why 58 MB becomes 7.5 GB, the three export steps, the `lms load` key-vs-path
  trap, the three-arm feel-test table, and the diagnosis of the `<tool_call>` leak. New Try 7 (the
  tuned/base copilot A/B the prompt asked for), two new Quiz items (fusing's trade; which half of the
  failure is data and which is harness), header and walkthrough prompt updated.
- `docs/lab/README.md` — new `## The arc` section (retrieval table, generation table, the bill,
  five surprises, open questions, the whole-course walkthrough prompt); notes table 09 → Sessions
  13–15; the audit result recorded; LoRA train/eval/export commands and the `COPILOT_MODEL` swap
  recipe added to Lab commands; five glossary terms added (fusing, tool fidelity, feel test,
  closed-book, robustness win vs ranking win); "How to study" now points at both.
- `lab/lora/README.md` — `## Export to LM Studio` replaces the "arrives in Session 15" placeholder:
  the three steps, the copilot swap, how to install the untuned base for an A/B, the GGUF note.
  Two new gotchas (`lms load` wants the model key; two 4B models is 16 GB). `export.sh` and
  `export/` added to The pieces.
- `README.md` — new `### Learning lab` section (one-line-per-note table, what The arc contains),
  the LoRA lab commands, and `/graph` + `/graph/[id]` added to the page map (they were missing).
- `CLAUDE.md` — LoRA lab train/eval/export commands, the `COPILOT_MODEL` swap recipe and why the
  tuned model was not shipped, the arc pointer, `export/` warning on the `lab/` gotcha, and the
  image-excludes line updated.
- `.dockerignore` — `lab` and `eval` excluded from the build context. `COPY . .` in the build stage
  would otherwise have shipped the Python lab into the image for the first time with this deploy.
- `.planning/embeddings-graph-lora/PLAN.md` — §7 item 2's "< 1 min" corrected to the measured
  1 m 55 s, with the three reasons.
- `.planning/embeddings-graph-lora/TRACKER.md` — row 15 → ✅, session-log entry, open items.

## Deviation from the plan

**Two commits, not one** — the same deviation Session 1 recorded, for the same reason.
`scripts/deploy.sh` ships HEAD and refuses a dirty tree, and the gate requires verifying the
deployed artifact on the box (PLAN §7 items 4 and 6). So the code and docs went in `fdea289`, the
deploy ran, the box was verified, and this summary plus the ✅ tracker row follow in a second
commit rather than the tracker claiming a PASS that had not been observed yet.

## Decisions & Rationale

- **Fused the final adapter (iter 1500), not the best-val checkpoint (iter 1000).** Val loss was
  lower at 1000 (1.235 vs 1.288), but `adapters.safetensors` at 1500 is exactly what Session 14's
  four-arm table measured. Shipping a different checkpoint would have made the results file describe
  a model that no longer exists. The 1000 checkpoint is still on disk if anyone wants the ablation.
- **No GGUF.** LM Studio runs MLX natively on Apple silicon, `mlx_lm.fuse --export-gguf` is
  Llama-family only, and Qwen3 is not one. Documented the llama.cpp route in both READMEs rather
  than walking it — it would have bought nothing this session could measure.
- **Installed the untuned base as a second LM Studio model** (`star/qwen3-4b-base`, another 7.5 GB)
  rather than A/B-ing against Wanda alone. Without it the comparison confounds "tuned vs untuned"
  with "4B vs 27B" and "local vs remote", and the interesting result — the *same base* answers all
  five questions and the tuned one doesn't — would have been invisible.
- **Left the tuned model unshipped and said so in three places.** The gate asked whether tool calls
  parse; they do. It did not ask whether the model is better, and it isn't. Changing
  `config/portfolio.json` to point at it would have been the wrong read of a passing gate.
- **Did not fix the `sync` graph-staleness gate.** Every `ingest` bumps `meta.last_ingest` past
  `meta.kg_built_at`, so `graph:build` always runs inside `npm run sync` and the skip branch is
  unreachable. It is idempotent and costs 2.6 s. Changing pipeline gating on the roadmap's final
  session is outside this session's boundaries; recorded in PLAN §7 and as an open item instead.
- **Ran the "unreachable EMBED_URL" degrade check locally, not on the box.** It exercises the same
  `search()` catch path, and simulating it on the devserver means editing `docker-compose.yml` on a
  machine whose compose file the TLS gateway script also rewrites.

## Remaining Work

None for the roadmap — all 15 sessions are ✅. Open items carried forward:

- **9 of 33 project briefs are stale** (`sls-2026`, `marvin-base`, `transmeet`, `RISE-interactive`,
  `astrolabe-demo`, +4). `npm run sync` nudges about it every run. Fix: `/build-knowledge` in Claude,
  then `npm run knowledge:push`. Not a Session 15 job — whole-history synthesis is deliberately a
  Claude task, not a script.
- **`graph:build` always runs inside `npm run sync`** (above). A one-line fix would be to compare
  `kg_built_at` against the *last ingest that changed something*, or to drop `last_ingest` from the
  staleness test and keep `last_knowledge_sync` plus pending extractions.
- **The six experiments in `docs/lab/README.md` § Open questions** — the `data/plain` RAFT ablation,
  a multi-turn tool dataset (the concrete fix for the failure above), RRF leg weights, a bigger eval
  set, non-naive graph fusion, int8/1024-d vectors at 10× corpus.
- `/archive-roadmap` will retire `.planning/embeddings-graph-lora/` into `.planning/archive/`.

## Resumption Context

Key files to review when picking this up:
- `docs/lab/README.md` — the index and **The arc**; the single best re-entry point to the whole course
- `docs/lab/09-lora.md` § *Shipping it* — the export, the feel test, and the diagnosis
- `lab/lora/export.sh`, `lab/lora/README.md` § *Export to LM Studio*
- `lab/lora/results/results-2026-09-20.md` — the four-arm table the feel test sits beside
- `.planning/embeddings-graph-lora/TRACKER.md` — all 15 rows, with each session's runtime profile

Suggested opening prompt for next session:
> "The embeddings/graph/LoRA roadmap is complete (15/15). Read `docs/lab/README.md` § The arc and
> `.planning/embeddings-graph-lora/TRACKER.md`. I want to pick one of the open experiments listed
> under 'Open questions, and the next experiments' — talk me through which one would teach me the
> most per hour, then plan it."
