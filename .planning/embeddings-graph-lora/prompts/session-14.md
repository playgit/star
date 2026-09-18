---
model: opus
effort: max
rationale: "the config is given, but MLX/uv/memory debugging is likely and the judge pipeline has moving parts"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort max` (autopilot applies it automatically).

---

# Session 14 of 15 — LoRA II: train + evaluate

> Shortcut: run **`/session`** and it does everything below automatically. This session runs a 75–125 min training job — launch it early; headless runs wait for it synchronously.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4 (§3 "LoRA base model"), then §5 "Session 14"; `TRACKER.md` — confirm Session 13 is ✅, mark row 14 🟡.
2. `CLAUDE.md`; `lab/lora/README.md`, `lab/lora/{llm,retrieve,make_dataset}.py`, `eval/questions.jsonl`, `docs/lab/09-lora.md`, `scripts/eval-retrieval.ts` (metric conventions to mirror).
3. Check `mlx-community` for the newest small Qwen instruct model in bf16 (4B class) — use it if its chat template matches Qwen3's; otherwise `mlx-community/Qwen3-4B-bf16`. Record the choice in PLAN.md §3. Free the GPU: `lms unload -a`.

## Objective

Fine-tune, then answer the question the whole lab exists for — what did LoRA buy versus RAG, on the same questions?

## Do

1. **Configs** — `lab/lora/config/lora-qwen3-1.7b-smoke.yaml` (1.7B bf16, `iters 200`, same shape) and `lab/lora/config/lora-qwen3-4b.yaml`:
   ```yaml
   model: mlx-community/Qwen3-4B-bf16      # or the newer small Qwen chosen above
   train: true
   fine_tune_type: lora
   data: data/mix                           # train/valid/test.jsonl, {"messages": [...]}
   seed: 42
   num_layers: 16
   batch_size: 4
   iters: 1500                              # ≈ 0.6 epoch over ~10k examples; raise only if val loss still falls
   learning_rate: 1.0e-4
   lr_schedule: {name: cosine_decay, warmup: 100, arguments: [1.0e-4, 1500, 1.0e-5]}
   max_seq_length: 2048
   grad_checkpoint: true
   mask_prompt: true
   val_batches: 25
   steps_per_report: 20
   steps_per_eval: 200
   save_every: 250
   adapter_path: adapters/qwen3-4b
   lora_parameters:
     keys: ["self_attn.q_proj","self_attn.k_proj","self_attn.v_proj","self_attn.o_proj","mlp.gate_proj","mlp.up_proj","mlp.down_proj"]
     rank: 16
     scale: 20.0
     dropout: 0.05
   ```
   (Adjust key names to the chosen model's module names if they differ — inspect with `mlx_lm` model loading.)
2. **Smoke run**: `uv run mlx_lm.lora -c config/lora-qwen3-1.7b-smoke.yaml` (~8 min): loss decreases; `uv run mlx_lm.generate --model <base> --adapter-path adapters/qwen3-1.7b-smoke --prompt "What is Star?"` answers in the persona with link syntax.
3. **Full run in the background**: `uv run mlx_lm.lora -c config/lora-qwen3-4b.yaml 2>&1 | tee adapters/qwen3-4b/train.log` (75–125 min on the M4 Max, ~16–20 GB). Do not run LM Studio's 27B concurrently. Capture the val-loss curve from the log.
4. **`evaluate.py`** (`uv run evaluate.py --questions ../../eval/questions.jsonl --base <model> --adapter adapters/qwen3-4b --rag http://localhost:3000/api/retrieve --k 5 --judge-url https://wanda-gpu-2.lat.internal.ru.com/v1 --judge-model qwen3.8-27b --out results/`): arms `base-closed`, `lora-closed`, `base-rag`, `lora-rag`; generation via `mlx_lm.load(base, adapter_path=…)` + `generate` with the chat template, `enable_thinking=False`, `max_tokens 300`, temperature 0; RAG arms wrap the question in the RAFT context format with `k=5` chunks from `retrieve.py` (`STAR_RETRIEVE_API=1 npm run dev` must be running; `--rag fts` fallback); scoring: (a) LLM-judge on Wanda with `json_schema {score: 0|1|2, reason}` (2 = states the expected answer's facts correctly, 1 = partial/vague, 0 = wrong/fabricated), (b) exact-match: expected slugs as `/projects/<slug>` or bare, dates as `YYYY-MM-DD`, terms case-insensitive, (c) hallucinated-link rate (any `/projects/<slug>` not in the catalog), (d) tool-fidelity on 20 tool-shaped prompts (parse-success rate of `<tool_call>` JSON), (e) median latency; output `results/results-<date>.md` (table arms × metrics + the 10 worst `lora-closed` vs `base-closed` deltas) and a JSON twin. Validate the question-file fields it needs and fail loudly.
5. **Run the eval** once the adapter exists (≈ 480 local generations, 15–25 min; ≈ 480 judge calls, ~10 min); add the results table and the val-loss curve to `docs/lab/09-lora.md` with a first reading of what each arm shows.

## Boundaries

No export / LM Studio yet (Session 15). Don't touch the app beyond running it for `/api/retrieve`. Don't retrain on a different dataset without recording why.

## Learning note (part of the gate)

Extend `docs/lab/09-lora.md`: **What & why** (the config explained line by line — why 16 layers, rank 16, `mask_prompt`, cosine schedule, 0.6 epoch; the four eval arms and the judge; the val-loss curve; a first reading of the results) · **Predict** (fill in *before* the eval: expected ordering of the four arms on judge score and on hallucinated-link rate) · **Try** (`mlx_lm.generate` with and without `--adapter-path` on one question; re-judge 10 answers by hand and compare with the LLM judge; rank 8 smoke run if time allows) · **Quiz** (+3) · **Read** (the mlx-lm LoRA docs; a note on LLM-as-judge bias) · walkthrough prompt extended with `lab/lora/evaluate.py` and the config YAML. Glossary: *epoch, gradient checkpointing, LLM-as-judge, catastrophic forgetting*.

## Verification gate

- `docs/lab/09-*.md` extended as above, with the Predict answers recorded *before* the eval ran.
- Smoke: loss decreases over 200 iters; a generated answer uses the copilot's link format.
- Full run: `adapters/qwen3-4b/adapters.safetensors` exists; val loss flattened or was still falling at 1500 (recorded either way).
- `results/results-<date>.md` has all four arms with judge mean, EM (slugs/dates/terms), hallucinated-link rate, tool-parse rate, latency; the 10 worst deltas are listed.
- The note has the table and the curve; PLAN.md §3 records the base model actually used.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 14 → ✅ + log entry; one commit (adapters are gitignored; commit configs, code, results markdown).
3. Output `prompts/session-15.md` (without frontmatter; mention `/model opus` `/effort high`).
