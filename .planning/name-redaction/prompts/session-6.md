---
model: opus
effort: high
rationale: "mostly mechanical checks under a pre-fixed eval rule; the judgement is in reading the proof and writing the note"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort high` (autopilot applies it automatically).

---

# Session 6 of 6 — Proof on every surface, eval, docs

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/name-redaction/`. Read first:
1. `PLAN.md` §1–§4 (§3's eval rule and live-probe rules), then §5 "Session 6"; `TRACKER.md` — confirm row 5 is ✅, then mark row 6 🟡.
2. `CLAUDE.md`; `docs/lab/10-redaction.md` (the note you mirror); `docs/lab/README.md`; the six-section template in `.planning/embeddings-graph-lora/PLAN.md` §4.

**Name hygiene (PLAN §4):**
- The proof holds names, so it lives in the gitignored `data/people-survey/proof.md`. Everything committed carries counts only.
- Feed names to commands on stdin.

## Objective

Show that every listed name is gone from every reachable surface, measure what redaction cost retrieval, and write it up.

## Do

1. **Zero-hit proof** → `data/people-survey/proof.md`. Check every listed name and variant against:
   - every `TARGETS` column, `atlas_clusters`, `kg_*`, `chunks.text` and the identifier columns
   - **every FTS5 table** (MATCH per name)
   - `data/kg-resolution.json` and `data/kg-embed-cache.sqlite`
   - `COUNT(vec_chunks) = COUNT(chunks)`
   - a **byte-grep of `data/star.db`**, after `wal_checkpoint(TRUNCATE)`
   - the graph shape: no role string is a node, and the maximum degree is compared with S3's snapshot
2. **Stray copies:**
   - Delete `.next/standalone/data/star.db`.
   - Delete `data/people-survey/pre-backfill.db` after step 5.
   - List every other `*.db`/`*.sqlite` in the repo; expect none beyond `data/star.db` and the kg cache.
3. **Live checks** on `STAR_RETRIEVE_API=1 npm run dev` (it lands on :3001, because OrbStack owns :3000):
   - `/search` in keyword, semantic and hybrid modes, `/api/retrieve` and `npm run search`, for each name.
   - The copilot asked "who is <name>?" and "who reviewed <thing>?". **Judge the tool-result JSON, not the answer**, which echoes the question.
   - `get_project_brief`, `search_knowledge`, `graph_neighbours` and `entity_timeline` on a name, and `/graph`.
4. **The box:**
   - `ssh devserver 'docker builder prune -af'`, **then** `npm run deploy`. That rebuilds with the new `.dockerignore` and ships any `help_content` fix.
   - Inside the container, a `node -e` better-sqlite3 count per name is 0, with names on stdin. Byte-grep `~/_Dev/star/data/star.db` too.
   - Remove any stray `data/star.db.new`.
   - **Never `GET ?q=<name>` through the gateway**, which logs requests.
5. **Eval after:** `npm run eval -- --label post-names --compare eval/results/<date>-pre-names.json`.
   - **Pass** when no paired interval for `hybrid` or `hybrid+graph` (recall@5, recall@10, MRR) lies entirely below 0.
   - Report how many sessions were ingested since the baseline.
   - A fail is ⛔ with the numbers. There is no re-tuning, and `eval/questions.jsonl` is untouched.
6. **Unclassified candidates:**
   - Every candidate known at gate 1 must be classified.
   - Any from sessions ingested since then become a `TRACKER.md` open item, as a count, for Kam to triage. They don't block.
7. **Docs:**
   - `docs/lab/11-name-redaction.md` in the six-section template, with **fictional names only**. Cover:
     - survey-driven deny-lists versus shape rules
     - the detector as a warning
     - grammar-aware pseudonymisation
     - free-page residue
     - what a history rewrite can and cannot recall
     - the measured costs
   - `docs/lab/README.md`: the row, "The arc" and the glossary.
   - `CLAUDE.md`: the history-rewrite and LoRA-exception notes.
   - A `README.md` line.

## Boundaries

- No rule or list changes. A name found here means ⛔, and a return to S3's recipe for that surface.
- No search re-tuning, and no edits to `eval/questions.jsonl`.

## Verification gate

- `proof.md` shows 0 everywhere, including both byte-greps.
- The live checks show no listed name in any hit or tool result.
- The in-container counts are 0, and `deploy` succeeded.
- The eval rule passes.
- Every gate-1 candidate is classified.
- `npx tsc --noEmit && npm run lint` are clean. `redact -- --people-files` over the staged files reports 0.

## Finish

1. Confirm the gate passed.
2. Write the session summary (`wrapup` format, `**Roadmap:** .planning/name-redaction`, counts only). `TRACKER.md` row 6 → ✅, plus a log entry. Commit once, staging by path.
3. **The roadmap is complete.** Say so. Summarise what was built, and note that `/archive-roadmap` retires `.planning/name-redaction/` into `.planning/archive/` when Kam wants it.
