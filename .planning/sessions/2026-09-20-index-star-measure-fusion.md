# Session: Index Star itself, then spend the guard on the measurements it was blocking

**Date:** 2026-09-20
**Branch:** main
**Roadmap:** `.planning/hostname-redaction`

## Summary

Session 3 of 3, and the roadmap's last. The guard built in Session 2 was spent on the two things it
existed to make safe: Star's own session logs — the densest source of internal hostnames in the
corpus — are now indexed like every other project, and the fusion decision Session 5 deferred and
Session 12 never re-tested was finally measured on a settled corpus and **adopted**.

Removing `"star"` from `skipEntries` and running `npm run sync` end to end put project 115 (29
sessions, 155 chunks) into the DB, and every one of those rows arrived redacted: `redact:check`
still exits 0, and the 8 Star sessions that quote internal hostnames carry pseudonyms rather than
the real names. The two specific risks the plan named were checked directly rather than assumed.
`config/portfolio.json` keeps its 7 real hostnames (it must, to function) and is never scanned —
ingest reads only `README.md` / `CLAUDE.md` and `.planning/sessions/*.md`. Star's own `CLAUDE.md`,
which holds 4 real hostnames and *is* `describeFromMarkdown`'s description fallback, comes through
seam 3 clean; Star's README won the fallback in the real run, so the CLAUDE.md branch was exercised
explicitly through `redactText` + `findLeaks` (4 → 0, README 5 → 0).

**The fusion measurement says adopt, under the rule fixed before it ran.** `--rrf-k 10 --weights
1,3` together lift hybrid recall@5 by +0.13 [+0.05, +0.22] and hybrid+graph by +0.09 [+0.01, +0.17],
with recall@10 and MRR improving on both (+0.02 / +0.14 and +0.02 / +0.09). Each knob **alone fails
the rule**: `--rrf-k 10` leaves hybrid+graph's recall@5 at · [−0.04, +0.06] and `--weights 1,3` at
+0.02 [−0.07, +0.12]. So they ship as a pair — `RRF_K = 10` and `DEFAULT_WEIGHTS = { bm25: 1,
vec: 3 }` in `src/lib/search.ts`, which `scripts/eval-retrieval.ts` now imports so a plain
`npm run eval` always measures what `/search` and the copilot run. `--rrf-k 60 --weights 1,1`
reproduces every result file written before today.

**Redaction cost retrieval nothing measurable**, which is the answer the whole roadmap was
answerable to: hybrid recall@5 −0.03 [−0.07, +0.00], recall@10 · [−0.02, +0.01], MRR · [−0.01,
+0.00] against the pre-redaction baseline. **q04 and q34 did not move at all** — rr 1.00 and
recall@10 1.00 before and after, on hybrid — because both name the GPU server by its *bare label*,
which PLAN §3 deliberately left alone. q04's `hybrid+graph` recall@5 actually rose 0.60 → 0.80. No
question's expectation turned out to be wrong, so `eval/questions.jsonl` was not touched and its sha
is still `4bdb7251e204`.

## Changes

- `config/portfolio.json` — `skipEntries` is now `[".obsidian"]`. Star indexes itself.
- `src/lib/search.ts` — `RRF_K` 60 → **10**; new exported `DEFAULT_WEIGHTS` (`bm25: 1, vec: 3`),
  applied in `search()`'s `rrfFuse` call. Both carry the measurement and the adoption rule in their
  doc comments. `rrfFuse`'s own signature default (weight 1 per list) is unchanged — it is a pure
  function the eval and the graph fusion drive directly.
- `scripts/eval-retrieval.ts` — imports `DEFAULT_WEIGHTS` and uses it (with `RRF_K`) for the
  defaults and the usage string, so the eval's "hybrid" row is by construction the shipped system.
- `eval/results/2026-09-20-star-indexed.json` — the new baseline: settled corpus, old fusion.
- `eval/results/2026-09-20-rrf10-w13.json` — the adopted settings, on the same corpus.
- `docs/lab/10-redaction.md` — **Try 6** (the before/after with both comparison commands and the
  measured table) and **Quiz 9** (why "the eval barely moved" is the expected result, and the two
  ways it could have moved a lot: collapsing distinct hosts, or redacting bare labels).
- `docs/lab/README.md` — "The arc" gains *Re-measured 2026-09-20*: today's five-system table, the
  three-row adoption table showing each knob failing alone, and the note that hybrid's edge over
  `semantic` is *still* [0.000, +0.056] — tuning moved the number, not the verdict. The bill gains a
  **Redaction** row; surprise 2 gains a dated qualifier; "Weight the RRF legs" is struck through as
  done; the header of the Session 15 table now says which fusion settings reproduce it.
- `docs/lab/02-hybrid-search-and-rrf.md`, `docs/lab/05-eval-and-quantization.md` — dated callouts:
  02 says the shipped default moved and that its worked arithmetic keeps k = 60 on purpose; 05
  records that its own deferred "fusion stays at k = 60" was revisited under a pre-agreed rule.
- `CLAUDE.md` — the search paragraph now states the shipped fusion, that the eval imports it, and
  how to reproduce the old numbers.

## Decisions & Rationale

