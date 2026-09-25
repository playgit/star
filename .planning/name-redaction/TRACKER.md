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
| 1 | Discovery survey | ⬜ | `scripts/people-survey.ts`, `.gitignore`, `data/people-survey/report.md` (local), draft list (local) | | Ends on **human gate 1**: the list, identifier rulings, rewrite scope |
| 2 | The engine, the lab and the wording report | ⬜ | `src/lib/redact-people.ts`, `scripts/lib/redactor.ts`, `lab:redact-people`, `scripts/redact.ts`, `scripts/push-db.sh` | | Ends on **human gate 2**: the wording |
| 3 | Seams, backfill, guard, push | ⬜ | seams in `ingest`/`knowledge-sync`/`enrich`/`atlas`/`extract-graph`/`norm`, guard, `sync-data.sh`, `kg-overrides.json`, `eval/results/*-pre-names.json` | | Needs LM Studio :1235 + Wanda (VPN) |
| 4 | Knowledge at source, skills and the `/wrapup` release | ⬜ | `knowledge/**`, build-knowledge skill, planning 1.7.0, `.dockerignore`, `CLAUDE.md` | | Pushes cc-star-skills to `origin` + `GITLAB` |
| 5 | History rewrite | ⬜ | rewritten history, internal remote, box clone, recreated GitHub repo | | **Interactive only**: Kam's yes per push and before the GitHub delete |
| 6 | Proof on every surface, eval, docs | ⬜ | `data/people-survey/proof.md` (local), `eval/results/*-post-names.json`, `docs/lab/11-name-redaction.md` | | Eval rule fixed in PLAN §3 |

Legend: ⬜ Not started · 🟡 In progress · ✅ Done · ⛔ Blocked

## Open items / blockers

- [ ] **Human gate 1 (S1):**
  - Kam classifies every ambiguous candidate and approves the roles.
  - He rules on each identifier and path hit (rename or accept).
  - He sets the history-rewrite scope. The minimum is `knowledge/**`; candidates are the
    hostname-roadmap plan, the `redact-check.ts` fixture, `PROMPT.md`'s history, Star's own
    `.planning/sessions/*` and `lab/lora/results/*`.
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

(none yet — Session 1 is next)
