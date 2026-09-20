---
model: opus
effort: high
rationale: "the adoption rule is pre-fixed, but reading paired intervals and judging whether redaction moved the eval is judgement"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort high` (autopilot applies it automatically).

---

# Session 3 of 3 — Index Star itself, then measure

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/hostname-redaction/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 3"; `TRACKER.md` — confirm Session 2 is ✅, mark row 3 🟡.
2. `.planning/embeddings-graph-lora/TRACKER.md` "Open items / blockers" — the two ⏸ items this session closes, and **the fusion adoption rule fixed in advance at `:67-71`**.
3. `CLAUDE.md`; `config/portfolio.json` (`skipEntries`), `scripts/eval-retrieval.ts`, `eval/questions.jsonl` (read only — q04 line 8, q34 line 38), `docs/lab/README.md` "The arc", `docs/lab/10-redaction.md`.

## Objective

Spend the guard: bring Star's own logs into the corpus, and settle the two items the redaction was blocking.

## Do

1. **Index Star.** Remove `"star"` from `skipEntries` in `config/portfolio.json`, run the pipeline, and confirm Star's 27 session logs (8 of which hold internal hostnames) land **redacted**. Two things to check specifically: `config/portfolio.json`'s own `copilot`/`embeddings` base URLs are *not* ingested (they're config, not a scanned doc), and Star's `CLAUDE.md` — which is full of real hostnames and **is** read by `describeFromMarkdown` as a description fallback — comes through the seam clean.
2. **The fusion measurement** on the now-settled corpus: `npm run eval -- --rrf-k 10 --weights 1,3` and the `hybrid+graph` system. Apply the adoption rule already fixed at `.planning/embeddings-graph-lora/TRACKER.md:67-71` — adopt only if it says so, and record either way. Don't invent a new rule because the numbers look tempting.
3. **Re-run and record the eval baseline.** `npm run eval -- --compare eval/results/2026-09-19-graph.json`. Report how q04 ("the 25 GbE link on **wanda-gpu-2**") and q34 ("the **wanda** GPU server") moved — both use *bare* terms the FQDN-only rule leaves alone, so they should be close, but 225 chunks changed and Star's own 27 sessions just entered the corpus. **Do not edit `eval/questions.jsonl`**: its sha is stamped into five result files. If a question's expectation is now genuinely wrong, say so in the tracker and stop.
4. **Docs and ship.** Extend `docs/lab/10-redaction.md` Try/Quiz with the measured before/after; update `docs/lab/README.md` "The arc" with the row. `npm run deploy` and `npm run push:db`.

## Boundaries

No changes to the rule tables or the seams — if Star's own logs surface a suffix the rule misses, add it to `PRIVATE_SUFFIXES`, say so in the tracker, and move on; don't redesign. Don't edit `eval/questions.jsonl`. Don't start new UI work.

## Verification gate

- `SELECT COUNT(*) FROM projects WHERE slug='star'` = 1 and its sessions are present; `npm run redact:check` still exits 0 with Star indexed.
- `npm run search -- "hostname redaction"` returns Star's own sessions, and no hit contains a private suffix.
- `npm run eval` prints every system; the `--rrf-k 10 --weights 1,3` and `hybrid+graph` numbers are recorded **with their paired intervals**, and the adoption decision cites the pre-fixed rule.
- q04 / q34 movement reported in the tracker with numbers, not adjusted away.
- On the box: `/search`, `/atlas`, `/graph` render; `docker logs star-web-1` has no sqlite-vec warning.
- `npx tsc --noEmit && npm run lint` clean.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/hostname-redaction`); `TRACKER.md` row 3 → ✅ + log entry; tick the carried items in both trackers; one commit.
3. **The roadmap is complete** — say so, and note that `/archive-roadmap` retires `.planning/hostname-redaction/` into `.planning/archive/` when Kam wants the planning dir cleaned up.
