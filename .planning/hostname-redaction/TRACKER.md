# Hostname Redaction — Tracker

> The last action of every session is to (1) confirm its verification gate passed, (2) update the row below, and (3) surface the next session's kickoff prompt. If a gate fails, mark the row ⛔, record the blocker here, and **stop** — do not start the next session. If you need a decision the plan doesn't settle and cannot ask for it, mark the row ⛔ with `Needs decision: <question — options>` and **stop**.

Plan: `PLAN.md` (authoritative). Original brief: `PROMPT.md` (kept as the record of the ask; PLAN.md supersedes it — see PLAN §3). Prompts: `prompts/session-N.md`. Session logs go to the shared `.planning/sessions/` (with `**Roadmap:** .planning/hostname-redaction`).

## Status board

| # | Session | Status | Key artifacts | Verification | Notes |
|---|---|---|---|---|---|
| 1 | The rule, the engine, the report | ✅ | `src/lib/redact.ts`, `scripts/redact.ts` (`--report`/`--check`/`--changed-sessions`/`--stale-enriched`), `scripts/lab/redact-check.ts`, `package.json` | ✅ `lab:redact` 125/125 incl. idempotence; `unclassified` = **1** entry; watchlist all ✓; `data/star.db` md5 unchanged; tsc+lint clean | **Rule approved by Kam, 2026-09-20**, with no table edits asked for. Decisions taken here: `pageassist.xyz` → private; `gx10.local`/`domain.local`/`svc.cluster.local` → exempt; `robo.ru.com` **stays `hash`**; four additions the report surfaced (`ru.com`, `cfargotunnel.com`, `tekn.group` private; 7 vendor + 5 exempt). |
| 2 | Wire the seams, backfill, set the guard | ✅ | 4 seams (`ingest.ts` ×3, `knowledge-sync.ts`), `norm.ts` (`hasPersonalData` + the `dropped[]` redaction), `extract-graph.ts --sessions`, `redact.ts --apply`/`--sweep`, `sync-data.sh` step 6, 8 `knowledge/projects/*.md`, `kg-overrides.json`, `docs/lab/10-redaction.md` | ✅ `redact:check` = 0; `leaks=0 unclassified=0`; 2nd ingest byte-identical; `pending=0`; kg_nodes +0.22 %, kg_edges +0.28 %; `lab:redact` 125/125, `lab:kg-norm` 49/49; a simulated leak **blocked** the push and exited 1; tsc+lint clean | Backfill: ingest 1.2 s (1,496 → 960 leaks) → sweep + `knowledge:sync` (→ 374) → 2 re-enriched (38 s) → `embed --rebuild` 329 chunks/10 s (+ the owed `chunk_size=256`: 80 → 63 MB) → atlas 8 s → **166** re-extractions in 22.0 min, 0 failed → `graph:build` 89 s → `push:db`. Two PLAN gaps fixed: `--sweep` for rows with no source file, and `--changed-sessions` recovered pre-sweep. |
| 3 | Index Star itself, then measure | ✅ | `config/portfolio.json` `skipEntries` (`star` removed), `src/lib/search.ts` (`RRF_K` 60→10, new `DEFAULT_WEIGHTS` 1:3), `scripts/eval-retrieval.ts` (defaults imported), `eval/results/2026-09-20-{star-indexed,rrf10-w13}.json`, `docs/lab/10` Try 6 + Quiz 9, `docs/lab/README.md` "The arc", `docs/lab/{02,05}`, `CLAUDE.md` | ✅ `projects WHERE slug='star'` = 1 (id 115, 29 sessions, 155 chunks); `redact:check` 0 with Star indexed; `search -- "hostname redaction"` returns Star at ranks 1–3, 0 leaks across all 20 hits; both evals recorded with paired intervals; q04/q34 unmoved (rr 1.00, recall@10 1.00); box renders `/search` `/atlas` `/graph`, no sqlite-vec warning; tsc+lint clean | Spends the guard. Both ⏸ items from the previous roadmap are closed. Fusion **adopted**: k=10 + weights 1:3, each knob failing the rule alone. |

