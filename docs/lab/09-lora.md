# 09: LoRA — fine-tuning a small model on your own corpus

> Written in Session 13 of `.planning/embeddings-graph-lora`; the training and results sections are
> filled in by Session 14. Lab: `lab/lora/` (`uv run make_dataset.py`, `uv run retrieve.py`),
> `src/app/api/retrieve/route.ts`. Nothing here touches the app: `lab/` is never imported by `src/`,
> and the retrieval route is 404 unless `STAR_RETRIEVE_API=1`.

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

*(Training setup, val-loss curve and the four-arm results table: Session 14.)*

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

## Walk me through it

> "I'm learning LoRA fine-tuning and RAFT. Read `docs/lab/09-lora.md` and the files it points to
> (`lab/lora/make_dataset.py`, `lab/lora/llm.py`, `lab/lora/retrieve.py`,
> `src/app/api/retrieve/route.ts`, and `eval/questions.jsonl` for the holdout). Walk me through how
> it works in this repo one concept at a time: start with the rank decomposition and the parameter
> count, then why paraphrase augmentation exists, then how a RAFT example is assembled (oracle
> selection, distractors from the app's own hybrid search, the `--raft-p` coin flip), then the
> whole-session holdout and the assertion that enforces it. Ask me to predict before you reveal,
> show me the exact code, and quiz me at the end. Don't change any files."
