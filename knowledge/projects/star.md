---
kind: project-brief
title: Star — Portfolio Dashboard
project: star
sessions_through: 2026-09-20
generated: 2026-09-21
---

## What it is

Star is a locally built dashboard of everything worked on across `~/_Dev` and `~/_PRJ`. It
ingests each project's `/wrapup` session summaries into SQLite, has a local LLM add
value-language headlines and taglines, and serves a dark-first Next.js UI with a contribution
graph, project and session pages, hybrid search, a semantic atlas, a knowledge graph and a
tool-calling copilot. It doubles as Kam's hands-on course in retrieval, with a lab note and an
eval behind every layer.

## Evolution

Star was built in a single day in July 2026: parser, LM Studio enrichment and UI over 526
sessions from 83 projects, on SQLite with FTS5. The next weeks were deployment to the devserver
as a read-only container, UI polish, opt-in git-derived sessions for projects without logs, and
an embedded copilot, soon repointed from LM Studio to the on-prem Wanda GPU server.

In September a 15-session roadmap turned it into a course: chunking and Wanda embeddings in
sqlite-vec, hybrid BM25 + vector search with RRF and visible provenance, a hand-validated
45-question eval, a UMAP + k-means atlas, a knowledge graph extracted per session with quoted
evidence and resolved into about 9k nodes, GraphRAG-lite, and a LoRA lab. The last turn was
privacy: a requirement that no hostname reaches queryable data became a three-session redaction
project that also let Star index its own sessions.

## Key decisions

- SQLite over the PLUTO-mandated Postgres, because the DB is regenerable derived data; the
  frontend already matched PLUTO, so a later port stays confined to the data layer.
- Deterministic parsing first and the LLM only for voice, since the `/wrapup` format is ~98%
  uniform; structure comes from the parser, which makes re-runs cheap and robust to model quirks.
- Code ships by git and data by rsync to a read-only mount (`journal_mode=DELETE`), because the
  DB is a large binary that changes on every enrich and a WAL file cannot open read-only.
- Hybrid search stays the default although the eval cannot separate it from semantic alone:
  it works when Wanda is unreachable and finds exact identifiers. Fusion moved to k = 10 and
  1:3 weights only once a rule fixed before the measurement was met.
- The LoRA adapter was measured and left unshipped: in the copilot's multi-turn loop it repeated
  tool calls and printed raw `<tool_call>` blocks on 3 of 5 questions, where the base model
  answered all five.

## Current state

Star runs on the devserver behind the TLS gateway, fed by `npm run sync`, which gates each
step (enrich, embed, atlas, graph) on pending work and refuses to push if the redaction check
finds a leak. On the eval, chunking alone lifted keyword recall@10 from 0.44 to 0.70; shipped
hybrid reaches recall@10 0.90 against semantic's 0.88, a gap whose interval touches zero.
Graph expansion hurt ranked retrieval and is off by default. In the generation test, retrieval
raised the judge score about eightfold (0.089 to 0.733); fine-tuning added no knowledge.
Redaction moved retrieval by no measurable amount. The copilot runs on Wanda's 27B model.

## Open threads

- A VACUUM is owed: the vec0 `chunk_size=256` rebuild left free pages, keeping `star.db` near
  122 MB, and it needs a connection with sqlite-vec loaded.
- Bare host labels and their hyphenated derivatives survive redaction by design; a named
  bare-label list is the recorded revisit.
- The six open experiments in `docs/lab/README.md`, notably a multi-turn tool dataset to fix the
  adapter's looping and non-naive graph fusion.
