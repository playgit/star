# `lab/lora` — the fine-tuning lab

A self-contained MLX lab that turns `data/star.db` into a supervised fine-tuning dataset, trains a
small Qwen3 LoRA adapter on it, and measures what that bought against plain RAG. It is a **lab, not
part of the app**: nothing under `src/` imports anything here, and the dashboard neither knows nor
cares whether an adapter exists.

The teaching note is [`docs/lab/09-lora.md`](../../docs/lab/09-lora.md) — read that for what LoRA
is, why facts need paraphrase augmentation, and what RAFT adds. This file is the commands.

## Quickstart

```bash
cd lab/lora
uv sync                                          # CPython 3.12 + mlx, mlx-lm, httpx, pyyaml, tqdm, rich
uv run python -c "import mlx.core, mlx_lm; print(mlx.core.__version__)"

# 1. a 20-record sample to read by eye before spending 50 minutes
uv run make_dataset.py --limit 20 --out /tmp/ds20

# 2. the real build (~1,200 Wanda calls, 45–60 min at concurrency 8; resumable)
#    Start the dev server first so RAFT distractors come from the app's own hybrid search:
#      STAR_RETRIEVE_API=1 npm run dev        (in the repo root, another terminal)
uv run make_dataset.py --db ../../data/star.db --out data \
  --n-qa 3 --n-para 2 --raft --raft-p 0.8 \
  --holdout ../../eval/questions.jsonl --valid-frac 0.05 \
  --model qwen3.8-27b --concurrency 8

# 3. re-cut the dataset without touching the network (reads data/gen-cache.jsonl)
uv run make_dataset.py --assemble-only --raft-p 0.5

# retrieval on its own
uv run retrieve.py "speaker diarization" -k 5            # the app's hybrid search
uv run retrieve.py "speaker diarization" -k 5 --rag fts  # offline keyword fallback
```

## Training

```bash
lms unload -a                                    # the 26B and this job fight over unified memory

# 4. the smoke run: same config shape, 1.7B, 200 iters, ~8 min. Loss must fall and a generation
#    must come back in the copilot's voice before 4B-hours are committed.
uv run mlx_lm.lora -c config/lora-qwen3-1.7b-smoke.yaml 2>&1 | tee adapters/qwen3-1.7b-smoke/train.log

# 5. the real run: Qwen3-4B, 1500 iters ≈ 0.61 epoch, ~2 h on an M4 Max, peak 16.6 GB
mkdir -p adapters/qwen3-4b
uv run mlx_lm.lora -c config/lora-qwen3-4b.yaml 2>&1 | tee adapters/qwen3-4b/train.log

# the adapter on its own, one question, with and without
uv run mlx_lm.generate --model mlx-community/Qwen3-4B-bf16 --adapter-path adapters/qwen3-4b \
  --prompt "Which project does the tabCapture migration belong to?" --max-tokens 200 --temp 0.0
```

Every line of the config is explained in [`docs/lab/09-lora.md`](../../docs/lab/09-lora.md)
("The config, line by line").

## Evaluation

```bash
STAR_RETRIEVE_API=1 npm run dev                  # repo root, another terminal — the RAG arms need it

uv run evaluate.py --adapter adapters/qwen3-4b   # the four arms, ~25 min + ~5 min of judging
uv run evaluate.py --limit 3 --tool-prompts 2 --no-judge --out /tmp/e   # a 2-min smoke of the harness
uv run evaluate.py --arms base-closed,lora-closed --rag fts             # offline-ish subset

# add a metric after the fact: recompute everything deterministic from a finished run's answers
uv run evaluate.py --rescore results/results-2026-09-20.json
```

Writes `results/results-<date>.md` and a JSON twin: judge mean (0–2), exact match on slugs / dates /
distinctive terms, hallucinated-link counts for `/projects/` and `/sessions/`, **how many session
citations point at the session the question was actually about**, tool-call parse rate over 20
held-out lookup prompts, latency and answer length — plus the 10 worst `lora-closed` vs
`base-closed` deltas with both answers and both judge reasons side by side. The JSON also carries
**every answer and every grade**, which is what `--rescore` replays and what the note's "be the
judge" exercise reads.

