# 09: LoRA — fine-tuning a small model on your own corpus

> Written in Session 13 of `.planning/embeddings-graph-lora`, trained and measured in Session 14,
> shipped and judged in Session 15. Lab: `lab/lora/` (`make_dataset.py`, `retrieve.py`,
> `config/*.yaml`, `evaluate.py`, `export.sh`), `src/app/api/retrieve/route.ts`. Nothing here
> touches the app: `lab/` is never imported by `src/`, and the retrieval route is 404 unless
> `STAR_RETRIEVE_API=1`.

## What & why

Every technique in this lab so far puts facts *in front of* a model at question time: chunks (note
01), hybrid search (02), a map (03), a graph (06–08). **LoRA** does the opposite — it changes the
model itself, once, offline, and then the model carries what it learned into every answer with no
retrieval at all. This note is about what that actually buys, which turns out to be much less than
people expect, and much more useful than nothing.

### The maths, in one paragraph

Fine-tuning normally means updating every weight matrix `W` in the network. **LoRA** (Hu et al.,
2021) freezes `W` and learns a small correction beside it:

```
h = Wx  +  (B · A)x  ·  (α / r)
```

`W` is `d_out × d_in` and never moves. `A` is `r × d_in`, `B` is `d_out × r`, and `r` — the
**rank** — is tiny: 16 here. The product `B·A` has the same shape as `W`, so it can be added to it,
but it is constrained to rank `r`, which is the whole trick: a rank-16 update has `r(d_in + d_out)`
parameters instead of `d_in · d_out`. `α/r` (`scale` in mlx-lm's config, 20 here) is a fixed
multiplier that decouples the learning rate from the choice of rank. `A` starts random and `B`
starts at zero, so at step 0 the adapter is exactly a no-op and training begins from the base
model's behaviour rather than from noise.

The arithmetic for Session 14's run, from `mlx-community/Qwen3-4B-bf16`'s own `config.json`
(hidden 2,560; 36 layers; MLP 9,728; 32 query heads and 8 KV heads of 128): we adapt the last
**`num_layers: 16`** layers across **7 projections** each, `r = 16`, and every one costs
`r × (d_in + d_out)`:

| projection | shape | rank-16 params |
|---|---|---|
| `q_proj` | 2560 → 4096 | 106,496 |
| `k_proj`, `v_proj` | 2560 → 1024 | 57,344 each |
| `o_proj` | 4096 → 2560 | 106,496 |
| `gate_proj`, `up_proj` | 2560 → 9728 | 196,608 each |
| `down_proj` | 9728 → 2560 | 196,608 |
| **per layer** | | **917,504** |
| **× 16 layers** | | **14,680,064 ≈ 14.7 M** |

So **14.7 M trainable parameters — 0.37% of the 4.02B base**, shipping as roughly a 29 MB
`adapters.safetensors` at bf16 rather than an 8 GB model. (The roadmap's Session 13 prompt
estimated "≈ 30 M"; that was about 2× high — it is the right number for a ~30 MB *file*, not for
the parameter count. Session 14 will print mlx-lm's own trainable-parameter line, which is the
final word.)

That is also the honest limit: 15 M parameters of low-rank correction is a *style* budget, not a
*knowledge* budget.

### Why facts don't stick, and what to do about it

**Ovadia et al., 2023** (arXiv 2312.05934) ran the experiment directly: take facts a model doesn't
know, teach them by continued fine-tuning, and compare against just retrieving them. RAG won, and
kept winning as the fine-tuning budget grew. Their diagnosis is the useful part — a fact appears in
a training corpus in exactly one phrasing, the model sees that phrasing a handful of times, and what
it learns is *that sentence*, not the fact behind it. Their fix is **paraphrase augmentation**:
generate many restatements of the same fact and train on all of them, so the gradient points at
what the restatements share rather than at any one surface form. It closed a large part of the gap.

So `make_dataset.py` writes, per record:

* **3 question–answer pairs** — the shape a copilot answer takes.
* **2 paraphrase statements** — the *same facts restated standalone*, each wrapped in one of six
  rotating prompts ("State one fact about the {project} session on {date}…"). This is the Ovadia
  lever, deliberately and visibly.

### What RAFT adds

**RAFT** (Zhang et al., 2024, arXiv 2403.10131) asks the next question: if the model is going to be
used *with* retrieval anyway, shouldn't it be trained that way? A RAFT example puts a `Context:`
block of retrieved chunks in front of the question, and — this is the bit that matters — only
includes the **oracle** chunk (the one that actually contains the answer) with probability `p`. The
remaining `1 − p` of examples show only distractors and still expect the right answer.

Training on both teaches two different skills at once: use the context when it helps, and don't
collapse when retrieval misses. Star's `--raft-p` defaults to 0.8. The oracle is the record's own
chunk from the app's `chunks` table (picked by unigram overlap with the gold answer); the
distractors are the top hits of a **real hybrid search** for that question, taken from *other*
records via `/api/retrieve`. When the oracle is present the answer gains a
`(source: [title](/sessions/id))` citation, so the model learns to cite only what it was actually
shown.

The trade-off worth naming: the `1 − p` distractor-only examples train the model to answer without
support. That is RAFT's design — it is what makes it robust to a bad retrieval — but it is also,
mechanically, training on unsupported generation. Session 14's **hallucinated-link rate** is the
number that tells us which way that went.

### The dataset, and the holdout that makes it honest

```
star.db  ──►  records (1 per session / project / knowledge doc)
              │
              ├─ qwen3.8-27b on Wanda, json_schema {qa, paraphrases}   ← the 35–60 min part
              │  cached in data/gen-cache.jsonl keyed by PROMPT_VERSION
              ▼
              4 example forms ──►  data/{plain,raft,mix}/{train,valid,test}.jsonl
```

| form | shape | in | built (Session 13) |
|---|---|---|---|
| `qa` | `[system: SHORT_PERSONA, user: question, assistant: answer]` | plain, mix | 3,594 · avg 167 tok |
| `paraphrase` | rotating template asks for a fact; assistant restates one | plain, mix | 2,399 · avg 69 tok |
| `raft` | `Context: [1]…[n]` + question; oracle present with p = 0.8 | raft, mix | 3,595 · avg 871 tok |
| `tool` | lookup-shaped prompt; assistant emits a real `<tool_call>` | mix | 1,065 · avg 134 tok |

**The first full build**, 2026-09-20: 1,202 records (1,053 sessions after the holdout, 105 non-fork
projects, 44 knowledge docs) → 1,202 `qwen3.8-27b` calls on Wanda at concurrency 8, **52 minutes,
0 retries, 1.65 M tokens** (1.22 M prompt + 0.43 M completion) → **10,653 examples, ≈ 4.0 M
estimated tokens**. `data/mix` is 9,797 train / 456 valid / 400 test.

Three details that are easy to get wrong:

* **The think prefix.** Every assistant turn starts `<think>\n\n</think>\n\n`. Qwen3 emits that
  empty pair in non-thinking mode, so training without it teaches a different output distribution
  than the one the model is sampled in — and the classic failure is a tuned model that opens a
  `<think>` block it never closes.
* **Tool fidelity.** Tuning a chat model on prose is a good way to lose its tool calling. So ~10% of
  the mix is lookup-shaped prompts whose assistant turn is a real `<tool_call>` built from the
  copilot's actual `TOOL_SCHEMAS` names and arguments (`search_sessions`, `get_project_brief`,
  `entity_timeline`, …), instantiated over live rows so the arguments resolve.
