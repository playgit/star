---
kind: project-brief
title: Star — Portfolio Dashboard
project: star
sessions_through: 2026-10-14
generated: 2026-10-27
---

## What it is

Star — Portfolio Dashboard is Kam's locally built dashboard of everything Kam has worked on across `~/_Dev` and `~/_PRJ`, itself included. It ingests each project's `/wrapup` session logs into SQLite, has a local LLM write headlines, and serves a Next.js UI with hybrid search, an atlas, a knowledge graph and a copilot. It doubles as Kam's hands-on course in retrieval, measured layer by layer.

## Evolution

Star was built in one day in July 2026: parser, LM Studio enrichment and UI over 526 sessions from 83 projects. July also brought a read-only deployment to the devserver, git-derived sessions, and a copilot, moved the same day from LM Studio to the on-prem GPU platform (Wanda).

In September a 15-session roadmap turned it into a course: chunking, Wanda embeddings in sqlite-vec, hybrid search, a hand-validated 45-question eval, an atlas, a knowledge graph with quoted evidence, GraphRAG-lite and a LoRA lab. Privacy followed: a three-session roadmap redacted hostnames, letting Star index itself, and a six-session sequel replaced people's names with roles wherever Star can be queried, then rewrote the knowledge base's git history.

In October a silent data-loss bug surfaced: ingest pruned rows whose file had moved, so `/archive-roadmap` had deleted 305 sessions. Ingest became move-aware, and 203 came back from an `/export` snapshot. The last session turned a narrated product film into an in-app guided tour.

## Key decisions

- **SQLite over the PLUTO-mandated Postgres, parser before LLM.** The DB is regenerable derived data and the frontend already matched PLUTO, so a later port stays in the data layer; the `/wrapup` format is ~98% uniform, so the model only writes the voice.
- **Measurements decide what ships.** Fusion moved to k = 10 and 1:3 vector weighting only as a pair, under a rule fixed in advance that each knob alone failed. GraphRAG prefetch stays off: equal-weight graph fusion cut recall@10 from 0.88 to 0.75. The LoRA adapter passed its gate but stays unshipped, having looped on tool calls in 3 of 5 copilot questions.
- **Redaction lives in the write path.** Ingest re-reads every source and overwrites, so a DB-only scrub would undo itself; at the seams a plain ingest is the sweep, and a guard blocks any push that leaks. The people list is gitignored, because committing it would publish the names.
- **A missing file holds its row.** Deleting a session cascades away its enrichment, chunks and graph evidence, so only `--prune` deletes. Archiving is a legitimate move, so ingest was fixed rather than `/archive-roadmap`.

## Current state

Star runs on the devserver as a Docker container behind the TLS gateway. Code ships by git and the DB by rsync, as a `journal_mode=DELETE` snapshot that the read-only mount can open. `npm run sync` skips steps with nothing pending and refuses to push on a redaction leak. After the October restore the DB held 1,440 sessions and 7,480 vectors. Hybrid search scores recall@10 0.91 on the eval, about double the original keyword search and level with semantic search. Retrieval raised a judged answer score about eightfold; fine-tuning added no knowledge. Neither redaction moved retrieval measurably. The copilot runs on a 27B model on Wanda.

## Open threads

- Deploy and walk the in-app tour on the devserver; its payoff step anchors a session by title and breaks if that session leaves the top 30 keyword hits.
- Triage the 9 October sync's redaction advisories: 22 name-shaped candidates (unredacted until listed) and 15 unclassified domains.
- The LoRA lab's data, adapters and fused models remain a known, unshipped exception to name redaction.
