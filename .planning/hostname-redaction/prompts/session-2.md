---
model: opus
effort: max
rationale: "the wiring is specified, but the backfill is a wide, expensive, pipeline-spanning run that ends by shipping to the devserver"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort max` (autopilot applies it automatically).

---

# Session 2 of 3 — Wire the seams, run the backfill, set the guard

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/hostname-redaction/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 2"; `TRACKER.md` — **confirm Session 1 is ✅ and that Kam approved the rule** (the row records any table edits he asked for). If row 1 is 🟡, stop.
2. `CLAUDE.md`; `src/lib/redact.ts` and `scripts/redact.ts` from Session 1.
3. The seams: `scripts/ingest.ts` (`:51-60` the upsert, `:92-100` the credential filter, `:167-179` the git path, `:240-247` the parse call), `scripts/knowledge-sync.ts:64-72`, `src/lib/kg/norm.ts` (`:174`, and `:333-346` — steps 2b and 3), `scripts/extract-graph.ts:93-99` (flag parsing), `scripts/sync-data.sh` (the embed gate is the template for the new one).

## Objective

Make the redactor unavoidable on every write path, bring the existing corpus in line, and make a leak unable to ship.

## Do

1. **Write-path seams**, all four:
   - `scripts/ingest.ts:242` — redact the `ParsedSession` between `parseSession` and `extractTech`, so tech extraction also sees redacted text. `src/lib/parse-session.ts` stays **frozen**.
   - `scripts/ingest.ts:167-179` — the `--git-sessions` path (commit subjects → `title`/`summary`, changed paths → `changes[].path`).
   - `scripts/ingest.ts:92-100` — **after** `describeFromMarkdown`'s credential/blob filter, not inside it: that filter only *skips lines*, and only while `!inPara`.
   - `scripts/knowledge-sync.ts:64-72` — the `content:` and `title:` assignments.
2. **Graph seams:**
   - `src/lib/kg/norm.ts:174` — extend `hasPersonalData` with a private-host check importing `src/lib/redact.ts`. Defence in depth: with ingest clean it should never fire. Add cases to `scripts/lab/kg-norm-check.ts` (37 today) and extend its catch-all assertion at `:163-167`.
   - **Close the `dropped[]` leak.** `validateExtraction` step 3 writes a failed quote **verbatim** into `kg_raw.json.dropped[]` (`:344`), unlike privacy drops which are counted only (`:276-279`). Redact the quote before it is stored.
   - `scripts/extract-graph.ts` — add `--sessions <id,id,…>`; today `--session` takes a single int (`:98`).
3. **Source and config:** fix the 7 affected `knowledge/projects/*.md` (`transmeet`, `ai-hub`, `rise-mini`, `ma-crm`, `poc-server`, `pokeriment`, `adjaicent`). In `config/kg-overrides.json`: retire `ban: ["transmeet.kamstar.net"]` (superseded — leaving it would drop a node the pseudonym makes legitimate) and re-point the `split` entry `"ExternalSystem:rise.pluto.internal"` at its pseudonym.
4. **The guard:** `npm run redact:check` in `scripts/sync-data.sh` as a **hard gate immediately before `push:db`** — non-zero skips the push and reports — plus a WARN-only `--report` summary right after ingest. Renumber the step labels. Bash 3.2 rules.
5. **The backfill**, in this order. Long-running steps: launch early, do the docs while they run.
   ```
   npm run ingest                                    # the sweep: ~120 session rows rewritten
   npm run redact -- --stale-enriched --apply        # NULL enriched_at on affected rows only
   npm run enrich                                    # LM Studio on :1235; only those rows
   npm run knowledge:sync
   npm run embed -- --rebuild                        # folds in the owed vec0 chunk_size=256 rebuild
   npm run atlas
   npm run graph:extract -- --force --sessions "$(npm run --silent redact -- --changed-sessions | paste -sd, -)"
   rm -f data/kg-embed-cache.sqlite                  # stores embedded node names verbatim
   npm run graph:build
   npm run redact:check                              # must pass
   npm run push:db
   ```
   If Wanda is unreachable, **stop after `atlas`** and mark the row ⛔ — `kg_raw` stays stale, the guard will correctly refuse the push, and forcing it ships a half-redacted graph.
6. **Docs:** `docs/lab/10-redaction.md` — the six-section template from `.planning/embeddings-graph-lora/PLAN.md` §4. Worth the note: pseudonymisation vs redaction vs suppression; deny-list vs allow-list and who pays for each mistake; why the *last label* of a dotted token beats the token's shape as a discriminator; the derived-data invalidation cascade (`text_hash` → vectors → UMAP → graph) that makes a text edit cost a pipeline run. Add the row and glossary terms to `docs/lab/README.md`. Update `CLAUDE.md` (the rule, the four seams, the guard, the `redact:*` commands, the `.example` convention) and `README.md`. Unpause the two ⏸ items in `.planning/embeddings-graph-lora/TRACKER.md`.

## Boundaries

Don't change the rule tables without recording it — the Session 1 report is what Kam approved. Don't rewrite any `.planning/sessions/*.md` in any repo. Don't edit `eval/questions.jsonl`. Don't touch `skipEntries` and don't run the fusion measurement — that's Session 3. Don't change `src/lib/parse-session.ts`, `scripts/enrich.ts`, `scripts/embed.ts`, `scripts/atlas.ts`, `scripts/build-graph.ts` or `src/lib/kg/resolve.ts`.

## Verification gate

- `npm run redact:check` exits 0 against the rebuilt `data/star.db`.
- `npm run redact:report` after the backfill shows **zero** private matches in the DB.
- **The sweep is idempotent:** a second `npm run ingest` changes no session content (`meta.last_ingest` moves, the rows don't), and `npm run embed -- --plan` then prints `pending=0`.
- `npm run lab:redact && npm run lab:kg-norm` — all cases pass, the existing 37 included.
- Graph: `SELECT COUNT(*) FROM kg_nodes WHERE name LIKE '%.internal%' OR name LIKE '%.ru.com%'` = 0; same over `kg_mentions.quote` and `kg_raw.json` = 0; `kg_nodes`/`kg_edges` within ~2 % of 8,982 / 21,515. Re-read `npm run graph:build -- --report-merges` after the cache delete and add `split` pairs if any merge went wrong.
- **Prose still reads.** `npm run dev`; open the sessions whose *titles* change (the `tm.expertsplus.ai`, `transmeet.kamstar.net` and `chat.corp-apps.com` cutover sessions) and confirm each is still coherent narrative. `npm run search -- "devserver"` and `npm run search -- "wanda-gpu-2"` still return their sessions.
- **The guard actually guards.** On a scratch copy (`sqlite3 data/star.db ".backup $S/x.db"`, then `STAR_DB_PATH=$S/x.db`), insert a row containing `kampoc.gsq.internal` → `redact:check` non-zero → `npm run sync` skips the push with a clear message. Never experiment on `data/star.db`.
- `docs/lab/10-*.md` has all six template sections; `npx tsc --noEmit && npm run lint` clean.

## Finish

1. Confirm the gate passed.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/hostname-redaction`); `TRACKER.md` row 2 → ✅ + log entry (record the backfill timings and the kg counts); one commit.
3. Output `prompts/session-3.md` (without frontmatter; mention `/model opus` `/effort high`).