* **The holdout.** `eval/questions.jsonl` is the yardstick every retrieval number in this repo is
  quoted against. If a session that answers one of those questions is also in training, a tuned
  model "knowing" the answer proves nothing at all. So **every session id in any question's
  `expect.sessions` (75 of them, from 45 questions) is excluded from all splits**, from projects'
  "recent headlines" lists, from RAFT distractor contexts and from the tool examples — and
  `make_dataset.py` asserts it over every line's `meta.refs` before it writes a file. `test.jsonl`
  is *held-out-adjacent*: sessions from the same projects the held-out sessions belong to, reserved
  out of train, so `mlx_lm.lora --test` measures the right neighbourhood without touching the
  answers.

One more filter earns its keep: an answer whose `[Name](/projects/slug)` link points at a slug
that isn't in the database is **dropped**. The first full build had 14 such links out of 6,710
(0.21%) — two invented slugs, `je-h-insights` and `Burstable%20GPU` — and a training set that
contains them is teaching the exact failure Session 14 is about to measure. Nine examples went;
`[links]` reports the count and the offending targets on every run.

Privacy runs on the same two-tier logic the graph extractor uses (note 06). Generated questions and
answers are **dropped** if they carry an email, a `user@host`, a credential-shaped token or a
`gitAuthors` local-part — what the model is taught to *say* matters most. RAFT contexts are raw
`chunks` rows, and 8% of them mention a `/Users/<name>/…` path, so those are **redacted** rather
than dropped (losing a twelfth of the dataset to a home-directory path would be a bad trade), and
the build then asserts that no address or credential survives anywhere in `data/**`.

### The honest expectation

Before any training has happened, this is what the literature and the mechanism predict:

| | expected to win |
|---|---|
| copilot **vocabulary, tone, link format** (`[Name](/projects/slug)`), the *shape* of a good answer | **LoRA** |
| the **catalog shape** — that a project is a slug, that sessions have dates, roughly what lives here | **LoRA**, partially |
| **specific facts**: which session, which date, which decision | **RAG**, clearly |
| both together | **RAFT-LoRA + RAG**, probably best |

The failure mode to watch for is the interesting one: a model tuned on thousands of well-formed
`[Name](/projects/slug)` links learns the *format* long before it learns the *inventory*, and a
confident link to a project that doesn't exist is worse than no link. Session 14 measures exactly
that as the **hallucinated-link rate** — the share of emitted `/projects/…` and `/sessions/…` links
whose target isn't in the database.

### The config, line by line

`lab/lora/config/lora-qwen3-4b.yaml` is the whole training run. Every line is a decision, and most
of them are about spending an hour and a half well rather than about accuracy:

```yaml
model: mlx-community/Qwen3-4B-bf16
num_layers: 16          # the last 16 of 36 transformer blocks get adapters; blocks 1-20 stay frozen
batch_size: 4
iters: 1500             # 6,000 examples seen ≈ 0.61 epoch over 9,797
learning_rate: 1.0e-4
lr_schedule: {name: cosine_decay, warmup: 100, arguments: [1.0e-4, 1500, 1.0e-5]}
max_seq_length: 2048
grad_checkpoint: true
mask_prompt: true
lora_parameters: {keys: [q,k,v,o,gate,up,down proj], rank: 16, scale: 20.0, dropout: 0.05}
```

**Why the *last* 16 layers, not all 36.** Early blocks compute features that are general to
language — tokens, syntax, coreference — and they are the same for a portfolio dashboard as for
anything else. The blocks near the output are where a representation gets turned into *this*
vocabulary and *this* format, which is what we are trying to move. Adapting fewer layers halves the
optimiser state and the backward pass, and note 09's own arithmetic says the MLP projections
dominate the parameter count anyway.

**Why rank 16.** `ΔW = B·A` with inner dimension 16 over 7 projections × 16 layers is 14.680 M
trainable parameters — mlx-lm prints it as `0.365%` of 4.02 B, matching the Session 13 estimate to
three digits. Rank is the *capacity* knob: too low and the adapter can't represent the style shift;
too high and it starts memorising individual training lines from a corpus small enough to memorise.
16 is the usual starting point and, at 0.37% of the model, is firmly in "style budget" territory.

