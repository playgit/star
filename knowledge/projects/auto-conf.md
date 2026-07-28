---
kind: project-brief
title: auto-conf
project: auto-conf
sessions_through: 2026-04-05
generated: 2026-07-28
---

## What it is

auto-conf is a Python CLI (with an optional Flask web UI) that syncs documentation between local Markdown and on-prem Confluence Server/Data Center in both directions: `push` converts Markdown to Confluence storage format, `pull` downloads page trees or whole spaces back to Markdown. Its later features aim the pulled output at LLM workflows — RAG-optimised Markdown, metadata sidecars, and LLM-powered knowledge-graph extraction into SQLite. Unlike the rest of the speech/meetings cluster it has no dependency on TransMeet or its servers; it shares only the theme of feeding local LLM pipelines.

## Evolution

The recorded arc runs mid-March to early April 2026 and moves from converter to knowledge pipeline. March established the `pull` command as the inverse of the existing `push`: recursive page download, Confluence-macro handling via BeautifulSoup pre-processing, and cross-page links resolved to relative `.md` paths. A dense burst on 2026-04-02 added most of the surface: a single-file Flask web UI for push/pull/test-connection with SSE output, quick-fill parsing of pasted Confluence URLs (plus a fix for a Click 8.x `CliRunner` breakage that silently killed job threads), space-level pulls with source-URL front matter, a `--home` layout that mirrors a wiki as `{home}/{host}/{space}/...`, and the `--rag` flag — source-header blockquotes with breadcrumbs, heading demotion, navigation-macro stripping — for direct ingestion into an Open WebUI knowledge base. The final sessions (2026-04-05) shipped Phase 1 of LLM knowledge-graph extraction (`--extract`: entities and relationships into SQLite with incremental hashing) and `--metadata` sidecar JSON files that also enrich the extraction prompts.

## Key decisions

- **`<a>`-tag placeholders for cross-page links instead of raw text tokens** — markdownify escaped underscores in text placeholders and broke resolution; anchor hrefs survive conversion intact.
- **Flask as an optional extra with `CliRunner` invoking the CLI** — CLI-only users shouldn't install Flask, and the Click-decorated functions carry validation/prompting that `CliRunner` reuses without restructuring the code.
- **`--rag` as an opt-in flag, not a new default** — preserves backward compatibility for anyone parsing the YAML front matter of existing pull output.
- **Raw `requests` and SQLite for graph extraction over litellm/LangChain and Neo4j** — zero new dependencies and zero infrastructure; a Confluence instance yields thousands of entities, well within SQLite's range, with Neo4j export deferred to a later phase.
- **Content-hash incrementality and deterministic entity IDs** — SHA-256 of the final Markdown lets `--extract` re-run cheaply on every pull, and `sha256(name + type)` IDs make the same entity from different pages resolve automatically.

## Current state

As of the last recorded session the tool covers push, pull (single page, tree, or full space), a web UI, RAG-optimised output, metadata sidecars, and MVP knowledge-graph extraction with multi-provider LLM support scaffolded (OpenAI, Anthropic, local endpoints). Maturity is pre-production: repeated remaining-work notes say the pull/RAG/metadata paths had only been smoke-tested locally, not validated against a live Confluence instance, and the web UI runs on the Flask dev server.

## Open threads

- End-to-end validation against a real Confluence instance for pull, `--rag`, and metadata expansion — flagged in nearly every session and never recorded as done.
- Phase 2+ of extraction: a standalone `extract` command, entity deduplication/coreference, tested Anthropic and local-model providers, and the Phase 3 web graph explorer.
- Web UI gaps: true line-by-line streaming (rather than batch `CliRunner` capture), a `convert` tab, and persisted connection settings.
- Production deployment guidance for the web UI (gunicorn/waitress instead of the Flask dev server).