The first run (2026-09-20, 125 min of training behind it): RAG beats closed-book by ~8× on the
judge, closed-book tuning scores *below* the untouched base model, LoRA takes tool-call fidelity
from 0% to 100% and the hallucinated-link rate from 51% to 9% — and `lora-rag` emitted 15 session
citations, all of which resolve and exactly one of which is the right session. See
[`docs/lab/09-lora.md`](../../docs/lab/09-lora.md) § The results.

## Export to LM Studio

```bash
./export.sh                                      # defaults: adapters/qwen3-4b → star-copilot-4b
./export.sh adapters/qwen3-4b star-copilot-4b    # the same, spelled out; ~1 min
lms load star-copilot-4b --identifier star-copilot-4b
```

`export.sh` does three things:

1. **Fuses.** `mlx_lm.fuse` folds the adapter's `(B·A)·(α/r)` into the base weights and writes a
   normal MLX model folder to `export/<name>/` (7.5 GB — it is the whole model, changed slightly).
   The base is read out of `adapters/<dir>/adapter_config.json`, never passed in, so a fused model
   can't be built on a base the adapter wasn't trained against. `--dequantize` is added only when
   that base's `config.json` carries a `quantization` block.
2. **Installs.** Copies the folder to `~/.lmstudio/models/star/<name>/`. LM Studio's MLX engine
   loads an MLX folder directly — no conversion, no second quantisation. (`lms import` is for
   single GGUF files; an MLX model is a folder, hence the copy.)
3. **Prints** the `lms load` line and the `COPILOT_*` env below.

Then the dashboard's copilot can be pointed at it with no code change, because `COPILOT_*` env
beats `config/portfolio.json` (`src/lib/copilot/config.ts`):

```bash
COPILOT_LLM_URL=http://localhost:1235/v1 COPILOT_MODEL=star-copilot-4b \
  COPILOT_DISABLE_THINKING=1 npm run dev
```

To A/B it against the untuned base, put that in LM Studio too and restart the dev server with the
other `COPILOT_MODEL` (the config is cached per process, so it must be a restart):

```bash
SNAP=$(ls -d ~/.cache/huggingface/hub/models--mlx-community--Qwen3-4B-bf16/snapshots/*/)
mkdir -p ~/.lmstudio/models/star/qwen3-4b-base
cp -RL "$SNAP"/*.json "$SNAP"/*.safetensors "$SNAP"/*.txt ~/.lmstudio/models/star/qwen3-4b-base/
```

Session 15's five-question feel test is in [`docs/lab/09-lora.md`](../../docs/lab/09-lora.md)
§ *Shipping it*: the tuned model is 3× faster, and worse at every job the copilot has. It loops on
tool calls until the round budget runs out and then prints a raw `<tool_call>` block as its answer.
`config/portfolio.json` still points the copilot at Wanda's 27B.

**GGUF is not produced and is not needed** — LM Studio runs MLX natively on Apple silicon.
`mlx_lm.fuse --export-gguf` only supports Llama-family architectures and Qwen3 is not one, so the
GGUF route would be llama.cpp's `convert_hf_to_gguf.py` over `export/<name>/` followed by
`llama-quantize`. Documented, not walked.

## The pieces

