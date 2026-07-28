---
kind: theme
title: Knowledge pipelines and RAG plumbing
generated: 2026-07-28
---

A quieter but persistent thread is moving organizational knowledge into forms that LLMs and people can actually use. [auto-conf](/projects/auto-conf) is the clearest example: a Python CLI that syncs documentation bidirectionally between Markdown and on-prem Confluence, whose later features aim squarely at LLM workflows — a `--rag` flag producing RAG-optimised Markdown with source-breadcrumb headers for direct ingestion into a knowledge base, metadata sidecars, and an MVP LLM-powered knowledge-graph extraction into SQLite with content-hash incrementality and deterministic entity IDs. Its decisions favour zero-infrastructure plumbing: raw `requests` and SQLite over LangChain and Neo4j.

The Star dashboard this copilot lives in is the same idea applied to the portfolio itself: 747 session wrap-ups parsed into SQLite with full-text search, enriched by a local LLM into headlines and value copy, and now distilled into the knowledge base you are reading. [CollabMD](/projects/collabmd) approaches knowledge from the collaboration side — realtime co-editing of local Markdown folders and git-backed docs without migrating files anywhere. [JEH-Insights](/projects/JEH-Insights) evolved a research-to-artifact pipeline: author a self-contained deep-research prompt, run it externally, distill a ~15,000-word report into a briefing deck on a shared presentation engine.

Retrieval-adjacent features also surface inside the apps: [AI Hub](/projects/ai-hub)'s lesson-grounded chat suggestions and prompt-template engine, [parakeet-diarized](/projects/parakeet-diarized)'s local-LLM entity extraction over meeting transcripts, and [NexusOS](/projects/nexusos)'s copilot with read tools scoped over the organization graph. The consistent choice is pragmatic: plain Markdown and SQLite as the interchange formats, local models for enrichment, and heavyweight vector/graph infrastructure deferred until something actually needs it.