**Why `scale: 20.0`.** mlx-lm's `scale` is LoRA's `α`, and the update is applied as
`(α/r)·B·A` = `20/16` = 1.25×. It exists so that changing `r` doesn't silently change the effective
learning rate of the adapter — you can raise the rank without re-tuning the LR.

**Why `mask_prompt: true`.** Without it the loss covers the system prompt and the user's question
as well as the answer. The persona block is byte-identical on ~7,600 of 9,797 lines, so an unmasked
run would spend most of its gradient teaching the model to predict a prompt it will always be
*given*. With it, mlx-lm tokenises `messages[:-1]` with `add_generation_prompt=True`, takes that
length as an offset, and only scores tokens after it — verified here to be an exact token prefix of
the full sequence, so the boundary lands precisely on `<|im_start|>assistant\n`.

**Why `grad_checkpoint: true`.** Activations from the forward pass are normally kept so the
backward pass can reuse them; gradient checkpointing throws most of them away and *recomputes* them
during the backward pass. It trades roughly 30% more compute for a large cut in memory — peak was
16.6 GB here, which is what lets a 4B bf16 model train at `max_seq_length: 2048` on a laptop that is
also running a dev server.

**Why 0.61 of an epoch.** `iters × batch_size / len(train)` = `1500 × 4 / 9797`. The dataset has
2–3 paraphrases of every fact already, so a full epoch would be the third or fourth pass over each
underlying record — the regime where a small adapter starts memorising surface forms rather than
learning the style. Stopping under one epoch is also how a short run stays safe: with `B` initialised
to zero, step 0 *is* the base model, and every step after it is a bounded departure from it.

**Why cosine decay with a 100-step warm-up.** The first steps of any LoRA run have the largest,
least-informed gradients; warming the LR from 0 to 1e-4 over 100 steps stops them from knocking the
adapter somewhere it has to spend 300 steps climbing back out of. Cosine decay to 1e-5 then spends
the end of the run making small refinements instead of large ones, which is what makes the final
adapter the best one rather than merely the last one.

The smoke config is the same shape at 200 iters on `Qwen3-1.7B-bf16` — about eight minutes, and its
only job is to prove the data loads, the template lines up, the loss falls and something comes back
in the right voice before 4B-hours are committed.

### The four arms, and who does the scoring

`lab/lora/evaluate.py` puts the *same* 45 questions — `eval/questions.jsonl`, the retrieval eval's
set, every one of whose sessions was excluded from training — to four systems:

| arm | adapter | context | the question it answers |
|---|---|---|---|
| `base-closed` | — | — | what does a stock 4B know about a private portfolio? |
| `lora-closed` | ✓ | — | did the fine-tune *store* facts? |
| `base-rag` | — | top-5 hybrid | the system Star already ships |
| `lora-rag` | ✓ | top-5 hybrid | RAFT's claim: does tuning make it *read* better? |

Both RAG arms get the context through `retrieve.py` → `/api/retrieve` — the app's real hybrid
search, the same chunks the copilot sees — wrapped in the exact `Context:\n[1] …\n\nQuestion: …`
format the RAFT training lines carried. Generation is `mlx_lm.generate` at temperature 0,
`max_tokens 300`, with `enable_thinking=False` so the prompt ends in the empty `<think></think>`
pair every training line was written under. Two model loads cover four arms.

Five measurements, three of them deterministic:

1. **Judge (0–2)** — `qwen3.8-27b` on Wanda, `json_schema {score, reason}`, given the question, the
   answer, and a **reference built from the DB rows the question's `expect` block names**. The
   reference is the ground truth; the judge is told to score only against it.
2. **Exact match** — recall of the project slugs, ISO dates and *distinctive terms* the reference
   requires. "Distinctive" is defined, not vibed: a word from an expected session's title or tech
   tags, at least 4 characters, not a stopword, **not already in the question** (so an answer can't
   score by echoing it), and appearing in ≤ 5% of session documents — which is what drops
   `JavaScript` and keeps `tabCapture`.
3. **Hallucinated links** — `/projects/<slug>` targets not in the 114-project catalog, counted
   separately from `/sessions/<id>` targets not in the DB.
4. **Tool fidelity** — 20 lookup-shaped prompts built from the *held-out* sessions, so the arguments
   are rows `make_dataset.py` refused to draw tool examples from. A pass is a `<tool_call>` whose
   JSON parses, names one of the copilot's 13 real tools, and carries an `arguments` object.
5. **Latency** — median wall-clock seconds per generation, and tokens/s.

Everything in (2) and (3) comes out of `star.db` and the question's own `expect` block, never out of
a system under test — the same rule `eval/questions.jsonl` itself is held to (note 05).

**The judge is a model, so it has the biases of one.** Two matter here. It rewards *fluency*: a
confident, well-formed wrong answer reads more like a 2 than a hesitant right one, which is exactly
the direction that flatters a fine-tuned model. And it has a documented **self-preference** — an LLM
judge scores text from its own family higher, and `qwen3.8-27b` is judging two Qwen3 models. Neither
bias is removable here; both are why the three deterministic metrics sit in the same table, and why
the "Try" section asks you to re-judge ten answers by hand.

### What training looked like

**125 minutes** on an M4 Max — 01:37 to 03:42 on 2026-09-20 — at ~0.21 iterations/second and
~44 tokens/second, peaking at **17.96 GB** of unified memory and touching 310,324 training tokens.
mlx-lm opened with `Trainable parameters: 0.365% (14.680M/4022.468M)`, which is Session 13's
arithmetic confirmed to three digits.

| iter | 1 | 200 | 400 | 600 | 800 | 1000 | 1200 | 1400 | 1500 |
|---|---|---|---|---|---|---|---|---|---|
| **val loss** | 5.444 | 1.487 | 1.408 | 1.251 | 1.365 | **1.235** | 1.244 | 1.295 | 1.288 |
| train loss | — | 1.361 | 1.435 | 1.368 | 1.218 | 1.288 | 1.205 | 1.192 | 1.393 |