Legend: ⬜ Not started · 🟡 In progress · ✅ Done · ⛔ Blocked

## Open items / blockers

- [x] **Kam approved the Session 1 dry-run report, 2026-09-20.** He read
      `npm run redact:report` and approved the rule as it stands, with **no edits to the tables**.
      Session 2 is unblocked, and the tables it wires in are the ones in that report — changing one
      now means re-reporting.
- [x] **`robo.ru.com` stays `hash`** (Kam, 2026-09-20). Asked because it-assets sessions #77 and
      #78 are *about* the hostnames it hashes ("the shared middle token `APPS01` inflated fuzzy
      scores"), so those two lose their worked example. Accepted: the asset tags are the most
      identifying strings in the corpus, and `hf9f8.client-c.example` keeps the hosts distinct.
- [x] **The flagged domains were classified, 2026-09-20.** Kam: keep `kapa.group`, `vinu.group`,
      `tava.group`, `qtz.ltd` and `apipana.com` out — all now in `PRIVATE_SUFFIXES` (PLAN §2), along
      with `nexusos.local`. Reading their contexts settled the other three: `BeatAction.link` is
      **code** (a `SceneRef` field), so it is **exempt**, not private — it would have been a real
      false positive; `careers.openwebui.com` and `docs.boundaryless.io` are public pages and joined
      the vendor group. Every `*.group` hit is a real routing domain, and the suffixes are exact
      registrable domains rather than the bare `.group` TLD, so the code property `node.group` is
      untouched.
- [x] **`pageassist.xyz` — settled 2026-09-20 (Session 1).** Kam: **private**, Adjaicent's former
      brand. `pageassist.xyz` → `legacy-brand.example`, subdomains `keep`. Session 1 also asked
      about `.local` beyond `nexusos.local` and Kam chose **exempt** for `gx10.local`,
      `domain.local` and `svc.cluster.local` — mDNS and cluster suffixes carry nothing past the
      bare label, which PLAN §3 already decided survives.
- [x] **Session 2's environment held, 2026-09-20.** LM Studio answered on :1235 and Wanda on the VPN
      for the whole run. Costs measured rather than estimated: enrich touched **2** rows, not "a
      handful" — the value-language register almost never quotes a hostname, so measure the stale set
      before budgeting an LM Studio pass. `embed --rebuild` kept all 5,825 vectors (same model and
      width) and re-embedded only the **329** whose text changed. **166** sessions re-extracted, 22.0
      min at concurrency 8, 0 failed, 1.1 % quote-drop rate.
- [x] **The cache was deleted and the merges re-read, 2026-09-20.** The 281 MB
      `data/kg-embed-cache.sqlite` went, the rebuild took 89 s, and the merge set moved 55 → **59**.
      Four were wrong and are now `split` entries in `config/kg-overrides.json`:
      `enable_thinking:false` and `enable_thinking parameter` had both folded into
      `thinking budget` (a boolean flag is not a token limit — and the file already split a sibling
      pair), `build_meeting_meta` → `meeting page` (a metadata function is not the page), and
      `litellm` → `litellm-ollama-shim` (the proxy is not the shim). Splitting the first pair pushed
      `enable_thinking parameter` onto `AI_DISABLE_THINKING flag` instead — an app env var, not a
      model API parameter, a distinction CLAUDE.md already draws — so the three-way group was
      re-cut into pairs, which lets the two `enable_thinking` surfaces join each other and keeps both
      away from the other two. Final: **56** embedding merges, all read by hand.
- [x] **The two carried items are unpaused, 2026-09-20.** Both ⏸ markers in
      `.planning/embeddings-graph-lora/TRACKER.md` are now ▶, pointing at Session 3 here: the fusion
      measurement (`--rrf-k 10`, `--weights 1,3`, `hybrid+graph`, adoption rule pre-fixed at
      `:67-71`) and indexing Star itself (`skipEntries` still lists `star`). That file's
      `chunk_size=256` item was also closed out with the measured numbers.
