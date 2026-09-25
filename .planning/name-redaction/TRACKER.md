# Name Redaction — Tracker

> The last action of every session is to (1) confirm its verification gate passed, (2) update the row below, and (3) surface the next session's kickoff prompt. If a gate fails, mark the row ⛔, record the blocker here, and **stop** — do not start the next session. If you need a decision the plan doesn't settle and cannot ask for it, mark the row ⛔ with `Needs decision: <question — options>` and **stop**.

- **Plan:** `PLAN.md` (authoritative).
- **Original brief:** `PROMPT.md`. It is kept as the record of the ask, with its example names replaced
  by placeholders. PLAN.md supersedes it; see PLAN §3.
- **Prompts:** `prompts/session-N.md`.
- **Session logs:** the shared `.planning/sessions/`, with `**Roadmap:** .planning/name-redaction`.

**Name hygiene (PLAN §4):**
- No real name goes in this file, any session log or any commit message; use placeholders and counts.
- Names live only in the gitignored `data/people-survey/` and `config/redact-people.local.json`.

## Status board

| # | Session | Status | Key artifacts | Verification | Notes |
|---|---|---|---|---|---|
| 1 | Discovery survey | ✅ | `scripts/people-survey.ts`, `.gitignore`, `data/people-survey/report.md` (local), draft list (local) | tsc+lint clean; net 5 1,238/1,238 sessions; star.db md5 unchanged; gate 1 approved 2026-09-25 | List: 51 people, 11 personas, 3 public, 10 handles, 13 keep, 1,722 notPerson (incl. 42 exempt cited authors and the eponyms). No identifier rulings needed. Rewrite scope `knowledge/**` only |
| 2 | The engine, the lab and the wording report | ✅ | `src/lib/redact-people.ts`, `scripts/lib/redactor.ts`, `scripts/lib/people-report.ts`, `lab:redact-people`, `scripts/redact.ts`, `scripts/push-db.sh`, `data/people-survey/wording-report.md` (local) | lab:redact-people 108/108, lab:redact 125/125, lab:kg-norm 49/49; tsc+lint clean; redact:check exit 0 (as before); star.db md5 unchanged; push-db guard blocks an injected hostname; hygiene 0; gate 2 approved 2026-09-25 | Wording approved as is. List amended: p13 +nickname, p15 +surname, p22/p51 +lowercase handle, notPerson +2. `people_leaks=427`, `people_unclassified=0` |
| 3 | Seams, backfill, guard, push | ✅ | seams in `ingest`/`knowledge-sync`/`enrich`/`atlas`/`extract-graph`/`norm`, `peopleRuleOrExit`, guard (`TARGETS` + `IDENT_ALLOWLIST`, FTS probe, sweep→FTS rebuild), `sync-data.sh`, `push-db.sh`, `kg-overrides.json` (60 role bans), `eval/results/2026-09-25-pre-names.json` | tsc+lint clean; lab:redact 125/125, lab:redact-people 108/108, lab:kg-norm 61/61; guard tests 19/19 on scratch copies; `leaks=0`, `people_leaks=0`, `people_unclassified=4`; check exit 0; byte-grep 0 (5+-char names, see PLAN §3); ingest idempotent; `pending=0`; 14/14 graph self-checks, nodes +0.31%, edges +0.28%, 0 role nodes; push:db exit 0 | Backfill ~26 min, 20 of it graph:extract (80 sessions). New sessions kept landing during the run; Kam said not to chase them |
| 4 | Knowledge at source, skills and the `/wrapup` release | ✅ | `knowledge/**`, build-knowledge skill, planning 1.7.0, `.dockerignore`, `CLAUDE.md` | `--people-files` over knowledge/, help_content/ and the hostname PLAN: 0 listed, 0 unclassified; knowledge:push exit 0 (guard on its snapshot); redact:check exit 0; tsc+lint clean; cc-star-skills validate passes, `planning--v1.7.0` and `main` = `b3729b1` on `origin` and `GITLAB` | Only 2 lines in 1 brief still named people; the knowledge-sync seam had already written the same wording to the DB (embed: nothing to do) |
| 5 | History rewrite | ✅ | rewritten history (66 commits, 44 new SHAs, HEAD `c46f3d4`), internal remote, box clone, recreated GitHub repo | proof PASS on the rewritten clone, the box (object set identical), a fresh GitHub clone and the realigned working repo: in-scope leaks 0, out-of-scope people hits = gate 1's 3 paths exactly, 0 names in messages and paths, trees identical outside `knowledge/`, HEAD tree identical; lab:redact 125/125, lab:redact-people 108/108 on the clone's copies; internal `main` = `c46f3d4`; site 200 | Messages: full rule, trailers exempt (Kam). 10 blobs and 5 messages changed. Mirror and scratch clones deleted after all four passed |
| 6 | Proof on every surface, eval, docs | ✅ | `data/people-survey/s6/{proof,live}.md` (local), `eval/results/2026-09-25-post-names.json`, `docs/lab/11-name-redaction.md` | proof 0 everywhere (72 columns, 5 FTS tables, kg files, vec = chunks, 0 role nodes, both byte-greps 0 at 5+ chars, all short hits attributed); live 0 names in any hit or tool result; container counts = laptop (0 bar 2 declined word-guard uses); deploy exit 0; eval rule PASS; 2,463/2,463 gate-1 candidates classified; tsc+lint clean; hygiene 0 | Hybrid moved on no question; hybrid+graph MRR −0.01 [−0.03, 0.00] (1 question) |