| file | what it is |
|---|---|
| `llm.py` | OpenAI-compatible client — the Python twin of `src/lib/llm/client.ts`. Bearer auth, `json_schema` replies, backoff on 5xx/429/timeouts, a thread pool, thinking off via `chat_template_kwargs`. |
| `retrieve.py` | `retrieve(q, k)` against `GET /api/retrieve` (the app's real hybrid search), with a stdlib-`sqlite3` BM25 fallback (`--rag fts`) for when the dev server isn't up. |
| `make_dataset.py` | `star.db` → `data/{plain,raft,mix}/{train,valid,test}.jsonl`. Generation is cached and resumable; the holdout is asserted before anything is written. |
| `config/*.yaml` | The two mlx-lm LoRA runs: a 200-iter smoke on the 1.7B, and the real 1500-iter 4B. Same shape, so the smoke actually proves something. |
| `evaluate.py` | The four arms — `base-closed`, `lora-closed`, `base-rag`, `lora-rag` — over `eval/questions.jsonl`, scored by an LLM judge on Wanda plus three metrics computed straight from `star.db`. |
| `data/` | Generated, gitignored, fully regenerable. `gen-cache.jsonl` is the expensive part — keep it and `--assemble-only` is free. |
| `export.sh` | Fuse an adapter into its base, install the result under `~/.lmstudio/models/star/`, print the `lms load` and `COPILOT_*` lines. |
| `adapters/`, `results/` | Adapters are gitignored (tens of MB, regenerable in 2 h); `results/*.md` and `*.json` are checked in — they are the measurement. |
| `export/` | Fused models, gitignored (7.5 GB each) and regenerable in a minute from an adapter. |

The first full build (2026-09-20): 1,202 records → 1,202 Wanda calls in 52 min at concurrency 8,
0 retries, 1.65 M tokens → 10,653 examples (`data/mix`: 9,797 train / 456 valid / 400 test).

## Things that will bite

- **`uv sync` must land on CPython 3.12.** `requires-python = ">=3.12,<3.13"` and `.python-version`
  enforce it; the system 3.14 has no MLX wheels.
- **`/api/retrieve` is 404 by default.** It only answers with `STAR_RETRIEVE_API=1` in the dev
  server's environment, and it is deliberately absent from `docker-compose.yml` — the deployed
  container must never serve it.
- **OrbStack squats :3000 on this machine** (exactly as it squats :1234 for LM Studio), so
  `npm run dev` quietly lands on :3001 and a hard-coded `localhost:3000` gets OrbStack's 404.
  `retrieve.py` probes 3000–3003 when you don't pass `--api`; `STAR_APP_URL` overrides.
- **Wanda is behind the internal CA**, which httpx's certifi bundle doesn't carry, so TLS
  verification is off by default. `--verify-tls` turns it back on once `SSL_CERT_FILE` points at
  the internal root.
- **`PROMPT_VERSION` is the generation cache key.** Change the generation prompt or the schema and
  bump it, or the cache silently mixes two prompts' output — the same discipline
  `scripts/extract-graph.ts` keeps.
- **Generation is resumable.** Every record is appended to `data/gen-cache.jsonl` the moment it
  lands, so a killed 50-minute batch restarts where it stopped. Delete the file to start over.
- **Don't run LM Studio's 26B while training** — `lms unload -a` first, or the two fight over
  unified memory. The 4B run peaks at 16.6 GB on its own.
- **The newest "small Qwen" in `mlx-community` is not a text model.** `Qwen3.5-4B-bf16` and
  `Qwen3.5-2B-bf16` are `Qwen3_5ForConditionalGeneration` — vision-language models with a
  multimodal chat template that `mlx_lm.lora` doesn't train. Check `config.json` for
  `vision_config` before believing a version number. `Qwen3-4B-bf16` stays the base.
- **`mask_prompt` has to land on an exact token boundary.** mlx-lm computes the masked length by
  re-templating `messages[:-1]` with `add_generation_prompt=True`; if that isn't a token-for-token
  prefix of the full sequence, the loss starts in the wrong place and nothing warns you. Qwen3's
  template is well-behaved here (checked: the boundary is `<|im_start|>assistant\n`, and the empty
  `<think></think>` pair every training line carries falls on the *completion* side, which is what
  teaches the model to emit it).
- **`lms load` wants the model *key*, not the path.** `lms ls --json` reports
  `path: star/star-copilot-4b` and `modelKey: star-copilot-4b`; `lms load star/star-copilot-4b`
  fails with "No model found that matches model key".
- **Two 4B models in LM Studio is 16 GB of unified memory.** Fine for an A/B on a 64 GB M4 Max
  alongside a dev server; `lms unload -a` before any training run.
- **The dev server is on :3001, not :3000** — see OrbStack, above. `evaluate.py` inherits
  `retrieve.py`'s port probe, so `--rag api` finds it; passing `--rag http://localhost:3000/...`
  by hand pins it to OrbStack's 404.
