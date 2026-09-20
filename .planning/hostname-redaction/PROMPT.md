# Kickoff prompt — purge hostnames from Star's queryable data

> Paste the section below into a fresh Claude session in `~/_PRJ/star`. Everything above the rule
> is context for whoever is reading this file; everything below it is the prompt.

---

Star must not hold hostnames in any data that can be queried — the same way it holds no Person
entities. Internal infrastructure names (`kampoc.gsq.internal`, `wanda-gpu-2.lat.internal.ru.com`,
`git.internal.ru.com`, `rise.pluto.internal`), my own domains (`transmeet.kamstar.net`,
`kamstar.net`) and client/company domains (`tm.expertsplus.ai`, `chat.corp-apps.com`,
`join.corp-it.net`, `techcorpapps.com`) are private. I want them out of the database, out of the
embeddings, out of the knowledge graph — and I want a guard so the next ingest can't put them back.

**Plan this properly before writing anything.** Start in plan mode, settle the decisions listed
below with me, and if it turns out to be more than one session's work, scaffold it with `/roadmap`.
Do not start editing data until I've approved the redaction rules — this is a lossy, one-way
transformation of 750+ session records and the false-positive risk is the whole problem.

## What has already been established (verified 2026-09-20 — don't re-derive)

A survey of every text-bearing table, using a deliberately broad dotted-name regex, found:

| Table | Rows affected | Note |
|---|---|---|
| `sessions` (title, summary, decisions, remaining_work, resumption, changes) | **752 / 1,128** | |
| `projects` (name, description, tagline, overview, readme_excerpt) | 10 / 114 | |
| `knowledge` | 14 / 44 | these are hand-written `knowledge/**/*.md`, checked into git |
| `chunks` | **1,440 / 5,825** | every one is an embedded vector, so they re-embed |
| `kg_nodes` | 215 / 8,982 | |
| `kg_raw` | 281 / 1,128 | the stored extractions, including verbatim **quotes** |

1,623 distinct candidate strings. The most frequent: `wanda-gpu-2.lat.internal.ru.com` (174),
`tm.expertsplus.ai` (165), `kampoc.gsq.internal` (116), `transmeet.kamstar.net` (81),
`corp-it.net` (47), `corp-apps.com` (41), `kamstar.net` (34).

**The central problem is false positives.** A generic "dotted name" regex also matches, in this
corpus: `llama.cpp` (100), `window.confirm` (46), `audioContext.destination` (39),
`chrome.storage.sync` (22), `schema.prisma` (22), `console.warn` (19), `document.execCommand` (23),
`sqlite3.connect` (21), `gx10-meet.service` (52, a systemd unit), `template.potx` (23),
`wrangler.jsonc` (23), `env.production` (25). Redacting those would corrupt technical prose. So the
rule almost certainly has to be **suffix-driven** (an explicit deny-list of domain suffixes plus
internal TLDs like `.internal`, `.ts.net`) rather than shape-driven, with a dry-run report I approve
before anything is written.

There are also genuinely public references that are probably fine to keep: `github.com` (28),
`nvidia.com` (17), `example.com` (24). Ask me; don't assume.

## Decisions I need to make before you write code