Legend: ⬜ Not started · 🟡 In progress · ✅ Done · ⛔ Blocked

## Open items / blockers

- [x] **Human gate 1 (S1), approved by Kam 2026-09-25:**
  - Classes and roles as proposed (0 ambiguous left). Published authors cited in references are exempt
    (PLAN §3, amended); public online handles stay listed.
  - Identifier and path hits: **none**. No slug, path, key, branch, ref or `chunks.section` holds a listed
    name as a word. The substring hits are all inside other words, such as a first name inside "markdown".
  - **History-rewrite scope: `knowledge/**` only.** No commit message holds a listed name.
  - **Accepted out-of-scope hits for S5's proof:** the history of `.planning/hostname-redaction/PLAN.md`
    and `scripts/lab/redact-check.ts` (the same 2 colleagues), and `package-lock.json` (2 two-letter
    handles matching inside base64 integrity hashes, a false positive). `lab/lora/results/*` holds none.
- [x] **S4 scrubs `.planning/hostname-redaction/PLAN.md` at HEAD** (one line of example email addresses),
      because its history is out of scope. Done in S4: fictional local parts on the same domains.
- [x] **Human gate 2 (S2), approved by Kam 2026-09-25:** the wording as built (PLAN §3 "Wording (gate 2)"), plus four list
      amendments (p13 nickname, p15 surname, p22/p51 lowercase handles, 2 acronyms `notPerson`). Declined: adding the
      four people named only in one source file's un-ingested section (0 DB rows); S3's ingest seam leaves them.
- [x] **Human gate 3 (S5), 2026-09-25:** Kam said yes to the internal force-push, and again right before
      the GitHub repo was deleted and recreated.
- [x] **The `/build-knowledge` run that contains names is committed** (`119c1ce`, 2026-09-22) and on the
      internal remote, not `origin`. S5's rewrite covers it. Until S4 scrubs it: no `/build-knowledge`
      run and no `knowledge/` edits or commits. Stage explicit paths only, and never `git stash`.
      **S4 (2026-09-25):** HEAD's `knowledge/` is scrubbed and `/build-knowledge` now carries the rule and a
      self-check, so it may run again. The names remain in history until S5.
      **S5 (2026-09-25):** history rewritten; that commit is now `4a08f40`, with its names redacted.
- [x] **The box's checkout at `~/_Dev/star` may hold `119c1ce`** if a deploy pulled it. It didn't (it was at
      `42800b4`). S5 reset it to the rewritten `main` and gc'd it; its object store is identical to the proven clone's.
- [x] **Nothing is pushed to `origin` before S5.** Held. S5 recreated `origin` from the rewritten history.
- [x] **Environment for S1 and S3:** Wanda must be reachable (VPN). S3 also needs LM Studio on :1235.
- [ ] **`people_unclassified=4`, for Kam to triage** (0 at gate 2). All 4 are first seen in sessions ingested after
      gate 1 (ids 1242–1247, one new project). 1 looks like a given name (a test-account persona), 1 was classed
      `notPerson` at gate 1 but never copied into the list, and 2 are UI words. They warn only. Every one of gate 1's
      2,463 candidates is classified (S6).
