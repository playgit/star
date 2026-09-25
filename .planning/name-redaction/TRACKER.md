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
| 2 | The engine, the lab and the wording report | ⬜ | `src/lib/redact-people.ts`, `scripts/lib/redactor.ts`, `lab:redact-people`, `scripts/redact.ts`, `scripts/push-db.sh` | | Ends on **human gate 2**: the wording |
| 3 | Seams, backfill, guard, push | ⬜ | seams in `ingest`/`knowledge-sync`/`enrich`/`atlas`/`extract-graph`/`norm`, guard, `sync-data.sh`, `kg-overrides.json`, `eval/results/*-pre-names.json` | | Needs LM Studio :1235 + Wanda (VPN) |
| 4 | Knowledge at source, skills and the `/wrapup` release | ⬜ | `knowledge/**`, build-knowledge skill, planning 1.7.0, `.dockerignore`, `CLAUDE.md` | | Pushes cc-star-skills to `origin` + `GITLAB` |
| 5 | History rewrite | ⬜ | rewritten history, internal remote, box clone, recreated GitHub repo | | **Interactive only**: Kam's yes per push and before the GitHub delete |
| 6 | Proof on every surface, eval, docs | ⬜ | `data/people-survey/proof.md` (local), `eval/results/*-post-names.json`, `docs/lab/11-name-redaction.md` | | Eval rule fixed in PLAN §3 |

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
- [ ] **S4 scrubs `.planning/hostname-redaction/PLAN.md` at HEAD** (one line of example email addresses),
      because its history is out of scope. It was added to S4's Do list at gate 1.
- [ ] **Human gate 2 (S2):** Kam approves the before/after wording.
- [ ] **Human gate 3 (S5):** Kam says yes to the internal force-push, then again right before the GitHub
      repo is deleted and recreated.
- [ ] **The `/build-knowledge` run that contains names is committed** (`119c1ce`, 2026-09-22) and on the
      internal remote, not `origin`. S5's rewrite covers it. Until S4 scrubs it: no `/build-knowledge`
      run and no `knowledge/` edits or commits. Stage explicit paths only, and never `git stash`.
- [ ] **The box's checkout at `~/_Dev/star` may hold `119c1ce`** if a deploy pulled it. S5 step 7 cleans it.
- [ ] **Nothing is pushed to `origin` before S5.** It was 8 commits behind local `main` on 2026-09-25.
- [ ] **Environment for S1 and S3:** Wanda must be reachable (VPN). S3 also needs LM Studio on :1235.
- [ ] **Known, unshipped exception:** the LoRA lab's `lab/lora/data`, adapters, `export/` and the fused
      `star-copilot-4b` were built from unredacted data. Revisit before any of it is published or
      shipped; never point `COPILOT_MODEL` at the fused model.
- [ ] **After S5, three things stay outside our reach:**
  - The internal GitHub Enterprise keeps old SHAs until a site admin runs gc.
  - GH Archive and the events API keep old commit messages.
  - Every other clone of Star must re-clone.
- [ ] **The hostname roadmap's owed VACUUM** (`.planning/hostname-redaction/TRACKER.md`) is closed by S3's
      VACUUM. Tick it there when S3 lands.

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
