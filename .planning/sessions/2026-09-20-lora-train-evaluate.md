# Session: LoRA training + the four-arm evaluation

**Date:** 2026-09-20
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`
**Runtime:** opus/max (autopilot attempt 1)

## Summary

Session 14 of the embeddings/graph/LoRA roadmap — the one the whole lab exists to reach. Session 13
built a leakage-safe SFT dataset; this session trained on it and then measured what that bought
against the RAG the dashboard already ships, on the same 45 questions.

**Training.** `mlx-community/Qwen3-4B-bf16` + rank-16 LoRA over 7 projections × the last 16 of 36
layers, `data/mix`, 1500 iterations at batch 4 (**0.61 of an epoch** over 9,797 examples), cosine
decay from 1e-4 with a 100-step warm-up, `mask_prompt` and `grad_checkpoint` on. mlx-lm opened with
`Trainable parameters: 0.365% (14.680M/4022.468M)` — Session 13's arithmetic confirmed to three
digits, against the roadmap's original "≈ 30 M". **125 minutes** on the M4 Max (01:37 → 03:42), ~0.21
it/s, ~44 tok/s, peak **17.96 GB**, 310,324 training tokens. The 1.7B smoke run (200 iters, ~10 min)
came first and traced the same curve at a quarter of the scale.

Val loss: **5.444 → 1.487 (200) → 1.408 (400) → 1.251 (600) → 1.365 (800) → 1.235 (1000) → 1.244
(1200) → 1.295 (1400) → 1.288 (1500)**. Three-quarters of the total drop happens in the first 13% of
the run — that is the adapter learning the *format* — and after iteration 1000 val turns back up
while train loss keeps falling to 1.19. Overfitting begins at roughly 0.4 of an epoch, which
retroactively justifies setting `iters` under one. The best checkpoint by val loss is
`0001000_adapters.safetensors`, not the final one; the gap is 4% and the eval deliberately used the
final adapter, because that is what the config produces and what Session 15 would ship.

**The result.** `lab/lora/evaluate.py` put the 45 held-out questions to four arms — 260 local
generations, 180 judge calls on Wanda:

| arm | judge (0–2) | EM slug | EM date | EM term | halluc. link rate | tool parse | median s | median chars |
|---|---|---|---|---|---|---|---|---|
| `base-closed` | 0.089 | 16% | 0% | 11% | 51% | 0% | 2.4 | 532 |
| `lora-closed` | 0.044 | 18% | 0% | 5% | 9% | **100%** | 0.9 | 128 |
| `base-rag` | **0.733** | **48%** | **26%** | **53%** | 9% | 0% | 4.1 | 714 |
| `lora-rag` | 0.689 | 31% | 18% | 33% | **2%** | 55% | 1.6 | 213 |

RAG beats closed-book by ~8× on the judge and neither closed-book arm scored a single 2 out of 45.
Closed-book tuning scored *below* the untouched base model (0.044 vs 0.089) — the session's sharp
pre-registered prediction, and it held: the adapter learned the copilot's confidence along with its
formatting, and a 128-character committed wrong answer earns a 0 where a 532-character hedge earned
a 1. What LoRA did buy is format: **tool-call fidelity 0% → 100%** on 20 held-out lookup prompts, and
the **hallucinated-link rate 51% → 9%** closed-book, 9% → 2% with context.

The finding worth keeping is the one that needed a new metric to see. `lora-rag` emitted 15
`/sessions/<id>` citations; **all 15 resolve to real sessions and exactly one is the right session.**
q01's answer names the right project, the right date, the right mechanism and the right session
*title*, then cites `/sessions/479` when the session is 454 — and 479 is a real page about something
else. "Does the link resolve?" and "is it the right link?" are different checks; only the second is
a citation. The report grew a third session-link column so that gap is measured rather than
anecdotal.

RAFT's claim did **not** reproduce: `lora-rag` 0.689 vs `base-rag` 0.733 is two judged points out of
90, inside a judge noise floor measured at ±0.045 by running the identical eval twice at temperature
0. Recorded as "no difference", not as a loss, and the plain-vs-RAFT ablation the three dataset
variants exist for is left as the way to settle it.

**Predictions: 2 of 5 right**, written into `docs/lab/09-lora.md` before a single generation was
scored and left there unedited. The three wrong ones are the valuable part.

## Changes

- `lab/lora/config/lora-qwen3-4b.yaml` — the real run. Every line commented, every choice explained
  in the note.
- `lab/lora/config/lora-qwen3-1.7b-smoke.yaml` — the same shape at 200 iters on the 1.7B, so the
  smoke run actually proves something about the real one.
- `lab/lora/evaluate.py` (~640 lines) — the four-arm harness:
  - questions loaded from `eval/questions.jsonl` with **loud validation** (missing `q`, an `expect`
    naming nothing, non-integer session ids, or an id/slug that is not in the DB all stop the run);
  - a **reference** per question built from the `star.db` rows the question's `expect` block names,
    which is what the judge grades against and what the exact-match sets come from — never from a
    system under test, the rule `eval/questions.jsonl` itself is held to;
  - exact match on slugs (as `/projects/<slug>`, bare, or the display name), ISO dates, and
    *distinctive terms* — defined as a title/tech word ≥ 4 chars, not a stopword, **not already in
    the question**, and appearing in ≤ 5% of session documents, which is what drops `JavaScript` and
    keeps `tabCapture`;
  - hallucinated-link counts for `/projects/` and `/sessions/` separately, plus **citation
    precision** (session links that are the *expected* session);
  - 20 tool-shaped prompts built from the **held-out** sessions, scored on `<tool_call>` JSON that
    parses and names one of the copilot's 13 real tools;
  - generation via `mlx_lm.load(base, adapter_path=…)` at temp 0, `max_tokens 300`,
    `enable_thinking=False`, two model loads covering four arms; RAG arms use `retrieve.py` →
    `/api/retrieve` wrapped in the exact RAFT `Context:` format the training lines carried;
  - LLM judge on Wanda (`qwen3.8-27b`, `json_schema {score, reason}`, concurrency 8);
  - `results-<date>.md` + a JSON twin carrying **every answer and every grade**;
  - `--rescore RESULTS.json`, which recomputes every deterministic metric from a finished run's
    answers with no GPU and no judge calls.
- `lab/lora/results/results-2026-09-20.{md,json}` — the run.
- `docs/lab/09-lora.md` — "The config, line by line", "The four arms, and who does the scoring",
  "What training looked like" (the curve), "The results"; Predict answers recorded before the eval,
  3 new Try experiments, 3 new Quiz questions, 2 new Read entries (mlx-lm LoRA docs, LLM-as-judge
  bias), walkthrough prompt extended.
- `docs/lab/README.md` — note 09 marked ✓; glossary gains *epoch, gradient checkpointing,
  catastrophic forgetting, LLM-as-judge*; the LoRA entry's stale "≈ 30 M parameters" corrected to
  the measured 14.68 M / 0.365%.
- `lab/lora/README.md` — training and evaluation commands, `--rescore`, the headline numbers, and
  four new "things that will bite".
- `PLAN.md` §3 — the base-model row records what was actually used and why.

## Decisions & Rationale

- **Kept `mlx-community/Qwen3-4B-bf16`.** The newest small Qwens in `mlx-community`
  (`Qwen3.5-4B-bf16`, `Qwen3.5-2B-bf16`, 2026-03-02) are `Qwen3_5ForConditionalGeneration` — VLMs
  with `vision_config`, image/video tokens and a multimodal chat template, so neither the template
  nor `mlx_lm.lora` matches. PLAN §3's "otherwise" branch, taken as written.
- **Evaluated the final adapter, not the best checkpoint.** `0001000` has a 4% better val loss. The
  final one is what the config produces and what gets shipped, so that is what was measured; the
  curve is recorded so the choice is visible rather than silent.
- **Session-link *correctness* became a column.** It started as a one-off analysis of why the judge
  scored a visibly-good answer 0. A number that only exists in a note rots, so it moved into the
  report — and adding it did not cost another 25 GPU-minutes because `--rescore` was written first.
- **Answer length is in the table.** `lora-rag`'s exact-match deficit against `base-rag` is mostly
  terseness (213 vs 714 median characters), and asserting that without measuring it would have been
  a guess. Recall-style metrics reward saying more.
- **Tool prompts run in all four arms**, with the RAG arms seeing them wrapped in retrieved context.
  That gives four distinct numbers instead of two duplicated ones, and it measures something real —
  whether context knocks the model out of tool-call format. (It does: 100% → 55%.)
- **Judge noise reported, not smoothed.** The eval ran twice; `lora-rag` moved 0.644 → 0.689 and the
  other three arms were identical. The ±0.045 floor is larger than the `base-rag`/`lora-rag` gap,
  which is why that comparison is written up as "no difference".

## Verification gate — PASS

- **Note extended, Predict answers recorded before the eval.** `docs/lab/09-lora.md` carries the
  config explained line by line, the four arms and the judge's biases, the curve and the results.
  The Predict block was written at ~01:45 and the eval ran at 03:42; it has not been edited since.
- **Smoke: loss decreases over 200 iters.** 6.610 → 1.687 (50) → 1.561 (100) → 1.361 (150) → 1.497
  (200); train 2.801 → 1.376.
- **Smoke: a generated answer uses the copilot's link format.** "The [Speaker
  Diarization](/projects/ai-diarized) project completed the task on 2026-07-10…" — correct syntax,
  invented slug and date, which is the predicted failure mode arriving on schedule.
- **Full run: `adapters/qwen3-4b/adapters.safetensors` exists** (58,744,712 bytes, 03:41), alongside
  five `save_every: 250` checkpoints.
- **Val loss flattened, recorded either way.** Minimum 1.235 at iteration 1000, then 1.244 / 1.295 /
  1.288 — flat with a mild upturn while train loss kept falling. Written up as the onset of
  overfitting at ~0.4 epoch.
- **`results/results-2026-09-20.md` has all four arms** with judge mean, judge distribution, EM on
  slugs/dates/terms, hallucinated-link rate, project and session link counts, citation correctness,
  tool-parse rate, median latency, tokens/s and median answer length.
- **The 10 worst `lora-closed` vs `base-closed` deltas are listed** with both answers and both judge
  reasons (3 regressions at Δ −1; the remaining 7 are ties, which is itself the finding).
- **PLAN.md §3 records the base model actually used**, with the Qwen3.5 VLM finding.
- `npx tsc --noEmit` clean, `npm run lint` clean (no TS touched this session).

## Remaining Work

- **Session 15 (LoRA III — ship + write-up)** is next: `export.sh` (`mlx_lm.fuse` → LM Studio), the
  copilot pointed at the tuned model, and the cross-technique write-up in `docs/lab/README.md`.
  Two inputs from here: the tool-fidelity result (0% → 100%) is the strongest argument for
  shipping the adapter at all, and the citation finding is the strongest argument for making the
  copilot *call* `search_sessions` rather than write ids from memory.
- **Not deployed, by design.** Nothing here runs in the container; `/api/retrieve` stays 404 in
  prod and the adapter is a laptop artifact until Session 15 exports it.
- **Open ablation:** train `data/plain` and re-run the same four arms to separate "RAFT didn't help"
  from "RAFT helped and a 45-question set can't see it". ~2 h of GPU; the harness is ready for it.
- **Consider `0001000_adapters.safetensors`** if Session 15's qualitative check prefers it.

## Resumption Context

- Adapters are gitignored and regenerable: `cd lab/lora && uv run mlx_lm.lora -c
  config/lora-qwen3-4b.yaml` (2 h). `lms unload -a` first. `data/` is intact, so nothing needs
  regenerating to retrain.
- The eval needs the dev server: `STAR_RETRIEVE_API=1 npm run dev` in the repo root — it lands on
  **:3001**, not :3000 (OrbStack), and `retrieve.py`'s probe finds it. Then `uv run evaluate.py
  --adapter adapters/qwen3-4b`, ~25 min. `--rescore results/results-2026-09-20.json` recomputes the
  deterministic metrics offline in seconds.
- `--limit 3 --tool-prompts 2 --no-judge --out /tmp/e` is a two-minute smoke of the harness.
- The dev server started for this session has been stopped; LM Studio was unloaded before training
  and is still unloaded.