1. **Which suffixes are private.** Propose the deny-list from the survey data (I'll extend it).
   Include internal TLDs (`.internal`, `.gsq.internal`, `.pluto.internal`, `.lat.internal.ru.com`,
   `.ts.net`), my domains, and the client domains. Decide explicitly what happens to public ones.
2. **Redact or rename.** Blanket `[redacted]` destroys meaning: Wanda and the devserver are real,
   important systems in this portfolio and already deliberate `seeds` in
   `config/kg-overrides.json`. A mapping to the friendly name that already exists
   (`wanda-gpu-2.lat.internal.ru.com` → `Wanda`, `kampoc.gsq.internal` → `the devserver`) probably
   keeps the graph and the prose useful. Client domains may want a neutral placeholder instead.
   Propose a per-suffix policy.
3. **The on-disk `.md` files.** This is the architectural crux: `scripts/ingest.ts` re-reads every
   `.planning/sessions/*.md` on every run and its upsert overwrites `summary`, `decisions`, etc.
   (`ON CONFLICT … DO UPDATE SET`, verified). So a DB-only scrub is silently undone by the next
   `npm run sync`. Two options: put the redactor **in the ingest path** (the DB becomes a clean
   derived artifact, source files untouched — my default preference), or also rewrite the ~1,000
   source files across ~30 other repos (destructive, touches other projects' git history). Decide
   with me. If the guard is in the ingest path, a plain re-ingest becomes the sweep.
4. **Emails.** The same survey ground found 6 addresses in Star's own logs alone, and PLAN §1
   records 17 already-indexed sessions holding them. The graph's privacy screen drops them but
   session *text* keeps them and ships them. My "no hostnames, like no people names" reasoning
   points the same way for emails — ask me whether to fold them into the same redactor.
5. **How far out of the DB does this go.** `CLAUDE.md`, `README.md` and `docs/` are full of these
   hostnames, but they are not queryable data. `config/portfolio.json`, `.env.local`,
   `scripts/push-db.sh` and `scripts/deploy.sh` **must** keep real hostnames to function. My ask was
   about "session logs and data that can be queried", which includes `knowledge/**/*.md` (14 docs) —
   confirm the boundary with me.
6. **`kg_raw` and `PROMPT_VERSION`.** 281 stored extractions contain hostnames in entity names and
   in verbatim quotes. Bumping `PROMPT_VERSION` re-extracts every session — about 2¼ hours on Wanda.
   A migration that redacts the stored JSON in place is minutes, but it breaks the "quote is
   verbatim from the source text" invariant unless the source text is redacted identically first.
   Work out which is honest and propose it.

## Code seams that already exist (use them, don't invent parallel ones)

- **Graph-side screen**: `hasPersonalData` at `src/lib/kg/norm.ts:174` (`EMAIL_RE`,
  `USER_AT_HOST_RE`, `SECRET_RE`), applied inside `validateExtraction` step 3, which *counts but
  never stores* what it drops. A hostname rule belongs here for the extraction path.
- **Ingest seam**: `scripts/ingest.ts` calls `parseSession` at line 242 and `upsertSession.run` at
  line 321. A redaction pass between the two keeps `src/lib/parse-session.ts` **frozen**, which
  PLAN.md requires. `scripts/ingest.ts:96-98` is the existing credential/blob filter, but note it
  only guards *project descriptions*, not session text.
- **Overrides**: `config/kg-overrides.json` `ban` — already carries `transmeet.kamstar.net` as a
  stopgap from the session that raised this. Your systematic rule supersedes it; decide whether the
  entry stays.
- **Tests**: `npm run lab:kg-norm` is the pure test harness for the screen (37 cases today). New
  redaction rules should land with cases there.

## Pipeline consequences to plan for

A redaction changes stored text, so the derived layers follow, in this order:
`ingest` (or the migration) → `embed` (the ~1,440 changed chunks re-embed automatically via the
`text_hash` reconcile, ~1 min on Wanda) → `atlas` (rebuilt from scratch, regions will move) →
graph (`kg_raw` decision above, then `graph:build`) → `push:db`. The enriched columns
(`headline`, `value_bullets`, `tagline`, `overview`) are **owned by enrich and may themselves contain
hostnames** — check them; re-enriching is an LM Studio job, and they are not re-derivable from a
redacted source without it.

Also: `eval/questions.jsonl` is the retrieval yardstick and its expectations were hand-validated.
Check whether any question or expected item depends on a redacted string, and say so rather than
quietly editing it.

## Things deliberately left for you to pick up

Two items from the just-finished roadmap are **paused pending this work**, both recorded in
`.planning/embeddings-graph-lora/TRACKER.md`:

- **Indexing Star itself** was approved and is half-done: `skipEntries` still lists `star`. Star's own
  26 session logs are the densest source of internal hostnames in the whole corpus, so indexing it
  before the guard exists would import exactly what we're removing. Do it *after*.
- **The fusion measurement** (`--rrf-k 10` / `--weights 1,3`, including `hybrid+graph`) is waiting
  for a settled corpus, since redaction changes 25% of the chunks.

Read `.planning/embeddings-graph-lora/TRACKER.md` "Open items / blockers" and the session summary
`.planning/sessions/2026-09-20-*post-roadmap*.md` for the full state.
