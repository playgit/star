---
model: opus
effort: high
rationale: "export is mechanical; the cross-technique write-up is synthesis with low blast radius"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort high` (autopilot applies it automatically).

---

# Session 15 of 15 — LoRA III: ship + write-up

> Shortcut: run **`/session`** and it does everything below automatically. This is the last session of the roadmap.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4 and §7, then §5 "Session 15"; `TRACKER.md` — confirm Session 14 is ✅, mark row 15 🟡.
2. `CLAUDE.md` (LM Studio port 1235, thinking-model quirks); `lab/lora/README.md`, `lab/lora/results/*.md`, every `docs/lab/*.md`, `eval/results/*.json`, `src/lib/copilot/config.ts` (`COPILOT_*` env), `src/lib/copilot/llm.ts` (`ThinkStripper`, tool-call accumulation).

## Objective

Put the tuned model where it can be felt (LM Studio → the copilot) and close the course with one honest comparison across everything built.

## Do

1. **`lab/lora/export.sh <adapter_dir> <name>`**: `uv run mlx_lm.fuse --model <base> --adapter-path $ADAPTER --save-path export/$NAME` (add `--de-quantize` only if a quantised base was used); primary path — LM Studio's MLX engine loads the fused folder directly: copy to `~/.lmstudio/models/star/$NAME/` (or `lms import`), then `lms load star/$NAME --identifier $NAME`; optional GGUF path documented but not required (`mlx_lm.fuse --export-gguf` only supports Llama-family; use llama.cpp's `convert_hf_to_gguf.py` + `llama-quantize` if wanted). Update `lab/lora/README.md`.
2. **Feel test**: `COPILOT_LLM_URL=http://localhost:1235/v1 COPILOT_MODEL=<name> COPILOT_DISABLE_THINKING=1 npm run dev`; ask the same 5 questions with the tuned model and with the untuned base (load both in LM Studio, switch `COPILOT_MODEL`); confirm tool calls still stream and parse through the copilot (activity rows appear); note latency vs Wanda.
3. **Final write-up** in `docs/lab/README.md` (extend the index created in Session 1): the arc BM25 (doc-level) → chunked BM25 → vectors → hybrid → +graph → LoRA, with the eval tables side by side (`eval/results` + `lab/lora/results`), what each technique cost (tokens, minutes, MB of DB, new deps) and what it bought, the surprises, the open questions / next experiments, and a completed glossary. Audit every `docs/lab/NN-*.md` against the `PLAN.md` §4 template (six sections, folded quiz answers, walkthrough prompts naming real files) and fix gaps. Add a final **"Walk me through everything"** prompt to the README for a whole-course review session. Update `README.md` (a "Learning lab" section + page map) and `CLAUDE.md` (lab commands, `STAR_RETRIEVE_API`, `COPILOT_MODEL` swap recipe).
4. **Final tidy**: `npm run sync` end-to-end (all gates should say "nothing to do"); `npm run deploy`; run the end-to-end verification in `PLAN.md` §7 and record the outcome in the session summary.

## Boundaries

No new features, no retraining, no threshold changes. Don't enable `/api/retrieve` in compose.

## Learning note (part of the gate)

The course's closing chapter is `docs/lab/README.md` (Do item 3): the comparison table, the completed glossary, the six-section audit of every note, and the whole-course "Walk me through everything" prompt. Also add to `docs/lab/09-lora.md` **Try**: "ask the tuned model and the base model the same five questions in the copilot; where does the tuned one sound right but link wrong?".

## Verification gate

- `lms ls` shows `star/<name>`; the copilot answers via LM Studio with tool activity rows visible (tool-parse OK) and links intact.
- `docs/lab/README.md` links every note, contains the cross-technique comparison table, the completed glossary and the whole-course walkthrough prompt; every note passes the six-section template audit; `README.md` and `CLAUDE.md` updated.
- `npm run sync` and `npm run deploy` complete clean; PLAN.md §7 checks pass (list them with outcomes).
- `npx tsc --noEmit && npm run lint` clean.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 15 → ✅ + log entry; one commit.
3. This is the final session: declare the roadmap complete, summarise what was built across all 15 sessions, and mention that `/archive-roadmap` retires `.planning/embeddings-graph-lora/` into `.planning/archive/`.
