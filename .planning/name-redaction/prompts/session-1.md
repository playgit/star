---
model: fable
effort: max
rationale: "recall is the whole job: a name no net catches ships, and the only check is Kam reading the report"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model fable` and `/effort max` (autopilot applies it automatically).

---

# Session 1 of 6 — Discovery survey (human gate 1: the list)

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/name-redaction/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 1"; `TRACKER.md` — mark row 1 🟡.
2. `PROMPT.md` in the same directory — the original ask. **PLAN.md supersedes it**; §3 lists every divergence.
3. `CLAUDE.md`. Then the code you reuse:
   - `scripts/extract-graph.ts`: how it reaches Wanda (endpoint, key, `json_schema`, thinking off); `people` is built at `:154-158`.
   - `src/lib/llm/client.ts`: `chatComplete`, `pool`, `withRetry`.
   - `scripts/redact.ts`: `scanDb`, `TARGETS` `:105-114`, and how `--report` walks the on-disk sources.
   - `src/lib/db.ts`: the schema and `loadVec`.
   - `scripts/lib/env.ts`: `loadLocalEnv`.

**Name hygiene applies from the first minute (PLAN §4).**
- Never write a real name into a committed file, this session's summary, `TRACKER.md`, a commit message or script stdout; use placeholders and counts.
- Names go only into the gitignored `data/people-survey/` and `config/redact-people.local.json`.
- `knowledge/` as committed in `119c1ce` contains names (internal remote only, not `origin`): don't edit it, don't commit to it, and don't run `/build-knowledge` (S4 scrubs it).
- Stage explicit paths only; never `git add -A`, `git commit -a` or `git stash`.

## Objective

Find every candidate personal name on every surface Star can reach, and give Kam a report and a draft list to decide from. **No data is written**: not the DB, not `knowledge/`. The report *is* the deliverable.

## Do

1. **`.gitignore`**: add `config/redact-people.local.json`. Confirm that `git check-ignore` covers it, `data/people-survey/` and `data/given-names.txt`.
2. **`scripts/people-survey.ts`** → `npm run people:survey`.
   - Flags: `--no-llm`, `--limit N`, `--concurrency N` (default 8), `--fetch-dict`.
   - Conventions: `loadLocalEnv()`, `main().catch(…)`, a read-only DB connection with `loadVec`. Reuse the LLM client, and reach Wanda the way `extract-graph.ts` does.
   - **It prints counts only.**
3. **Five nets.** Record which nets caught each candidate.
   1. **Context patterns:**
      - "X's"
      - "with / asked / per / by / sent to / thanks to X"
      - "X said / approved / to review / will / suggested"
      - "@x"
      - "Speaker: X"
      - slash- or comma-joined name lists
      - "X and I"
   2. **Speaker labels and account names:** diarization and speaker labels, Mattermost usernames, `--git-sessions` subjects and branches, and the email local-parts the email rule keeps.
   3. **Handles:** initials and short all-caps handles next to person verbs.
   4. **A given-name dictionary**, ignoring case.
      - `--fetch-dict` builds `data/given-names.txt` from the US SSA national baby-names data (public domain): the official zip, or a mirror of the same data if the zip is refused.
      - Filter it to common given names. The file header records the source, the date and the threshold.
      - Dictionary-only hits that are mostly lowercase go in a separate, collapsed report section.
   5. **Wanda `qwen3.8-27b`** over **every** session, asking only "list the individual people named".
      - Strict `json_schema`, thinking off, concurrency 8.
      - Cached and resumable in `data/people-survey/llm-cache.jsonl`, keyed by session id, the text's sha256 and a `SURVEY_PROMPT_VERSION`.
      - It is a net, never the rule.
4. **Scope:**
   - **every TEXT column of every table** in star.db, found by schema walk (skip vec0 and FTS shadow tables)
     - hits in *identifier* columns get their own section: slugs, paths, `canonical_key`, `alias_key`, `chunks.section`
   - `atlas_clusters` and `kg_*`
   - the on-disk session sources, including any not yet ingested
   - `knowledge/**`, as committed in `119c1ce`
   - `help_content/**` and `config/kg-overrides.json`
   - **every tracked file, and every blob, path and commit message in git history** (`git rev-list --all`)
   - flag the tracked `lab/lora/results/*` specifically
5. **The report:** `data/people-survey/report.md` plus `candidates.json`.
   - **One row per candidate:** occurrences per surface, the nets, 2–3 sample sentences, a proposed class and a proposed role + slug. Rank rows by evidence.
   - **Classes:** real person / **Kam** (keep) / persona / public figure or author / **eponym or term of art** (default notPerson) / not a person.
   - **Other sections:**
     - Kam's spellings, including the `gitAuthors` local-parts
     - handles
     - `wordGuard` candidates
     - identifier and path hits, each needing a rename-or-accept ruling
     - role collisions, where two people would get the same definite role in one text
     - **every tracked file and commit holding a candidate**, with a proposed history-rewrite scope. The minimum is `knowledge/**`.
6. **A draft `config/redact-people.local.json`** in PLAN §2's schema.
7. **`CLAUDE.md`**: fix the stale "Star doesn't index itself" gotcha. Star now indexes itself (`skipEntries` is `[".obsidian"]`), and its `.planning/sessions/*.md` are ingested.

## Boundaries

- No writes to `data/star.db`, and no edits to `knowledge/`, `src/`, any seam, `scripts/redact.ts`, `sync-data.sh` or `push-db.sh`.
- Don't run `ingest`, `sync`, `embed` or `enrich`. No push anywhere.

## Verification gate

- The report and `candidates.json` exist, and every row has nets, samples, a class and a role.
- **Net 5 covered every session:** the cached replies for the current text hashes equal `SELECT COUNT(*) FROM sessions`. If Wanda was unreachable, mark the row ⛔ (environment).
- `data/given-names.txt` exists with its header.
- The draft list parses. Every `people[]` entry has names, role and slug, and `keep` holds Kam's spellings.
- `git check-ignore -q` succeeds for the list, `data/people-survey/` and `data/given-names.txt`.
- `data/star.db`'s md5 is unchanged since the start, and `git diff --stat -- knowledge/` is unchanged.
- `npx tsc --noEmit && npm run lint` are clean.
- **Hygiene:** grep the staged files for the draft list's names and handles. It returns 0.
- **Human gate 1:**
  - Kam decides every ambiguous row and approves the roles.
  - He rules on each identifier and path hit.
  - He sets the history-rewrite scope.

## Finish

1. Confirm the automated lines passed, then **walk Kam through the report and stop for his decisions**. Apply them to the list file.
2. Write the session summary (`wrapup` format, `**Roadmap:** .planning/name-redaction`, counts only). Commit once:
   - the scaffold (`.planning/name-redaction/`)
   - the script, `package.json`, `.gitignore`, `CLAUDE.md`
   - the summary and the tracker

   Stage by explicit path.
3. `TRACKER.md` row 1 → ✅ **only once Kam has approved**. Record, as counts only, how many people, personas, public figures, handles and notPerson entries there are, plus the identifier rulings and the rewrite scope (paths are fine; names are not).
   - If approval is still pending, leave the row 🟡 "report produced, awaiting Kam's approval" and **stop**; do not output Session 2's prompt.
   - An unattended run always stops here.
4. Once approved, output `prompts/session-2.md` without its frontmatter, and mention `/model fable` and `/effort max`.
