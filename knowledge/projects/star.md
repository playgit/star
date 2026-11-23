---
kind: project-brief
title: Star — Portfolio Dashboard
project: star
sessions_through: 2026-11-16
generated: 2026-11-23
---

## What it is

Star — Portfolio Dashboard is Kam's locally built dashboard of all Kam's work across `~/_Dev` and
`~/_PRJ`, itself included. It ingests each project's `/wrapup` session logs into SQLite, has a
local LLM write headlines, and serves a Next.js UI with hybrid search, an atlas, a knowledge graph
and a copilot. It doubles as Kam's hands-on retrieval course, measured layer by layer.

## Evolution

Star was built in one day in July 2026: parser, LM Studio enrichment and UI over 526 sessions from
83 projects. July added a read-only devserver deployment, git-derived sessions and a copilot, moved
the same day to the on-prem GPU platform (Wanda).

In September a 15-session roadmap turned it into a course: chunking, Wanda embeddings in
sqlite-vec, hybrid search, a hand-validated 45-question eval, an atlas, a knowledge graph with
quoted evidence, GraphRAG-lite and a LoRA lab. Privacy followed: hostname redaction let Star index
its own logs, then a six-session sequel replaced people's names with roles and rewrote the
knowledge base's git history.

In October a silent data-loss bug surfaced: ingest pruned rows whose file had moved, so
`/archive-roadmap` had deleted 305 sessions. Ingest became move-aware, and 203 came back from an
`/export` snapshot. A narrated product film became an in-app tour. Knowledge-base rebuilds followed on 27 October and
16 November.

## Key decisions

- **SQLite over the PLUTO-mandated Postgres, parser before LLM** — the DB is regenerable data,
  so a later port stays in the data layer; the `/wrapup` format is ~98% uniform, so the model
  only writes the voice.
- **Measurements decide what ships** — fusion moved to RRF k = 10 with 1:3 vector weighting only
  as a pair, under a rule fixed in advance that each knob alone failed. GraphRAG prefetch stays off
  because equal-weight graph fusion cut recall@10 from 0.88 to 0.75. The LoRA adapter stays
  unshipped after looping on tool calls in 3 of 5 copilot questions.
- **Redaction lives in the write path** — ingest overwrites from the sources, so a DB-only scrub
  would undo itself; ingest is the sweep, and a guard blocks a leaking push. The people list is
  gitignored, because committing it would publish the names.
- **A missing file holds its row** — deleting a session cascades away its enrichment, chunks and
  graph evidence, so only `--prune` deletes. Archiving is a legitimate move, so ingest was fixed
  rather than `/archive-roadmap`.

## Current state

Star runs read-only in Docker on the devserver behind the TLS gateway; code ships by git, the DB by
rsync. `npm run sync` skips steps with nothing pending and refuses to push on a redaction leak. On
23 November the DB held 1,770 sessions from 78 projects, all enriched and graph-extracted.

Hybrid search scores recall@10 0.91 on the eval, about double the original keyword search but not
measurably above semantic search alone; it ships for its keyword fallback and exact-identifier
matches. Retrieval raised a judged answer score about eightfold; fine-tuning added no knowledge.
Neither redaction moved retrieval measurably. The copilot runs on a 27B model on Wanda.

## Open threads

- Regenerate the LoRA lab's dataset, adapters and fused model from the redacted DB before any of
  it ships; they predate name redaction and stay an unshipped exception.
- Triage the redaction advisories, up from 15 domains and 22 name-shaped tokens on 9 October to 23
  and 35; unlisted names stay unredacted.
- Walk the deployed tour on the box; its payoff anchor has slipped to #9 of the 30 keyword hits.
- Three rows from a deleted duplicate folder are held; `npm run ingest -- --prune` drops them if
  the deletion was deliberate.