Read it in three parts. **5.444 → 1.487** over the first 200 iterations is the adapter learning the
*format* — the persona, the empty think tags, the link syntax, the register. That is a 73% drop in
the first 13% of the run, and it is the whole of what a rank-16 adapter is good at. **1.487 → 1.235**
over the next 800 is slow, noisy refinement. And after iteration 1000 the val loss **turns around**:
1.244, 1.295, 1.288, while train loss keeps drifting down to 1.19. That divergence is the beginning
of overfitting, at roughly 0.4 of an epoch — which is why `iters: 1500` was set under one epoch in
the first place, and is a small vindication of the choice.

The best checkpoint by validation loss is therefore **`0001000_adapters.safetensors`**, not the
final one. The gap is 4% (1.235 vs 1.288) and the evaluation below deliberately uses the *final*
adapter, because that is what the config produces and what Session 15 would ship — but "the last
checkpoint is not the best checkpoint" is the kind of thing a run tells you only if you keep the
curve. `save_every: 250` is what makes it recoverable.

The 1.7B smoke run took ~10 minutes and traced the same shape at a quarter of the scale:
6.610 → 1.687 (50) → 1.561 (100) → **1.361** (150) → 1.497 (200). Same story, same turn-around, a
tenth of the wall clock — which is exactly the job of a smoke run.

### The results

45 questions, 20 tool prompts, four arms, 260 local generations and 180 judge calls. The full table
and every answer are in `lab/lora/results/results-2026-09-20.{md,json}`.

| arm | judge (0–2) | EM slug | EM date | EM term | halluc. link rate | tool parse | median s | median chars |
|---|---|---|---|---|---|---|---|---|
| `base-closed` | 0.089 | 16% | 0% | 11% | 51% | 0% | 2.4 | 532 |
| `lora-closed` | 0.044 | 18% | 0% | 5% | 9% | **100%** | 0.9 | 128 |
| `base-rag` | **0.733** | **48%** | **26%** | **53%** | 9% | 0% | 4.1 | 714 |
| `lora-rag` | 0.689 | 31% | 18% | 33% | **2%** | 55% | 1.6 | 213 |

**RAG wins on facts, by about 8×, and it is not close.** 0.73 against 0.09 on the judge; 26% of
expected dates against 0%; 16 answers scored 2 against zero. Ovadia et al. predicted this and it
reproduced on the first try on a private corpus of 1,067 sessions. Neither closed-book arm got a
single 2 out of 45. If you want a model to know what happened in your repo last March, retrieve it.

**Closed-book fine-tuning did not merely fail to add facts — it scored *below* the untouched
model** (0.044 vs 0.089), which was the sharp prediction and it held. The mechanism is visible in
the distribution: `base-closed` earned four 1s by hedging its way into partial credit across 532
median characters, while `lora-closed` answers in 128 characters and commits. The adapter learned
the copilot's *confidence* along with its formatting, and confidence without knowledge is how a 1
becomes a 0.

**What LoRA actually bought is in the last four columns.** Tool-call fidelity went from **0% to
100%**: the base model, asked "Find sessions about React", explains what it would do; the tuned
model emits a parseable `<tool_call>` naming a real tool, on all 20 held-out prompts. And the
hallucinated-link rate went the *opposite* way to the prediction — **51% → 9%** closed-book and
**9% → 2%** with context. The base model, handed three lines of persona telling it to write
`[Name](/projects/slug)`, dutifully invents 32 slugs out of 37. The tuned model has met the catalog
and mostly declines to guess: 11 project links, 5 invented. Prediction 2 was wrong in its
direction, and the reason is the useful part — the base model was not *avoiding* hallucination, it
simply had less practice at the format; give any model a link syntax and no inventory and it fills
the slot.

**The result that survives all of this is the citation column.** `lora-rag` emitted 15
`/sessions/<id>` citations. All 15 point at sessions that exist. **One** of them is the session the
question was about.

> **q01** — *"how did I stop Chrome asking which tab to share every time a meeting recording
> started"*
>
> `lora-rag`: "I migrated to Chrome's tabCapture API in [TransMeet](/projects/transmeet) on
> 2026-03-26, which eliminates the need for a picker dialog by using an offscreen document to
> handle the recording. (source: [Migrate to tabCapture API to eliminate sharing
> banner](/sessions/479))"
>
> Right project. Right date. Right mechanism. Right session *title*. The id is 454; 479 is
> "Point extension at wanda-gpu-2 server (v3.0.1)". Judge: **0**.

That answer would pass any reviewer skimming for shape, and it links a reader to the wrong page.
It is also invisible to the obvious defence — checking that a link resolves — because 479 resolves
perfectly well. "Does the target exist?" and "is it the right target?" are different questions, and
only the second one is a citation. This is why the report grew a third session-link column, and it
is the strongest argument in this note for having the copilot *call a tool* rather than write an id
from memory: `search_sessions` returns ids it has actually seen.

**RAFT's claim did not reproduce here.** `lora-rag` scored 0.689 against `base-rag`'s 0.733 — a
difference of two judged points out of 90, i.e. nothing — and lost badly on exact match (31% vs
48% of slugs, 33% vs 53% of terms). The `median chars` column explains most of it: the tuned model
answers in 213 characters where the base model uses 714. Recall-style metrics reward saying more,
and RAFT training taught it to say less. Whether the terseness is a *fault* depends on what you
want: it is the copilot's house style, it is 2.5× faster, it hallucinates a quarter as often — and
it names fewer of the right things. Prediction 3 was wrong, and the honest reading is that a
single 45-question set cannot separate "RAFT didn't help" from "RAFT helped and the metric can't
see it". Training `data/plain` and re-running the same four arms would isolate it; that is the
ablation the three dataset variants exist for.

