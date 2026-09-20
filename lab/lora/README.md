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

Training, evaluation and export (`config/*.yaml`, `evaluate.py`, `export.sh`) arrive in Sessions
14–15.

## The pieces

| file | what it is |
|---|---|
| `llm.py` | OpenAI-compatible client — the Python twin of `src/lib/llm/client.ts`. Bearer auth, `json_schema` replies, backoff on 5xx/429/timeouts, a thread pool, thinking off via `chat_template_kwargs`. |
| `retrieve.py` | `retrieve(q, k)` against `GET /api/retrieve` (the app's real hybrid search), with a stdlib-`sqlite3` BM25 fallback (`--rag fts`) for when the dev server isn't up. |
| `make_dataset.py` | `star.db` → `data/{plain,raft,mix}/{train,valid,test}.jsonl`. Generation is cached and resumable; the holdout is asserted before anything is written. |
| `data/` | Generated, gitignored, fully regenerable. `gen-cache.jsonl` is the expensive part — keep it and `--assemble-only` is free. |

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
- **Don't run LM Studio's 26B while training** (Session 14) — `lms unload -a` first, or the two
  fight over unified memory.
