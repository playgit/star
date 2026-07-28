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

## 1. Staleness scan

For each non-fork project with `session_count >= 5`, compare `projects.last_session` against
the `sessions_through` frontmatter of `knowledge/projects/<slug>.md`. A brief is stale when the
file is missing or `last_session > sessions_through`. One query gets the worklist:

```bash
node -e '
const db = require("better-sqlite3")("data/star.db", {readonly:true});
console.log(JSON.stringify(db.prepare("SELECT slug, name, last_session, session_count FROM projects WHERE is_fork=0 AND session_count>=5 ORDER BY session_count DESC").all(), null, 1));'
```

Report the counts (fresh / stale / missing) before generating. Only regenerate stale/missing
briefs unless the user asked for `--force`.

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

## 6. Sync and report

```bash
npm run knowledge:sync
```

Then report: docs written/updated/skipped and the sync summary. Remind the user to review
`git diff knowledge/` and then run `npm run push:db` to ship (plus `npm run deploy` only if
code also changed).