**Scoreboard on the predictions: 2 of 5 right.** Right: closed-book tuning scores below base
(sharp, and it held); RAG ≫ closed-book. Wrong: the hallucinated-link ordering (backwards); RAFT
beating plain RAG (no effect); `/sessions/` links hallucinating harder than `/projects/` (they were
all real — the failure was subtler and worse). The value of writing them down first is entirely in
the three that were wrong.

**Two caveats on the judge.** It is `qwen3.8-27b` grading two Qwen3 models, so the self-preference
bias applies to every arm equally and to none of them usefully. And it is not perfectly
reproducible: running the identical eval twice at temperature 0 moved `lora-rag` from 0.644 to
0.689 — two questions out of 45 changing by one point — while the other three arms were identical.
That is the size of the noise floor, and it is bigger than the `base-rag` / `lora-rag` gap, which
is the real reason that comparison is reported as "no difference" rather than as a small loss.

### Shipping it: fuse, import, and what it feels like (Session 15)

An adapter is not a model. `adapters.safetensors` is 58 MB of `A`/`B` matrices that only mean
something held beside `mlx-community/Qwen3-4B-bf16`, and nothing outside mlx-lm knows how to do
that holding. **Fusing** does the arithmetic once and throws the decomposition away: for every
adapted projection it computes `W' = W + (B·A)·(α/r)` and writes `W'` into an ordinary weight file.
The result is a normal MLX model folder — `config.json`, two safetensors shards, the tokenizer —
that has no idea a LoRA was ever involved. 58 MB of adapter becomes 7.5 GB of model, because the
fused weights are the *whole* base model, changed slightly.

`lab/lora/export.sh` is the three steps:

```bash
cd lab/lora
./export.sh adapters/qwen3-4b star-copilot-4b      # the defaults; ~1 min
lms load star-copilot-4b --identifier star-copilot-4b
```

1. `mlx_lm.fuse --model <base> --adapter-path <adapter> --save-path export/<name>`. The base comes
   out of `adapter_config.json`, not out of an argument, so a fused model can never be built on a
   different base than it was trained against. `--dequantize` is added only when the base's
   `config.json` has a `quantization` block — fusing a bf16 delta into packed 4-bit weights would
   carry the quantisation error twice.
2. A copy to `~/.lmstudio/models/star/<name>/`. LM Studio's MLX engine loads an MLX folder
   directly, so there is no conversion and no second quantisation. (`lms import` is for single GGUF
   files; an MLX model is a folder.) Note that `lms ls --json` then shows `path: star/<name>` but
   `modelKey: <name>` — **`lms load` wants the key**, so `lms load star/star-copilot-4b` fails and
   `lms load star-copilot-4b` works.
3. GGUF is neither produced nor needed here: LM Studio runs MLX natively on Apple silicon.
   `mlx_lm.fuse --export-gguf` only supports Llama-family architectures and Qwen3 is not one, so
   the GGUF route would be llama.cpp's `convert_hf_to_gguf.py` on the fused folder followed by
   `llama-quantize`. Documented, not walked.

Then the copilot can be pointed at it without touching a line of app code, because
`getCopilotConfig` (`src/lib/copilot/config.ts`) reads `COPILOT_*` env before anything in
`config/portfolio.json`:

```bash
COPILOT_LLM_URL=http://localhost:1235/v1 COPILOT_MODEL=star-copilot-4b \
  COPILOT_DISABLE_THINKING=1 npm run dev
```

#### The feel test: three models, the same five questions

The four-arm eval above measures answers in isolation. The copilot is a different animal — a
system prompt with a project catalog, 16 tools, up to 6 tool rounds, SSE streaming — and a model
can look fine in `evaluate.py` and fall over inside it. So: the same five questions (a project
summary, a "similar to", a graph connection, a first-appearance timeline, a list-with-links)
through `POST /api/copilot/chat` against three models, scoring the links against `star.db`.

| arm | median s | tool events | links | invented | raw `<tool_call>` in the answer | median words |
|---|---|---|---|---|---|---|
| `star-copilot-4b` (fused LoRA, local MLX) | **8.8** | 18 | 2 | 1 of 2 | **3 of 5** | 9 |
| `qwen3-4b-base` (same base, untuned, local MLX) | 27.0 | 7 | 22 | 0 | 0 | 129 |
| `qwen3.8-27b` (Wanda, the default copilot) | 35.0 | 20 | 70 | 0 | 0 | 159 |

Tool calls **do** stream and parse: every arm produced `tool_call` and `tool_result` SSE events,
the activity rows rendered, and the tuned model's arguments were valid JSON every time. That is the
gate, and it passed. Everything else in that table is the tuned model losing.

The failure is specific and worth staring at. On three of five questions the tuned model made a
tool call, got a result, and then **made the same call again** — `find_similar` on session 562 five
times in a row — until `MAX_TOOL_ROUNDS` ran out. The route's last round then forces synthesis by
sending "Answer now from the evidence above; do not call more tools" *with an empty tool list*, and
the model emitted one more tool call anyway. With no tools declared, LM Studio has no tool-call
parser to run, so the `<tool_call>{…}</tool_call>` text fell through as **content** and became the
user-visible answer. Session 14 measured tool fidelity going from 0% to 100%; this is the same
number from the other side. The adapter learned "reach for a tool" far better than it learned
"stop reaching and answer", because the training data is full of the first move and thin on the
second — a single-turn dataset cannot teach a multi-turn stopping rule.

The one link it did emit unprompted, `/projects/sqlite-vec`, is not a project. It is a *library*,
and the adapter has seen enough `[name](/projects/slug)` to write the shape around any name that
looks like a thing. The base model, given the same tool results, wrote sixteen project links and
every one of them existed — because it copied them off the page instead of recalling them.

So the honest summary of shipping this adapter: **it is 3× faster and worse at every job the
copilot has.** It stays in `~/.lmstudio/models/star/`, and `config/portfolio.json` still points the
copilot at Wanda's 27B. That is the correct outcome of an experiment, not a failure of one — and it
is why a feel test exists at all, since none of the four arms in `evaluate.py` could have caught a
multi-turn stopping failure.