- **Adopt both knobs, not one.** The rule fixed at `.planning/embeddings-graph-lora/TRACKER.md:67-71`
  demanded recall@5's paired interval exclude 0 *and* no regression in recall@10 or MRR, on
  `hybrid` **and** `hybrid+graph`. Only the combination clears every leg. Either knob alone gives a
  headline just as good on `hybrid` and would have been tempting to take — the pre-agreed rule is
  precisely what refuses it. Recorded in the note and in code comments so the next person sees the
  rule before the number.
- **Make the eval's defaults follow the app's.** Changing `RRF_K` without this would have left
  `npm run eval` measuring `weights 1,1` — a system nobody runs. The eval is the yardstick, so it
  has to point at what ships. Old result files stay reproducible with explicit flags.
- **Don't rewrite note 02's worked arithmetic.** Its 1/61 and 2/61 examples teach the formula, and
  k = 60 is the literature's number. A dated callout at the top of the section says the shipped
  default is now 10 and how to rescale, which is honest without churning a teaching text.
- **The 6 `unclassified` domains stay unclassified.** Star's own prose added 5 to the 1 that was
  there (`092c4842.dev`): `upsertsession.run`, `settings.app`, `jobs.live`, `notgithub.com` and
  `avatars.githubusercontent.com`. The first three are code tokens whose last label happens to be a
  TLD, `notgithub.com` is a literal example *inside* note 10, and the GitHub avatar CDN is a public
  vendor host. None is private, and unclassified means untouched, so the rule tables were left
  alone as the session's boundaries require.
- **Kept `q04` and `q34` as written.** Both still score perfectly; there was nothing to flag.

## Verification

- `SELECT COUNT(*) FROM projects WHERE slug='star'` = **1** (id 115, 29 sessions); `npm run
  redact:check` exits **0** with Star indexed; 0 real private hostnames across Star's 29 session
  rows, 8 of them carrying pseudonyms.
- `npm run search -- "hostname redaction"` puts Star's own sessions at ranks **1–3**; `findLeaks`
  over all 20 hits' text = **0**.
- Both evals recorded with paired intervals: `eval/results/2026-09-20-star-indexed.json` (settled
  corpus, k = 60 / 1:1) and `2026-09-20-rrf10-w13.json` (adopted). A plain `npm run eval` now
  reproduces the latter exactly ("nothing in the parameters or the index" changed; no question
  moved), which is how the defaults were checked.
- q04 / q34: rr 1.00 → 1.00, recall@10 1.00 → 1.00 on hybrid, unadjusted.
- On the box after `npm run deploy`: `/search`, `/search?q=hostname+redaction`, `/atlas`, `/graph`
  and `/projects/star` all **200**; the rendered search page has `VEC #n` badges (semantic leg
  live), no keyword-fallback notice, and **0 leaks**; `docker logs star-web-1` has no sqlite-vec
  warning.
- `npx tsc --noEmit` and `npm run lint` clean.

## Remaining Work

- **A VACUUM is still owed** (carried from Session 2). `vec_chunks` measures 65.7 MB in `dbstat`
  but `data/star.db` ships at 119 MB, because the pages `chunk_size=256` freed sit on the freelist
  and `.backup` copies free pages. Reclaiming needs a connection with sqlite-vec loaded — the
  `sqlite3` CLI has no vec0 module and CLAUDE.md forbids VACUUMing through it.
- **10 of 34 project briefs are stale**, now including one for `star` that has never existed.
  `/build-knowledge` then `npm run knowledge:push`.
- **Embedding merges moved 56 → 57** after the new sessions. One unread merge:
  `npm run graph:build -- --report-merges` (or `npm run lab:kg-merges`).
- **The atlas cluster containing Star kept an older label.** Cluster 1 is named "Claude Code
  Plugins" and its largest member is now Star (25 cards); the ≥ 90 % Jaccard rule kept the name
  because the membership barely changed. `npm run atlas -- --relabel` would re-ask.
- The two table consequences Kam may want to overrule (`nvidia.example/gpu`, session #654's title)
  are unchanged and still open in the tracker.

## Resumption Context

The roadmap is **complete** (3/3). `/archive-roadmap` retires `.planning/hostname-redaction/` into
`.planning/archive/` when the planning tree should be cleaned up.

Key files if picking this thread up again:
- `docs/lab/README.md` § *The arc* → *Re-measured 2026-09-20* — the fusion result and its rule
- `src/lib/search.ts` — `RRF_K`, `DEFAULT_WEIGHTS`, and why they are what they are
- `eval/results/2026-09-20-star-indexed.json` (settled corpus, old fusion) and
  `2026-09-20-rrf10-w13.json` (what ships)
- `.planning/embeddings-graph-lora/TRACKER.md` — both ⏸ items are now closed

Suggested opening prompt for whatever comes next:
> "The hostname-redaction roadmap is done and fusion now ships at RRF k = 10 / weights 1:3. The
> open items are a VACUUM that needs a vec0-aware connection, 10 stale project briefs
> (`/build-knowledge` + `npm run knowledge:push`), and one unread entity-resolution merge
> (`npm run graph:build -- --report-merges`). Pick one."
