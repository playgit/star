# Kickoff prompt — purge people's names from Star's queryable data

> Paste the section below into a fresh Claude session in `~/_PRJ/star`. Everything above the rule
> is context for whoever is reading this file; everything below it is the prompt.

---

Star must not hold any individual's name in data that can be queried, searched, embedded or
answered from by the copilot, with one exception: me, Kam. Colleagues, clients, stakeholders,
facilitators, reviewers and Mattermost users are all private. Today they get through. For example,
"<Name>" appears in 7 sessions and 10 search chunks, and "<XX>" in 12 sessions. `/build-knowledge`
briefs then repeat them ("<Name>'s play-through", "<XX>'s trimmed Case A").

This is the hostname-redaction job again, for people. Build it the same way: a rule in the write
path, a sweep of what is already stored, and a guard so the next ingest can't put names back. It
has to be **exhaustive**. Names are not pattern-shaped the way hostnames are, so "exhaustive" has
to come from a discovery survey plus a list I approve, not from a regex.

**Plan this properly before writing anything.** Start in plan mode and read
`.planning/hostname-redaction/` (PLAN, TRACKER, prompts) and `docs/lab/10-redaction.md` first,
because this should reuse that design. Settle the decisions below with me, then scaffold it with
`/roadmap` (slug `name-redaction`). Do not edit any data until I have approved the name list and
the replacement wording. This is a lossy, one-way change to 1,100+ session records.

## What already exists (verify, don't re-derive)

- `src/lib/redact.ts`: `redactText` (emails → hosts → IPs), `findLeaks`, idempotent and pure. It is
  applied at four seams: three in `scripts/ingest.ts` and one in `scripts/knowledge-sync.ts`.
  `npm run redact:check` is a hard gate before `push:db` in `scripts/sync-data.sh`, and
  `redact:report` / `--sweep` / `--stale-enriched` / `--changed-sessions` are the instruments.
- `src/lib/kg/norm.ts` already drops Person-shaped data during graph extraction: `ENTITY_TYPES` has
  no Person type, `hasPersonalData`, and `people` built from `gitAuthors` local-parts. That is a
  filter on the graph only, and it only knows my own identities.
- The `.md` session sources on disk keep their real text. Only the DB is redacted. Keep that
  contract.

## The work

1. **Discovery survey (read-only, report to me).** Find every candidate personal name across all
   text columns (`sessions.*`, `projects.*` including the enrich-owned columns, `knowledge`,
   `chunks`, `kg_raw`, `kg_nodes`/aliases, `atlas_clusters` names) and the on-disk sources. Use
   several independent nets and report which net caught each candidate:
   - capitalised tokens in person-shaped contexts ("X's", "with X", "asked X", "X said", "per X",
     "X to review", "sent to X", "X approved", "@x");
   - diarization and speaker labels, Mattermost usernames, git author names in `--git-sessions`
     data, and email local parts the email rule currently keeps;
   - initials and short handles such as "<XX>";
   - a first-name dictionary pass (any common given name, ignoring case) to catch what context
     misses;
   - an LLM pass on Wanda over each session asking only "list any individual people named",
     treated as a net and never as the rule.

   Present one table of candidate → occurrences → sample sentences → proposed classification:
   **real person** (redact), **Kam** (keep: all spellings, including "Kam Star", "kstar" and
   "kamstar"), **fictional persona** (e.g. game or demo characters in Capacity Crunch and
   Astrolabe), **public figure or author** cited as a source, or **not a person** (products,
   companies, model names such as "Parakeet", "Otter", "Wanda", "Marvin", "YODA"). I decide every
   ambiguous row, and I especially want to decide on fictional personas and public figures
   explicitly.