## Predict

Answer these before running anything in Session 14.

1. **Dates.** Closed-book LoRA, no retrieval: asked "when did the tabcapture migration land?", will
   it give the right date, a plausible wrong date, or refuse? Which of the three is *worst* for a
   portfolio dashboard, and why isn't it the refusal?
2. **Slugs.** The training data contains ~100 project slugs, some capitalised (`RISE-interactive`),
   some not (`rise-mini`). Will the tuned model invent slugs for projects it half-remembers? Write
   down whether you expect the hallucinated-link rate to be higher for `/projects/` or `/sessions/`
   links, and say why.
3. **RAFT's distractor-only examples.** 20% of RAFT examples show the model a context that does
   *not* contain the answer, and still expect the answer. Does that make the model better or worse
   at saying "the context doesn't say"? Predict the direction, then look at the `base-rag` vs
   `lora-rag` arms in Session 14.
4. **The ordering.** Rank all four arms on judge score, and again on hallucinated-link rate,
   *before* you run `evaluate.py`. Two rankings, eight lines, written down. The whole point of a
   prediction is that it can be wrong in public.

### Answers, written before the eval ran (2026-09-20)

Recorded at the top of Session 14, after training and before a single generation was scored — the
numbers below them in **The results** are what actually happened.

1. **Dates → a plausible wrong date**, most of the time. The adapter saw thousands of ISO dates in
   portfolio prose, so `YYYY-MM-DD` as a *shape* is massively over-trained while the binding of one
   date to one event is a single-input fact, which is exactly what 14.7 M shared low-rank
   parameters cannot hold. The worst of the three for a dashboard is that plausible wrong date, not
   the refusal: a refusal is legible and a reader goes and looks it up, while a well-formed wrong
   date is indistinguishable from a right one and quietly poisons whatever is built on it. A
   dashboard's value is that its numbers can be trusted without checking.
2. **Slugs → yes, it will invent them, and `/sessions/` should hallucinate harder than
   `/projects/`.** The project catalog is ~114 items, each seen hundreds of times across the
   dataset: a small closed vocabulary a low-rank adapter can plausibly memorise, and the
   capitalisation split (`RISE-interactive` vs `rise-mini`) is the part likely to go wrong rather
   than the identity. Session ids are ~1,100 arbitrary integers seen once or twice each, with no
   structure to learn — the model has been taught that a citation looks like `[title](/sessions/N)`
   and will fill `N` with a number of about the right magnitude. Hence the separate
   `/sessions/`-link column in `evaluate.py`.
3. **Distractor-only examples → better, and `lora-rag` should beat `base-rag`.** That is RAFT's
   entire claim: training only on contexts that contain the answer teaches "an answer is in there
   somewhere", and the 20% that don't are what teach reading rather than pattern-matching. The
   direction to watch is `base-rag` → `lora-rag` on judge score and on hallucinated links together.
4. **The two orderings.**
   - *Judge score:* `lora-rag` ≥ `base-rag` ≫ `base-closed` > `lora-closed`. The gap that matters
     is closed→RAG. The deliberately sharp call is the last pair: closed-book tuning should score
     *below* the untouched base model, because the base model's honest "I don't have information
     about this" earns a 1 from the judge while a fluent, specific, wrong answer earns a 0. Tuning
     turns refusals into confabulations.
   - *Hallucinated-link rate:* `lora-closed` ≫ `lora-rag` > `base-closed` ≈ `base-rag`. Same
     mechanism from the other side — the adapter learned the link *format* long before the
     *inventory*, so it emits many links and a large share of them are invented; with context in
     front of it the slugs are on the page to copy. The base arms should emit few Star-shaped links
     at all, which flatters them on the answer-level rate even though their per-link rate may be
     worse.

## Try

1. **Read the paraphrases.** `cd lab/lora && uv run make_dataset.py --limit 5 --n-para 6 --out
   /tmp/ds5` and open `/tmp/ds5/plain/train.jsonl`. Six paraphrases of one record: how many restate
   genuinely *different* facts, and how many are the same fact with the words shuffled? That ratio
   is the whole Ovadia mechanism — shuffled words teach a surface form, different facts teach the
   record.
2. **Move the oracle rate.** `uv run make_dataset.py --assemble-only --raft-p 0.5 --out data` (no
   network: it re-cuts from `data/gen-cache.jsonl` in seconds) and read the
   `oracle present in NN% of RAFT contexts` line. Now grep a RAFT line's `meta.oracle` field
   against whether the answer carries a `(source: …)` citation — they should agree on every line.
   Why must they?
3. **Try to break the holdout.** Every training line's `meta.refs` lists every session whose text
   is in it. Count how often a held-out id shows up:

   ```bash
   cd lab/lora && uv run python -c "
   import json
   held = {454}                       # any id from an expect.sessions list in eval/questions.jsonl
   n = sum(1 for l in open('data/mix/train.jsonl') if held & set(json.loads(l)['meta']['refs']))
   print(n)"
   ```

   It should be 0. Now put a *sibling* session's id (same project, not in the eval set) in `held` —
   non-zero, and that is correct. Explain the difference in one sentence.
4. **See the retrieval the lab actually uses.** `STAR_RETRIEVE_API=1 npm run dev`, then
   `cd lab/lora && uv run retrieve.py "speaker diarization" -k 5` and the same query with
   `--rag fts`. The API path is the app's hybrid search; the fallback is keyword-only BM25 over
   `sessions_fts`. How different are the top 3, and which one would make a *harder* set of RAFT
   distractors?