- [ ] **Known, unshipped exception:** the LoRA lab's `lab/lora/data`, adapters, `export/` and the fused
      `star-copilot-4b` were built from unredacted data. Revisit before any of it is published or
      shipped; never point `COPILOT_MODEL` at the fused model.
- [ ] **After S5, these stay outside our reach (recorded, not claimed away):**
  - The internal GitHub Enterprise keeps the old SHAs (the names commit was `119c1ce`) until a site admin runs gc.
  - GH Archive and the events API keep the old commit messages. No message held a name; 5 held hostnames.
  - Every other clone of Star must re-clone. `refs/remotes/*` here and on the box already point at the new history.
  - **The commit SHAs quoted in session logs, this tracker and PLAN.md from before S5 are stale** for the 44
    rewritten commits (#23 onwards; the first 22 keep theirs). filter-repo rewrote SHAs quoted in *messages*, but
    not in files. The old → new map is in gitignored `data/people-survey/s5/commit-map.txt`. The key ones:
    `72bc974`→`9a7834e`, `b5371f5`→`839eefa`, `57b4f17`→`9761094`, `119c1ce`→`4a08f40`, `f53da0f`→`c46f3d4`.
- [x] **Box leftovers from S5:** `~/star-objects.txt` (object ids) and an empty `~/star-local.patch` in the box's
      home directory. Removed in S6.
- [x] **The hostname roadmap's owed VACUUM** (`.planning/hostname-redaction/TRACKER.md`) is closed by S3's
      VACUUM (freelist 0). Ticked there on 2026-09-25.

## Session log

### Session 1 — Discovery survey (2026-09-25) ✅

- **Landed:**
  - `scripts/people-survey.ts` (`npm run people:survey`: `--no-llm`, `--limit`, `--concurrency`, `--fetch-dict`), with five nets.
  - `.gitignore` gains `config/redact-people.local.json`.
  - `CLAUDE.md`'s stale self-index gotcha fixed.
  - Local only: `data/given-names.txt` (7,174 SSA names), `data/people-survey/{report.md, candidates.json, llm-cache.jsonl, triage.json, redact-people.draft.json}` and the approved `config/redact-people.local.json`.
- **Scanned:**
  - 12 tables and 72 string columns (47 of them identifier columns).
  - 1,171 on-disk sources, all ingested.
  - 639 blobs, 69 commits (7 unreachable) and 330 paths in git history.
- **Net 5:** 2,051 LLM documents (every session, project, markdown blob in history and commit message), 0 failures, about 37 min on Wanda.
- **Candidates:** 2,383.
- **Deviations from PLAN:**
  - Net 5 covered projects, markdown blobs and commits as well as sessions, and asked for kind, role and quote beside each name.
  - ssa.gov served the official zip once the request carried a User-Agent, so the mirror fallback went unused.
  - Six handle-only entries have an empty `names` (handles are case-sensitive; putting them in `names` would match case-insensitively).
  - One of the 4 public handles Kam saw at the gate turned out to be an author's docs domain in reference links, so it is exempt as a citation. 3 remain listed.
- **For S2:**
  - Two-letter uppercase handles match inside base64. The lab needs such a case, and the guard must not scan lockfiles as prose.
  - A lowercase two-letter handle was dropped because it would hit locale codes; the email stage already covers that address.
  - Word boundaries are essential: several listed first names are substrings of common words.

### Session 2 — The engine, the lab and the wording report (2026-09-25) ✅

- **Landed:**
  - `src/lib/redact-people.ts`:
    - `compilePeople` refuses bad entries: a role or slug holding a listed spelling, overlaps, `keep` collisions, malformed entries, duplicate ids. Its errors print ids only.
    - `scanPeople`, `redactPeople`, `findPeopleLeaks`, `findDeclined` and the warn-only `findPersonCandidates`.
  - `src/lib/redact.ts`:
    - `RedactOptions.people`, stage 4, per-person leaks in `findLeaks`, and `redactSpans`.
    - Without `people` the output is byte-identical: `lab:redact` 125/125.
  - `scripts/lib/redactor.ts` loads lazily. It throws `PeopleListMissingError`, which names the file and says how to restore it.
  - `scripts/lib/people-report.ts`, and `scripts/redact.ts` gained:
    - the people section on stdout (ids and counts only)
    - `--wording FILE` (writes only under `data/people-survey/`)
    - the role-collision list
    - `people_leaks=` and `people_unclassified=` after `leaks=` and `unclassified=`
    - `--people-files` (stage 4 on raw text, lockfiles skipped, exit 1 on a listed hit)
  - `scripts/push-db.sh` runs `redact:check` on its snapshot and honours `STAR_DB_PATH`.
  - `lab:redact-people` (108 cases, fictional names only).
  - Three fixtures in `redact-check.ts` made fictional.
- **Dry run:**
  - `people_leaks=427` over 364 changed texts.
  - After redaction: 0 idempotence failures, 0 leaks left, 0 broken `sessions.changes` JSON.
  - 51 role collisions. 3 declined word-names, all a playing card.
  - `people_unclassified=0`.
- **Gate:**
  - `redact:check` exits 0, as before S2.
  - `star.db` md5 is unchanged and `knowledge/` has no diff.
  - On scratch copies with stubbed `ssh` and `rsync`: an injected hostname made `push-db` exit 1 with nothing shipped, and a clean copy went through to the stubs.
  - `npm run sync`'s step-1 lines parse as before (+~4 s).
- **Deviations from PLAN (recorded in §3 and §6):**
  - A third fixture in `redact-check.ts` held a listed name inside an email address, so it was scrubbed too.
  - The grammar goes beyond §2's sketch: first and later mentions, "another", collapsed lists, determiners, and the Name/Title slash.
  - The detector was tightened for precision (66 → 4 noise candidates before triage).
  - `push-db.sh` honours `STAR_DB_PATH` so the guard could be tested without shipping.
  - The report added a "first name + unlisted capitalised word" section, which found the source-only names Kam declined.
- **For S3:**
  - The list's `_comment` and `data/people-survey/triage.json` note the gate-2 amendments.
  - A pre-gate-2 copy is at `data/people-survey/redact-people.pre-gate2.json`.
  - `--people-files` reports names inside emails in files about to be committed. The DB path leaves those to stage 1 (`[email]`).

### Session 3 — Seams, backfill, guard, push (2026-09-25) ✅

- **Environment:** Wanda answered 200. The LM Studio server was stopped, so it was started on :1235
  (`lms server start --port 1235`, as `sync-data.sh` does). The model was loaded for enrich and unloaded afterwards.
- **Snapshot** `data/people-survey/pre-backfill.db` (1,238 sessions): 9,852 nodes, 23,768 edges, max degree 1,096.
  The baseline eval `eval/results/2026-09-25-pre-names.json` ran on it, offline.
- **Seams**, all through `scripts/lib/redactor.ts`:
  - The new `peopleRuleOrExit()` is called by every writer **before `getDb()`**, so a missing list touches nothing.
  - ingest ×3, plus `branch` in `redactParsed` and on the git path.
  - `knowledge-sync`.
  - enrich: outputs are redacted, then clipped.
  - atlas: prompt in, label and description out.
  - extract-graph: every prompt field and the quote source are redacted before clipping; the rule goes to the validator.
  - `norm.ts`: `hasPersonalData(s, people?)` and `ValidationContext.peopleRule`. `dropped[]` is now redacted, then clipped.
  - `lab:kg-norm`: 49 → 61 cases, fictional names.
- **Guard** (`scripts/redact.ts`):
  - `TARGETS` gains the atlas columns, `branch` and 16 identifier columns. The other 31 are `IDENT_ALLOWLIST`, and
    `--check` fails on an unplaced text column.
  - A per-name FTS5 MATCH probe covers all 5 FTS tables, `kg_nodes_fts` included.
  - The sweep covers `branch` and rebuilds the three FTS tables it can stale.
  - `--changed-sessions` (now including `kg_raw` leaks) and `--stale-enriched` use the people rule. A listed name is
    printed as its id.
  - Every DB mode needs the list. `push-db.sh` refuses up front without it.
  - `sync-data.sh` step 1 WARNs on `people_leaks` and on `people_unclassified` (with triage steps) and still pushes.
- **`kg-overrides.json`:** 60 role forms banned (bare, "another", plural; `normName` strips articles). 0 existing nodes
  matched.
- **Re-extract list:** 80 sessions, all from session text, 0 `kg_raw`-only.
- **Backfill timings:**
  - ingest 1 s; sweep 1 s (1 knowledge row); stale-enriched 2 s (0 rows)
  - enrich 122 s (6 new sessions + 1 project)
  - knowledge:sync 0 s; embed 6 s (152 chunks); atlas --relabel 15 s (13 clusters)
  - graph:extract 20.4 min (80 sessions, 0 failed; privacy drops 3 relations, 2 entities), then 72 s for 5 new sessions
  - graph:build 116 s from an empty embed cache (8,524 texts)
  - VACUUM 246 → 0 free pages
- **Merges:** 61 embedding merges, as before. 3 are new and all read as correct. The 3 gone are near-threshold
  re-embedding flips. No splits were added.
- **Final graph:** 9,883 nodes (+0.31%), 23,834 edges (+0.28%), max degree 1,106 on the same node, 0 role-string
  nodes. Sessions went 1,238 → 1,244 as new work landed.
- **Guard tests** (scratch copies, stubbed ssh/rsync), 19/19:
  - An injected name fails the check and push-db (the stubs were never called), and no output holds the name.
  - A stale-FTS-only name fails the probe, and `rebuildFts` clears it.
  - An unlisted name raises `people_unclassified` 3 → 5 while the check stays 0.
  - With the list renamed: ingest, check, push-db, knowledge:sync, enrich, atlas and graph:extract each exit 1 naming
    the file, and the DB is byte-identical.
- **Deviations** (PLAN §3):
  - The byte-grep is word-bounded, and passes at 0 for names of 5+ characters. The remaining short-name hits are
    all attributed to vec0 blocks, FTS segment fragments, index pages or page-split word fragments.
  - The FTS probe checks a hit against its source row.
  - `--changed-sessions` includes `kg_raw`.
  - The session count moved during the run, because Kam is working in parallel. The late `runsheet` session went
    through enrich, embed, extract and build, but atlas was not re-run for it.

### Session 4 — Knowledge at source, skills and the `/wrapup` release (2026-09-25) ✅

- **Knowledge:** `--people-files knowledge/` found only 2 listed names (p02, p61), both on 2 lines of one
  brief's "Open threads". They were rewritten by hand to the approved roles. The rest of HEAD's
  `knowledge/` (from `119c1ce`) is kept as is.
  - `knowledge:sync` synced 46 docs, and `embed` had nothing to do: the knowledge-sync seam had already
    stored the same wording.
  - `push-db.sh`'s guard passed on its snapshot and the DB shipped.
- **The hostname PLAN at HEAD:** line 170's two colleague addresses now have fictional local parts on
  the same domains. The first fictional pick was itself a listed name, and the check caught it.
- **`/build-knowledge`:** the no-names rule and the backstop note sit under "Ordering". Step 6 became
  "Self-check, sync and report" (the `--people-files` check must pass before `knowledge:sync`), and the
  `knowledge:push` comment is fixed.
- **cc-star-skills `b3729b1`:** `/wrapup` has the rule under `## Rules`, covering the summary and the
  commit message, and a note beside the template. Section names are unchanged. Planning is 1.7.0. The
  plugin validates and is tagged `planning--v1.7.0`. `main` and the tag are on `origin` and `GITLAB`.
- **`.dockerignore`** gains `knowledge` and `docs`. `help_content/` is unaffected.
- **`CLAUDE.md`:**
  - commands: `--people-files`, `lab:redact-people`, `people:survey`
  - the architecture paragraph on name redaction
  - gotchas: no names in anything checked in; the local list and its hard error, with the dictionary;
    `people_leaks` blocks and `people_unclassified` warns; `push-db.sh` guards; VACUUM via better-sqlite3
  - never point `COPILOT_MODEL` at the fused model
- **Diff read:** the two rewritten bullets read naturally ("a tester's play-through…", "A stakeholder's
  trimmed Case A…"). `git diff --stat -- knowledge/` shows only that brief.
- **Deviations:** none from the Do list. `help_content/` needed nothing (as S1 found). Tagging needs a
  clean tree, so the release order was commit → tag → push rather than validate → tag → commit.
- **Runtime:** opus / high (interactive).

### Session 5 — History rewrite (2026-09-25) ✅

- **Preconditions:** the tree was clean, with no stash and no tags.
  - Old `main` was `f53da0f` (66 commits). The internal remote was at `119c1ce`, `origin` at `1569893`, and the box at `42800b4`.
  - The box had 0 local changes, no TLS compose edit, and stale `ORIG_HEAD`/`FETCH_HEAD`.
- **Rewrite** (on a `--no-local` clone):
  - A tsx helper precomputed the rule for 93 in-scope blobs. 10 changed: 2 person hits and 12 hostname hits.
    HEAD's 46 `knowledge/` blobs were already clean.
  - 0 paths needed renaming.
  - Messages: the full rule would have changed 63 of 66, all through the `Co-Authored-By` trailer's vendor
    domain. **Kam chose the full rule with trailers exempt:** 5 messages changed (hostnames only), with 0 names.
  - `git filter-repo --prune-empty never --prune-degenerate never` with Python callbacks that look up the
    precomputed maps. 10 blob swaps and 5 message swaps were applied, and 66 commits kept.
  - The first 22 commits keep their SHAs.
- **Proof** (`data/people-survey/s5/proof.ts`, local), over every object in the store:
  - 0 unreachable objects.
  - In-scope leaks (people + hosts) 0. Stage 4 alone on the raw text: 0.
  - Out-of-scope people hits sit at exactly gate 1's 3 accepted paths.
  - 0 names in messages. 0 messages the rule would still change. 0 names in 282 paths.
  - Commit by commit: identical parents, authors, committers and dates, and identical trees outside `knowledge/`.
    Messages differ only as the rule and filter-repo's SHA remap predict.
  - HEAD's tree is byte-identical to the old HEAD's.
  - The control run on the old mirror fails 5 checks, so the instrument discriminates.
  - Labs: 125/125 and 108/108 on the clone's copies.
- **Internal remote:** `gh` has no login on the GHE host, so protection could not be read (401). The
  `--force-with-lease=main:119c1ce` push was accepted (forced update), and `main` is now `c46f3d4`.
- **Box:** the auto-mode classifier blocked the ssh write until Kam allowed it.
  - Steps: an empty patch saved, fetch, `reset --hard origin/main`, `ORIG_HEAD`/`FETCH_HEAD` removed, reflog
    expired, gc.
  - Its 1,249-object store equals the proven clone's. 0 loose objects, and the site answers 200.
  - The container was not rebuilt (that is S6's deploy). `.dockerignore` is the only build file that differs.
- **GitHub:**
  - Kam granted `delete_repo`. The repo was deleted and recreated public with the recorded settings: empty
    description, homepage and topics; issues, projects and wiki on; discussions off.
  - `main` was pushed over HTTPS (no GitHub SSH key here).
  - A fresh clone passes the full proof, with an identical object set.
- **Working repo:** reset to the rewritten `main`, and all three remotes fetched (`refs/remotes/*` = `c46f3d4`).
  `ORIG_HEAD`/`FETCH_HEAD` removed, reflog expired, gc. The proof passes, with an identical object set.
- **Deleted** after all four passed: the mirror, the rewrite clone and the GitHub scratch clone. The old → new
  SHA map is kept in gitignored `data/people-survey/s5/commit-map.txt`.
- **Deviations** (PLAN §3 amended):
  - Trailers are exempt from the message rule.
  - `--prune-empty never`.
  - The proof's stage-4-alone and SHA-remap refinements.
  - Box and GitHub proven by object-set identity with the proven clone rather than a names-on-stdin grep.
  - The 🟡 mark was never written, because a tracked edit would have broken the clean-tree precondition and been
    lost in the reset. The row went straight to ✅ in this commit.
- **Runtime:** opus / max (interactive).

### Session 6 — Proof on every surface, eval, docs (2026-09-25) ✅

- **Zero-hit proof** (`data/people-survey/s6/proof.ts`, local; names only in `proof.md`):
  - Listed-name and hostname leaks were 0 across 72 text columns of every table, with 0 strict literal hits.
  - Plain-name MATCH hits were 0 in all 5 FTS5 tables.
  - `kg-resolution.json` (18,286 strings) and `kg-embed-cache.sqlite` (8,534 rows) held 0.
  - `vec_chunks` = `chunks` = 6,461.
  - The graph has 9,883 nodes and 23,834 edges, 0 role-string nodes, and a max degree of 1,106 on the same node as
    S3. The freelist is 0.
  - **Byte-grep** (word-bounded, S3's instrument): names of 5+ characters 0. The 1,507 short-name hits split into
    vec0 1,443, FTS segments 46, index pages 15, and 3 `sessions`-page fragments of longer live words (checked against
    the rows). The kg cache's 1,835 short hits: 1,831 inside float BLOBs and 0 in text.
- **Stray copies deleted:**
  - `.next/standalone/data/star.db`
  - `pre-backfill.db`, after the eval
  - 6 scratch DB copies from S3's guard tests and rehearsal, plus S2's empty sidecars, all in temp scratchpads
  - The repo now holds only `data/star.db` and the kg cache.
- **Live checks** (dev server with `STAR_RETRIEVE_API=1`; it landed on :3000 today). Each surface was probed with all
  79 spellings (names and handles), and each response was judged with the query's own echoes removed:
  - `/search` and `/api/retrieve` in keyword, semantic and hybrid modes, and `/graph?q=`
  - `npm run search` in the same three modes
  - in-process `search_sessions`, `search_knowledge`, `search_projects`, `search_help`, `get_project_brief`,
    `graph_neighbours`, `entity_timeline` and `graph_path`
  - every project's brief
  - 7 pages with no query
  - 13 copilot conversations over HTTP (10 "who is …?", 3 "who reviewed …?"): 67 tool results.

  No listed name appears in any hit or tool result. 4 flags were attributed, none a name: an RSC chunk split
  "evenodd", the CLI truncated "events", the brief tool echoed its slug argument (run 1), and one answer repeated its
  own question's first name.
- **Box:**
  - `docker builder prune -af` freed 55.24 GB, then `npm run deploy` exited 0. Box HEAD is `0ed0112`, and the site
    returns 200.
  - The image holds no `knowledge/` or `docs/`.
  - In-container better-sqlite3 counts (names on stdin) match the laptop exactly: 72 columns, 277,647 values, 1,244
    sessions. Everything is 0 except 2 uses of a word-guarded name as a playing card's face, which the approved
    wordGuard declines.
  - The box's `star.db` byte-grep: 5+ characters 0, and the same attribution as the laptop.
  - No `star.db.new`. S5's two home-directory files were removed.
- **Eval** (`--label post-names --compare 2026-09-25-pre-names.json`, same question sha):
  - **PASS.** hybrid: every interval [0, 0], and no question moved.
  - hybrid+graph: MRR −0.011 [−0.033, 0.000] from q36 (1 → 0.5). Neither of q36's leading items was re-extracted.
  - 6 sessions were ingested since the baseline (1,238 → 1,244).
- **Candidates:** gate 1's 2,463 are all classified. `people_unclassified=4` are all post-gate-1 (open item).
- **Docs:**
  - `docs/lab/11-name-redaction.md`: six sections, fictional names only.
  - `docs/lab/README.md`: row 11 (row 10's stray blank line fixed), a Re-measured section, a row in The bill, and 6
    glossary terms.
  - `CLAUDE.md`: the history rewrite and a new name's fix path; the LoRA exception.
  - `README.md`: the notes table and pipeline item 6.
- **Deviations:**
  - Deploy needs a clean tree, so the 🟡 row was reverted with `git checkout` and the untracked eval file moved aside
    and back (no stash).
  - The gitignored local proof scripts (and S5's `prepare.ts`) carry `/* eslint-disable */`, because ESLint also
    lints `data/`.
  - The dev server was on :3000, not :3001.
- **Runtime:** opus / high (interactive).
