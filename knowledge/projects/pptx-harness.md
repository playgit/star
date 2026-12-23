---
kind: project-brief
title: pptx-harness — FasterPPT
project: pptx-harness
sessions_through: 2026-12-10
generated: 2026-12-23
---

## What it is

FasterPPT takes a pack of source documents (DOCX, PDF, XLSX, PPTX, Markdown, images, plus a typed
brief) and produces a native, brand-compliant PowerPoint deck, running entirely on local hardware —
the gx10 DGX Spark and, from September to December 2026, the Wanda GPU box — with no data leaving
the LAN. Three deck kinds ship on their own brand templates: quarterly business review, process
review and innovation update, alongside a `generic` best-guess archetype. It is a Python/FastAPI
pipeline — Docling ingest, LanceDB retrieval, vLLM models behind a LiteLLM gateway, python-pptx
rendering, SQLite job store — behind a build-step-free React SPA.

## Evolution

The repo began on 2026-08-13 as a 12-session roadmap and nothing else. Early sessions built the gx10
contract artifacts and brought the box up, settling memory fractions and the reranker's serving
surface by measurement. M0 pivoted on arrival: the real corporate .potx was a stock Office theme
with the brand hardcoded into 26 example slides, so a template *onboarding* pipeline (profile →
grade → distil → re-profile) came before any rendering. M1 added ingest, retrieval, the QBR
archetype and the IR filler; M2 the graphics lanes and a VLM critic that measurably could not do its
job; M3 closed the roadmap on 2026-08-17. Five tracks followed, closing on 2026-09-09: more deck
kinds, backend and UX defects, measured quality tuning, sign-in and ownership, and a conversational
regenerate box. Support for both boxes landed en route, and a migration logged in
[marvin-base](/projects/marvin-base) put it on Wanda in September: five real decks were built there,
scoring above their gx10 baselines without slowing live meeting summaries.

## Key decisions

- **Render is a pure function of (template, profile, IR); repairs patch the IR and re-render, never
  the .pptx bytes.** A frozen PRD rule, held across text, graphics and the critic loop.
- **Layout is chosen at plan time, before content exists** (archetype → slide type → layout →
  content shape → content). Monotony is therefore reported, never repaired: its only fix is a layout
  swap.
- **The model's output space excludes indices, figures and citations.** Slots are addressed by
  archetype role, chart and table numbers come from parsed ingested tables, and evidence is an enum
  of retrieved chunk ids, so an invented citation is unrepresentable.
- **The critic judges pixels; anything the IR already knows is computed.** Qwen3-VL-8B found zero
  defects on a deliberately broken deck, VL-32B did not fit the memory budget, and a four-model
  bakeoff cleared nobody, so autofit-growth collisions are computed geometrically in the linter.
- **Slot budgets are measured, not declared.** The archetype's declared character caps produced 10
  broken slides of 13; measuring each slot from `profile.json` and the committed fonts took it to 0
  of 13.

## Current state

The pipeline is complete and six planning tracks are closed. Upload → ingest → outline gate → fill →
render → lint → critique → review → download works end to end, with provenance on every claim,
per-slide scores, package validation and per-job ownership. The offline suite is ~1492 tests; golden
decks score ~4.0 content / 4.4 design, 0 broken slides.

It was last used on Wanda on 21 September and was retired from that box on 23 December, with its
data deleted; the embedding and reranking models it brought stayed as shared services. On the gx10
it is still installed and passed its gate on 10 December, though the box's backlog lists that copy
as behind the repo.

## Open threads

- **The gx10 copy is behind the repo**, and no log says whether it will be updated or retired.
- **HARDENING is unscaffolded**, with H2 (container limits) the overdue row.

- **Two chart items are unresolved**: stacked-chart re-enablement owes a guidance rewording plus a
  full build, and scatter shipped enabled but the golden set cannot grade it.