5. **The adapter, switched off and on.** One question, one model, one flag:

   ```bash
   cd lab/lora
   for A in "" "--adapter-path adapters/qwen3-4b"; do
     uv run mlx_lm.generate --model mlx-community/Qwen3-4B-bf16 $A \
       --prompt "Which project does the tabCapture migration belong to, and when did it land?" \
       --max-tokens 200 --temp 0.0
   done
   ```

   The base answer will hedge or talk about browsers. The adapter's will be a confident sentence
   with a `[Name](/projects/slug)` link and an ISO date in it. Check both against the database
   before you decide which one you prefer — that gap between *sounds right* and *is right* is the
   entire point of the hallucinated-link column, and it is much more persuasive when you walk into
   it yourself than when you read it in a table.
6. **Be the judge.** Open the run's JSON twin (`lab/lora/results/results-<date>.json`), take ten
   `lora-rag` answers, score them 0/1/2 yourself against the reference *before* looking at the
   `reason` field, then compare. Where you and `qwen3.8-27b` disagree, which way does it lean —
   does it reward fluency, or is it harsher than you are? Ten answers is enough to feel the bias;
   it is nowhere near enough to correct for it, which is the honest reason the deterministic
   columns exist.
7. **The tuned model and the base model, in the copilot, side by side.** Fuse and load both
   (`cd lab/lora && ./export.sh adapters/qwen3-4b star-copilot-4b`, then put the untouched base in
   `~/.lmstudio/models/star/qwen3-4b-base/` as well), run the dev server once per model with
   `COPILOT_LLM_URL=http://localhost:1235/v1 COPILOT_MODEL=<name> COPILOT_DISABLE_THINKING=1 npm run dev`,
   and ask the same five questions in the copilot panel. **Where does the tuned one sound right but
   link wrong?** Check every `/projects/…` and `/sessions/…` it emits against the database before
   you decide which answer you liked. Then watch the activity rows rather than the prose: count how
   many tool calls each model makes before it answers, and notice which one stops.
8. **Halve the rank.** `sed 's/rank: 16/rank: 8/; s|qwen3-1.7b-smoke|qwen3-1.7b-r8|'
   config/lora-qwen3-1.7b-smoke.yaml > config/tmp-r8.yaml` and run it (~8 min). Rank 8 is half the
   adapter parameters at the same `α/r` scaling. Compare the final val loss with the rank-16 smoke
   run's. If they land within noise of each other — and on a style-shaped task they usually do —
   what does that tell you about where the 14.7 M parameters are actually going?

## Quiz

1. A rank-16 LoRA adapter over 7 projections × 16 layers of Qwen3-4B is 14.7 M parameters — work
   out why `gate/up/down` cost more than `q/k/v/o`, then say why that budget is a "style budget,
   not a knowledge budget".
   <details><summary>Answer</summary>The MLP projections touch 9,728 dimensions against attention's
   2,560/4,096, and a rank-16 adapter costs `r × (d_in + d_out)` — so the three MLP projections are
   ~64% of the adapter on their own. As for the budget: 15 M low-rank parameters can only apply a constrained,
   shared correction across all inputs — enough to shift tone, formatting and vocabulary, which are
   global regularities — while a specific fact (this session, this date) needs capacity that is only
   ever used by one input. Facts are what RAG supplies cheaply and exactly; style is what retrieval
   can't supply at all.</details>
2. Why does `B` start at zero instead of being randomly initialised like `A`?
   <details><summary>Answer</summary>So `B·A = 0` at step 0 and the adapted model is *exactly* the
   base model. Training then starts from the base model's behaviour rather than from a random
   perturbation of it, which is what makes a short run safe. (If both started random the first
   steps would have to undo noise before learning anything.)</details>
3. `make_dataset.py` excludes 75 session ids from training. Why does it also exclude them from
   projects' "recent session headlines" and from RAFT *distractor* contexts?
   <details><summary>Answer</summary>Because either route puts the held-out session's text into a
   training line — a project record quoting its headline, or a distractor block quoting its chunk —
   and the holdout is about text, not about which table a row came from. The assertion reads
   `meta.refs`, which lists every session whose text appears in the line, oracle and distractors
   alike.</details>
4. Why is `<think>\n\n</think>\n\n` prefixed to every assistant turn rather than left out?
   <details><summary>Answer</summary>Qwen3 in non-thinking mode emits that empty tag pair itself.
   Training on turns that lack it teaches a different output distribution than the one the model is
   sampled in, and the usual result is a tuned model that opens a `<think>` block and never closes
   it. The tag must be present *and* empty.</details>
5. The dataset ships three variants (`plain`, `raft`, `mix`) rather than one. What experiment does
   that make possible, and which variant does Session 14 actually train on?
   <details><summary>Answer</summary>It isolates RAFT's contribution: `plain` is Q/A plus
   paraphrases only, `raft` is contexts only, `mix` is both plus the tool examples. Session 14
   trains on `mix` (`data: data/mix` in the config) and uses the other two as the ablation you can
   run if the four-arm table doesn't explain itself.</details>
6. `mask_prompt: true` changes what the loss is computed over. Given that ~7,600 of the 9,797
   training lines open with the *same* persona block, what would an unmasked run mostly learn, and
   why is that a waste rather than a harm?
   <details><summary>Answer</summary>It would spend most of its gradient learning to predict a
   ~60-token system prompt that the model is always <em>given</em> at inference and never has to
   produce. Not actively harmful — the tokens are real text — but the adapter has 14.7 M parameters
   of capacity and every one spent on reproducing a constant is one not spent on the answer style
   we're actually buying. Masking moves the whole budget to the assistant turn.</details>
7. The judge is `qwen3.8-27b` and two of the four arms are Qwen3 models. Name the two biases that
   creates, and say what the table does about them.
   <details><summary>Answer</summary><b>Self-preference</b> — LLM judges systematically score text
   from their own model family higher, so all four arms sit on a floor that is unfair to a
   non-Qwen comparison but at least <em>equally</em> unfair between these four. And <b>fluency
   bias</b> — a confident, well-formed wrong answer reads like a right one, which flatters the
   fine-tuned arms precisely where they are most dangerous. The table's answer is not to fix the
   judge but to refuse to depend on it: EM on slugs, dates and terms and the hallucinated-link
   count are all computed from the database, and they are the columns to read when the judge and
   your own eyes disagree.</details>