- [x] **The fusion knob was measured and adopted, 2026-09-20 (Session 3).** The rule fixed in
      advance (`.planning/embeddings-graph-lora/TRACKER.md:67-71`) was applied as written: adopt only
      if recall@5's paired interval excludes 0 *and* recall@10 and MRR don't regress, on both
      `hybrid` and `hybrid+graph`. `--rrf-k 10 --weights 1,3` **together** clear it — hybrid recall@5
      **+0.13 [+0.05, +0.22]**, hybrid+graph **+0.09 [+0.01, +0.17]**, recall@10 +0.02 / +0.14, MRR
      +0.02 / +0.09. Each knob **alone fails**: `--rrf-k 10` leaves hybrid+graph recall@5 at
      · [−0.04, +0.06], `--weights 1,3` at +0.02 [−0.07, +0.12]. Shipped as `RRF_K = 10` and
      `DEFAULT_WEIGHTS = {bm25:1, vec:3}`; `scripts/eval-retrieval.ts` imports both so a bare
      `npm run eval` measures what ships, and `--rrf-k 60 --weights 1,1` reproduces every older
      result file. Hybrid still does **not** beat `semantic` measurably (recall@10 +0.022,
      95% CI [0.000, +0.056]) — the tuning moved the number, not the verdict.
- [x] **Redaction cost retrieval nothing measurable, and q04/q34 did not move (Session 3).** Against
      `eval/results/2026-09-19-graph.json`: hybrid recall@5 −0.03 [−0.07, +0.00], recall@10
      · [−0.02, +0.01], MRR · [−0.01, +0.00]. **q04** (25 GbE on wanda-gpu-2) and **q34** (the wanda
      GPU server) scored rr 1.00 / recall@5 1.00 & 0.60 / recall@10 1.00 in *both* runs — identical,
      because both name the host by its bare label, which PLAN §3 kept. q04's `hybrid+graph`
      recall@5 improved 0.60 → 0.80. No expectation was wrong, so `eval/questions.jsonl` is
      untouched (sha still `4bdb7251e204`).
- [x] **Star indexes itself, redacted (Session 3).** `skipEntries` is `[".obsidian"]`; project id 115,
      29 sessions, 155 new chunks, 29 `kg_raw` extractions (4.4 min, 0 failed, 1.0 % quote-drop).
      8 of the 29 logs quote internal hostnames and all 8 carry pseudonyms. `config/portfolio.json`
      keeps its 7 real hostnames and is never scanned; Star's `CLAUDE.md` (4 real hostnames, and
      `describeFromMarkdown`'s fallback) goes 4 → 0 through seam 3, README 5 → 0.
- [ ] **6 unclassified domains, all false-positive-shaped, left untouched.** Star's own prose added
      5 to the pre-existing build hash `092c4842.dev`: `upsertsession.run`, `settings.app`,
      `jobs.live` (code tokens whose last label is a TLD), `notgithub.com` (a literal example inside
      `docs/lab/10`) and `avatars.githubusercontent.com` (a public vendor CDN). None is private;
      unclassified means untouched. Only `avatars.githubusercontent.com` is arguably a *vendor*-table
      candidate — not added, because Session 3's boundaries forbid table edits and it changes nothing.
- [ ] **The atlas cluster that now holds Star kept an older name.** Cluster 1 is "Claude Code
      Plugins" with Star as its largest member (25 cards); the ≥ 90 % Jaccard rule kept the label
      because membership barely moved. `npm run atlas -- --relabel` re-asks if it should.
- [ ] **Embedding merges moved 56 → 57** with the new sessions — one unread judgement call.
      `npm run graph:build -- --report-merges` (or `npm run lab:kg-merges`).
