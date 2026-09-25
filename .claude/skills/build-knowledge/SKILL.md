---
name: build-knowledge
description: Regenerate the copilot knowledge base (project briefs, portfolio overview, theme docs, FAQ) in knowledge/ from full session histories in data/star.db, then sync it into the DB. Use when new sessions have landed, when briefs are stale, or when the user says "rebuild the knowledge base" / "update the briefs".
---

# Build the copilot knowledge base

You (Claude, on the laptop, with the full DB and source trees) write the narratives that the
small on-prem copilot model can only retrieve, not synthesize. Source of truth is `knowledge/`
(markdown, git-diffable); `npm run knowledge:sync` loads it into the `knowledge` table that
ships to the devserver inside star.db via `npm run push:db`.

**Ordering**: run after `npm run ingest && npm run enrich` so the DB reflects disk. Query the
DB with `node -e` (better-sqlite3 does not load under Bun).

**Never name an individual other than Kam** — in any doc this skill writes. Refer to people by
role ("the facilitator", "a tester", "the programme lead"), falling back to "a colleague". Use
the role the source already gives; the DB text you read is redacted the same way, so the roles
are usually there to reuse. Kam stays Kam. Published authors cited as references are the one
exception. The self-check in step 6 catches a slip, and the write-path rule
(`knowledge-sync` redacts every doc on its way into the DB, and `push:db` refuses a snapshot
holding a listed name) is only the backstop: the checked-in `.md` files reach the public repo,
so they have to be clean at the source.

## 1. Staleness scan

One command gets the worklist — it applies the staleness rule (a brief is stale when the file
is missing, or `projects.last_session` is newer than the brief's `sessions_through`
frontmatter) so it does not have to be restated in two places:

```bash
npm run --silent knowledge:stale -- --json
```

Each entry carries `slug, name, last_session, session_count, sessions_through, status` where
status is `fresh` / `stale` / `missing`. Report the counts before generating. Only regenerate
`stale` and `missing` briefs unless the user asked for `--force`.

## 2. Project briefs — `knowledge/projects/<slug>.md`

Pull the FULL history for the project (not a sample): `date, title, headline, summary,
decisions, remaining_work, resumption` for every session, ordered by date, plus the project row
(`name, description, overview, tech, first_session, last_session, session_count`). Optionally
read the project's README from its source tree (`projects.root` + `projects.path`) for intent.
Never open `*.local.md` files — they contain credentials.

Frontmatter:

```yaml
---
kind: project-brief
title: <Project Name>
project: <slug>
sessions_through: <max session date included, YYYY-MM-DD>
generated: <today, YYYY-MM-DD>
---
```

Body, 300–600 words, markdown, these sections:

- **What it is** — 2-3 sentences: purpose, who/what it serves, current shape.
- **Evolution** — the arc from first to last session as a short narrative (not a session list):
  what it started as, the major turns, what it became.
- **Key decisions** — 3-5 bullets mined from the `decisions` fields, each WITH its rationale
  ("chose X over Y because Z"). Prefer decisions that shaped the architecture or direction.
- **Current state** — what works today, deployment status, maturity.
- **Open threads** — 2-4 bullets from recent `remaining_work` that are still plausibly open.

Write plain factual prose; no hype. Only state what the sessions support. Refer to the project
by name, not slug, in the body.

## 3. Portfolio overview — `knowledge/overview.md` (`kind: overview`, title "Portfolio overview")

600–900 words, regenerate whenever any brief changed. Sources: the briefs themselves plus
`SELECT` totals (session/project counts, date range, categories, top tech). Cover: what the
portfolio is, the major phases of work over time, headline numbers, the flagship projects (link
as `[Name](/projects/slug)`), what the body of work demonstrates, and current focus.

## 4. Theme docs — `knowledge/themes/<slug>.md` (`kind: theme`)

5–10 docs, 200–400 words each, regenerated with the overview. Themes are cross-project threads
that recur in the briefs — e.g. ai-assisted-development, rag-and-knowledge-systems,
speech-and-meetings, deployment-and-infra, developer-tooling. Each names the projects involved
(linked) and traces how the thread evolved across them. Pick themes from the evidence; do not
force a fixed list.

## 5. FAQ — `knowledge/faq.md` (`kind: faq`, title "Portfolio FAQ")

~15 interview-shaped Q&As, 2-4 sentence answers, each `## <question>` as its own section:
hardest problem solved, proudest work, how AI is used in the workflow, testing/quality
philosophy, typical stack, how projects get deployed, breadth vs depth, etc. Answers must be
grounded in the briefs/DB; link projects.

## 6. Self-check, sync and report

Before syncing, check what you wrote for names:

```bash
npm run redact -- --people-files knowledge/
```

It must end `0 listed name(s)`. A listed hit prints its file, line and a person id (never the
name): rewrite that sentence by role and run it again. An `unclassified candidate` is a
name-shaped word the list doesn't know yet: rewrite it by role if it is a person, and tell the
user about any that aren't, so they can triage them into the list. Then:

```bash
npm run knowledge:sync
```

Then report: docs written/updated/skipped and the sync summary.

Finally, tell the user to review `git diff knowledge/` — these are narratives about their own
work, so a human read is the point — and then ship with the sister command:

```bash
npm run knowledge:push    # = knowledge:sync && embed && push:db (push:db runs redact:check first)
```

(`npm run deploy` is only needed if app code also changed; knowledge refreshes ride along
inside star.db and never need a Docker rebuild.)