8. A LoRA run trained hard and long enough on 10k in-domain lines will start answering *every*
   question in the Star copilot's voice, including "what is the capital of France?". What is that
   called, and which three settings in this config are the ones holding it off?
   <details><summary>Answer</summary><b>Catastrophic forgetting</b>: new training overwrites
   capabilities the base model had. Three things bound it here. (1) LoRA itself — the base weights
   are frozen and the adapter is a rank-16 correction, so there is a ceiling on how far the model
   can be moved at all, and the adapter can be <em>removed</em>. (2) `iters: 1500` = 0.61 epoch, so
   no underlying record is seen enough times to be memorised. (3) `num_layers: 16` leaves the first
   20 blocks — the general language machinery — untouched. Dropout of 0.05 and the cosine decay to
   1e-5 help at the margins.</details>
9. The adapter is 58 MB and the fused model is 7.5 GB. Explain both numbers, then say what you
   give up by fusing rather than shipping the adapter beside the base.
   <details><summary>Answer</summary>58 MB is <code>A</code> and <code>B</code> only: for each of 7
   projections in each of 16 layers, <code>r × (d_in + d_out)</code> parameters at rank 16 —
   14.68 M of them, stored in bf16 alongside their metadata. 7.5 GB is the <em>whole</em>
   Qwen3-4B in bf16 (4.0 B parameters × 2 bytes), because fusing writes <code>W + (B·A)·(α/r)</code>
   back into every adapted weight matrix and the result is an ordinary model file. What you give up:
   composability and reversibility. A separate adapter can be swapped, stacked, or unloaded to get
   the base model back instantly, and N adapters cost N × 58 MB over one shared base; N fused models
   cost N × 7.5 GB and there is no way back to the base except re-downloading it. You fuse because
   the runtime (LM Studio here) won't hold an adapter for you.</details>
10. The tuned model called `find_similar` on the same session five times and then printed a raw
   `<tool_call>` block as its answer. Which part of that is a training-data problem and which part
   is a harness problem?
   <details><summary>Answer</summary>The looping is the training data: every tool example in
   <code>make_dataset.py</code> is single-turn — a question in, one tool call out — so the adapter
   was never shown a tool <em>result</em> followed by a synthesis, and the strongest thing it
   learned about tools is to emit one. Nothing in the data teaches stopping. The visible
   <code>&lt;tool_call&gt;</code> text is the harness: the route's final round deliberately sends an
   empty tool list to force synthesis, and with no tools declared the server runs no tool-call
   parser, so the model's textual tool call falls through as content. Either half alone would be
   invisible — a stopping-capable model would never hit the last round, and a harness that stripped
   the tags would have hidden the looping behind a blank answer.</details>

## Read

- Hu et al., *LoRA: Low-Rank Adaptation of Large Language Models* (arXiv 2106.09685, 2021). Take
  from it: the rank-decomposition trick and why `α/r` exists — and section 4's finding that
  adapting attention's `q` and `v` matters more per parameter than adapting everything, which is
  the knob `lora_parameters.keys` exposes.
- Ovadia et al., *Fine-Tuning or Retrieval? Comparing Knowledge Injection in LLMs*
  (arXiv 2312.05934, 2023). Take from it: RAG beat fine-tuning on factual recall at every budget
  they tried, and paraphrase augmentation is what narrowed the gap. This is why Star's dataset has
  a paraphrase form at all.
- Zhang et al., *RAFT: Adapting Language Model to Domain Specific RAG* (arXiv 2403.10131, 2024).
  Take from it: the `p` parameter. Training with the oracle document *sometimes absent* is what
  produces a model that reads its context rather than pattern-matching around it.
- The [mlx-lm LoRA docs](https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/LORA.md) and
  `mlx_lm/tuner/datasets.py`. Take from them: the config keys this note explains are the tool's
  real surface, and the 40 lines of `ChatDataset.process` are the whole of `mask_prompt` — worth
  reading because "where does the loss start?" is the one question a chat fine-tune must answer
  exactly right, and here you can see the answer rather than trust it.
- Zheng et al., *Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena* (arXiv 2306.05685, 2023),
  §3.2 on judge biases. Take from it: position, verbosity and self-enhancement bias are measured,
  not hypothetical — strong judges agree with humans about as often as humans agree with each
  other, which is good enough to rank systems and not good enough to certify one.

## Walk me through it

> "I'm learning LoRA fine-tuning and RAFT. Read `docs/lab/09-lora.md` and the files it points to
> (`lab/lora/make_dataset.py`, `lab/lora/config/lora-qwen3-4b.yaml`, `lab/lora/evaluate.py`,
> `lab/lora/llm.py`, `lab/lora/retrieve.py`, `lab/lora/export.sh`, `src/app/api/retrieve/route.ts`, and
> `eval/questions.jsonl` for the holdout). Walk me through how it works in this repo one concept at
> a time: start with the rank decomposition and the parameter count, then why paraphrase
> augmentation exists, then how a RAFT example is assembled (oracle selection, distractors from the
> app's own hybrid search, the `--raft-p` coin flip), then the whole-session holdout and the
> assertion that enforces it, then the training config line by line (`num_layers`, `rank`/`scale`,
> `mask_prompt`, `grad_checkpoint`, why 0.61 of an epoch), and finally the four-arm eval — how the
> reference and the exact-match sets are built from `star.db`, what the LLM judge can and cannot be
> trusted with, and what the hallucinated-link column is really measuring. Finish with the export:
> what fusing computes, why the fused folder is 7.5 GB when the adapter is 58 MB, and why the
> copilot feel test caught a failure the four-arm eval could not. Ask me to predict before you
> reveal, show me the exact code, and quiz me at the end. Don't change any files."