- [x] **A VACUUM is owed.** `chunk_size=256` shrank `vec_chunks` from ~80 MB to **63.2 MB**, but the
      freed 4,665 pages sit on the freelist and `.backup` (all `push-db.sh` does) copies free pages,
      so `data/star.db` still ships at 122 MB. Reclaiming it needs a connection with sqlite-vec
      loaded — the `sqlite3` CLI has no vec0 module, and CLAUDE.md forbids VACUUMing through it.
      **Closed 2026-09-25 by name-redaction S3:** VACUUM through better-sqlite3 with sqlite-vec loaded,
      then `wal_checkpoint(TRUNCATE)`; freelist 0, `quick_check` ok. The file is 122 MB because the
      freelist had already been reused down to 246 pages by then.
- [ ] **Two table consequences Kam may want to overrule.** Neither was changed, because the Session 1
      report is what he approved: the vendor rule turns the k8s extended-resource name
      `nvidia.com/gpu` into `nvidia.example/gpu` in `knowledge/projects/marvin-base.md`, and
      `pageassist.xyz → legacy-brand.example` leaves session #654 titled "…legacy
      legacy-brand.example URL cleanup". Both read oddly rather than wrongly.
- [ ] **10 of 34 project briefs are stale** after the backfill (`sls-2026`, `marvin-base`,
      `transmeet`, `RISE-interactive`, `astrolabe-demo`, +5) — **and `star` has never had one at
      all**, now that it is a project like any other. Four new session files landed mid-Session-2
      (3 transmeet-server, 1 RISE-interactive) and the sync absorbed them. `/build-knowledge`
      then `npm run knowledge:push`.
- [ ] **Accepted, not forgotten:** bare host labels survive (`kampoc` ×101, `wanda-gpu-2` ×154,
      `evo`, `gx10`). This is PLAN §3's recorded decision, taken to protect the `kg-overrides.json`
      seeds and eval q04/q34. Revisitable later with a named bare-label list.
- [x] **`docs/lab/10-redaction.md` was written** (Session 2), with all six template sections. It was
      a repo-convention addition rather than part of PROMPT.md — say so if it should not have been.

## Session log

- **Session 1 — the rule, the engine, the report** (2026-09-20, `fable / max`) →
  `.planning/sessions/2026-09-20-redaction-rule-engine-report.md`. Three new files plus four
  `package.json` script lines; **no data written** (`data/star.db` md5 unchanged, `knowledge/`
  untouched). `lab:redact` 125/125 including idempotence over every case input and all eleven
  survey false positives; `npm run redact:report` produces a 729-line report whose `unclassified`
  section is **one** entry (a build hash in `vllm 0.24.0+092c4842.dev`) and whose watchlist is all
  ✓. The rule as it stands changes 166 / 1,128 sessions, 312 / 5,825 chunks, 67 / 1,128 `kg_raw`
  rows, and `redact:check` reports 1,496 leaks against today's DB. Reading the report drove four
  table additions (`ru.com`, `cfargotunnel.com`, `tekn.group` private; 7 vendor, 5 exempt) and two
  narrowing engine fixes (a trailing `_` means code, not a host; a leading-zero octet is a serial).
  Stopped at the human gate; **Kam read the report and approved the rule the same day, unchanged**,
  and confirmed `robo.ru.com` keeps `hash`. Session 2 is unblocked.