2. **The rule.** Keep an approved list in config (`config/redact-people.json` or a `people` block
   in `config/portfolio.json`). Each entry is a name plus its variants and nicknames, plus a
   role-based replacement ("the programme lead", "a facilitator", "a reviewer"), falling back to
   "a colleague". Handle possessives and grammar ("<Name>'s" → "the facilitator's"), word
   boundaries, case, and names inside identifiers or paths. Add it to `redactText` as a fourth
   stage, keep it idempotent, and give it a pure lab script like `lab:redact` that covers the
   false-positive cases (a name that is also a word, such as "Will", "Mark" or "May").
3. **Every write seam.** Apply the rule wherever `redactText` already runs, and check for any seam
   the hostname work didn't need. `enrich.ts` output, `extract-graph.ts` input, atlas cluster
   labels and the knowledge-sync path must never receive or emit a listed name.
4. **Guard.** Extend `findLeaks` and `redact:check` so any listed name fails the pre-push gate.
   Add an unclassified-candidate count, like hostnames' `unclassified=<n>`, so a new name in a
   future session is surfaced instead of silently shipped. Decide with me whether an unclassified
   candidate blocks the push or only warns.
5. **Backfill the DB, completely.** Measure `--changed-sessions` **before** the sweep, because it
   drives the re-extraction. Then:
   - `npm run ingest` as the sweep, `--sweep --apply` for rows with no source, and
     `--stale-enriched --apply` then `enrich` for enrich-owned columns;
   - `knowledge:sync`, then `embed` (hash-reconciled, so changed chunks re-embed and their old
     vectors go), and confirm `chunks_fts` holds no stale text (contentless FTS5: rebuild via
     `'delete-all'` if needed);
   - `graph:extract -- --force --sessions "<ids>"` for affected sessions, because a `kg_raw` quote
     must stay verbatim and must never be patched, then `graph:build` (review `--report-merges`);
   - `atlas --relabel` if any cluster name holds a name;
   - check `data/kg-embed-cache.sqlite`, `kg-resolution.json`, `eval/.cache`, and `lab/lora/data`
     (`gen-cache.jsonl`, the built splits) for names, and regenerate or purge them.
6. **Prove it's gone from every surface I can reach.** Show a zero-hit result for every listed name
   and variant across each table, including the vec-indexed chunk text. Then run a live check
   against the running dev server with `STAR_RETRIEVE_API=1`: `/search` in keyword, semantic and
   hybrid modes, `npm run search`, the copilot asked directly ("who is <Name>?", "who reviewed Case
   A?"), `get_project_brief`, `search_knowledge`, the graph tools and `/graph`. Then `push:db`,
   and confirm on the devserver container that the shipped DB is clean and that `push-db.sh`
   leaves no older unredacted snapshot behind on the box.
7. **Eval stays honest.** Run `npm run eval` before and after, under a rule fixed before
   measuring, as hostname-redaction S3 did. If any `eval/questions.jsonl` question or expectation
   names a person, bring it to me. Don't edit it yourself.
8. **The `/build-knowledge` rule.** Edit `.claude/skills/build-knowledge/SKILL.md`: never name
   individuals other than Kam, and refer to people by role. Make it a self-check step before
   `knowledge:sync` (grep the generated docs against the approved list plus the candidate
   detector). Then scrub the existing `knowledge/**/*.md`. These files are checked in, so unlike
   session sources they get rewritten, not just redacted in the DB. Mention in the skill that the
   write-path rule is the backstop, not the primary control.
9. **Document.** Add a lab note (`docs/lab/11-name-redaction.md`), CLAUDE.md gotchas (the list,
   the guard, "a new name in a session is `unclassified` until approved"), and a README line.

## Decisions to take in : 

- Replacement style: role-based per person, or one uniform "a colleague" 
answer : try and use a role-based person then fall back to colleague
- Fictional personas and public figures: keep or redact?
answer : redact
- Does an unclassified new candidate block `push:db`, or only warn?
answer : warns
- Is the git history of `knowledge/` (which already contains names) in scope for a rewrite, or is going forward enough?
answer : we need knowledge to be clean
- Whether session `.md` sources on disk stay untouched (the default, matching hostnames).
answer : these need to be clean too. 