- **Session 2 — wire the seams, run the backfill, set the guard** (2026-09-20, `opus / max`) →
  `.planning/sessions/2026-09-20-redaction-seams-backfill-guard.md`. Four write-path seams, the two
  graph fixes, `--sessions`, the step-6 guard, the docs, and the full backfill. **The corpus is
  clean**: `redact:check` exits 0, `redact:report` says `leaks=0 unclassified=0`, and the DB on the
  devserver is the redacted one. The guard was tested both ways — a clean `npm run sync` passed step
  6 and pushed; an injected `kampoc.gsq.internal` on a scratch copy was caught as 2 leaks (the
  headline and the chunk it had already propagated into), the push was skipped and the run exited 1.

  **Deviations from PLAN.md, both gaps in its model rather than in the rule:**
  1. *"Re-ingesting is the sweep" is false for a row whose source is gone.* `matomo` and
     `matomo-tags` were deleted from `~/_Dev`, so ingest never revisits them and `projects.name`
     kept `Matomo (formerly Piwik) - matomo.org` — one row that would have held the guard shut for
     ever. Added `npm run redact -- --sweep [--apply]`: it rewrites the ingest-owned text columns in
     place, never the enrich-owned ones and never `chunks`/`kg_*` (a text edit without a matching
     `text_hash` leaves a vector describing a string that no longer exists), and is a no-op on any
     row the write path does reach. PLAN §5 and §6 updated.
  2. *PLAN §5's backfill recipe has an ordering bug.* It pipes
     `redact -- --changed-sessions` into `graph:extract --sessions` **after** `npm run ingest` — by
     which point the sweep has already redacted those sessions, so the list is correctly empty and
     the re-extraction would silently do nothing. The 166 ids were recovered from a pre-sweep
     `.backup` snapshot via `STAR_DB_PATH`. The recipe in PLAN §5 now captures the list first, and
     CLAUDE.md records that `--changed-sessions` is a pre-sweep measurement.

  Two smaller additions, both recorded rather than assumed: `--report` now ends with machine lines
  `leaks=<n>` / `unclassified=<n>` (the same contract as `embed --plan`'s `pending=<n>`) so
  `sync-data.sh`'s advisory step can parse it in under a second; and an 8th knowledge brief
  (`marvin-base`) was fixed at source alongside the 7 the plan named — its only hit was the vendor
  domain in `nvidia.com/gpu`.

  **The backfill, measured:** ingest 1.2 s (1,496 → 960 leaks) · `--sweep --apply` 9 values ·
  `--stale-enriched --apply` **2** rows (not the "handful" budgeted — value-language headlines
  almost never quote a hostname) · enrich 38 s · `knowledge:sync` (→ 374 leaks, all in `chunks` and
  `kg_*`) · `embed --rebuild` 329 of 5,825 chunks in 10 s, every vector kept, and the owed vec0
  `chunk_size=256` landed (index 80 → **63.2 MB**) · atlas 8 s, 13 clusters · `graph:extract --force
  --sessions` **166** sessions, 22.0 min, 0 failed, 1.1 % quote-drop, 2 privacy drops ·
  `graph:build` 89 s after deleting the 281 MB embed cache · `push:db`.

  **Counts, against the 8,982 / 21,515 baseline:** `kg_nodes` 9,002 (+0.22 %), `kg_edges` 21,575
  (+0.28 %) — inside the ~2 % gate, and the growth is the four new session files that landed on disk
  mid-run, not churn. All 14 `graph:build` self-checks pass, including `names with an @ = 0`.
  `lab:redact` 125/125, `lab:kg-norm` 49/49 (was 37), tsc and lint clean.

  **Read by eye:** the 8 sessions whose *titles* changed render as coherent narrative
  (`/sessions/219`, `226`, `755`, `654` all 200, no private suffix in the HTML), and
  `npm run search -- "devserver"` / `"wanda-gpu-2"` still return their sessions at rank 1–3. The
  `%.internal%` SQL gate returns 4 / 37 / 32 rows only because `.internal.example` contains
  `.internal`; the three genuine non-pseudonyms are `litellm.InternalServerError` (a Python
  exception), `company.internal` (an exempt fixture, in a quote that is *about* placeholder domains)
  and `gsm.internal.lab` (a `.lab` suffix, the same class as the `.local` names exempted in
  Session 1).

- **Session 3 — index Star itself, then measure** (2026-09-20, `opus / high`) →
  `.planning/sessions/2026-09-20-index-star-measure-fusion.md`. **The roadmap is complete (3/3).**
  `skipEntries` lost `"star"` and `npm run sync` ran end to end: project 115, 29 sessions, 155 new
  chunks, 29 extractions (4.4 min, 0 failed), atlas re-mapped to 1,317 points / 13 clusters,
  `graph:build` 9,227 nodes / 22,163 edges with all 14 self-checks passing, step 6 clean, pushed.
  Every Star row arrived redacted — the 8 logs that quote internal hostnames carry pseudonyms, and
  the two specific risks the plan named were tested rather than assumed: `config/portfolio.json`
  keeps its 7 real hostnames and is never scanned (ingest reads only `README.md`/`CLAUDE.md` and
  `.planning/sessions/*.md`), and Star's `CLAUDE.md` — `describeFromMarkdown`'s fallback, which the
  real run didn't take because Star has a README — goes 4 leaks → 0 through seam 3 when driven
  directly.

  **The fusion measurement, and the rule that decided it.** Nothing about the numbers was a
  judgement call, because the rule predated them. `--rrf-k 10 --weights 1,3` together: hybrid
  recall@5 **+0.13 [+0.05, +0.22]**, hybrid+graph **+0.09 [+0.01, +0.17]**, recall@10 +0.02 / +0.14,
  MRR +0.02 / +0.09 → **adopt**. Each knob alone produces an equally tempting hybrid headline
  (+0.11 and +0.10) and fails on `hybrid+graph` (· [−0.04, +0.06] and +0.02 [−0.07, +0.12]) → the
  pair ships, not the single knob. `RRF_K = 10` and `DEFAULT_WEIGHTS = {bm25:1, vec:3}` are now the
  app's defaults and `scripts/eval-retrieval.ts` imports them, so `npm run eval` with no flags is
  by construction the shipped system; `--rrf-k 60 --weights 1,1` reproduces the five older result
  files. The thing worth saying out loud: hybrid *still* doesn't beat `semantic` measurably
  (recall@10 +0.022, 95% CI [0.000, +0.056]) — the re-tune moved the number and not the verdict, so
  the arc's "robustness win, not a ranking win" line stands with a dated qualifier.

  **What redaction cost retrieval: nothing measurable.** hybrid recall@5 −0.03 [−0.07, +0.00],
  recall@10 · [−0.02, +0.01], MRR · [−0.01, +0.00] against the pre-redaction baseline — across the
  329 chunks Session 2 re-embedded plus Star's 155 new ones (index 5,767 → 5,985). **q04 and q34
  did not move at all** (rr 1.00, recall@10 1.00 in both runs); q04's `hybrid+graph` recall@5 rose
  0.60 → 0.80. Both questions name the GPU server by its *bare label*, which PLAN §3 deliberately
  left alone — so this is the receipt for that decision, not luck. `eval/questions.jsonl` was not
  edited; its sha is still `4bdb7251e204`.

  **Deviation from PLAN.md:** one, and it is scope the plan implied without naming. "Adopt" was not
  defined as an edit, but it can only mean changing the shipped defaults — so `src/lib/search.ts`
  and `scripts/eval-retrieval.ts` changed, and with them four docs that quoted k = 60 (`CLAUDE.md`,
  `docs/lab/02`, `05`, `README.md`). Note 02's worked arithmetic (1/61, 2/61) was **not** rewritten:
  a dated callout says the default moved and how to rescale, because those examples teach the
  formula and k = 60 is the literature's number. PLAN §6's file map is updated to match.

  `npx tsc --noEmit` and `npm run lint` clean.

  **Verified on the box** after `npm run deploy` (rebuilt and restarted, exit 0): `/search` (200),
  `/search?q=hostname+redaction` (200 — Star's own sessions on the page, `VEC #n` badges present so
  the semantic leg is live, and **0 leaks in the rendered HTML**), `/atlas` (200), `/graph` (200) and
  the brand-new `/projects/star` (200). `docker logs star-web-1` has **no** sqlite-vec warning
  (`grep -ci` = 0) and no keyword-fallback notice on the search page.
