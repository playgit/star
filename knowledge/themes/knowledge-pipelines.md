---
kind: theme
title: Knowledge and document pipelines
generated: 2026-09-21
---

Several projects share one underlying job: take unstructured documents, understand them well enough to transform them, and produce something a person can use — without sending any of it to a third party.

[Sovereign Translate](/projects/sovereign-translate) is the deepest example. It accepts text, DOCX, XLSX, PDF and photographs, OCRs what has no text layer, translates through an on-cluster LLM, and returns either a reflowed document or the translation rendered back over the original layout. Most of its 25 sessions are document-understanding problems rather than translation ones: PDFs that emit one rectangle per glyph, hybrid files whose boilerplate is real text but whose filled-in values are inline images, sideways phone photos, Persian numerals the model silently mangled. Its recurring principle is that nothing should be lost silently — unchecked completion reasons, clipped overlay text and pages dropped past a page cap were all closed as silent-loss paths, and low-confidence fragments go to an appendix rather than being discarded.

[FasterPPT](/projects/pptx-harness) runs the pipeline in the other direction: a pack of source documents plus a typed brief becomes a native, brand-compliant PowerPoint deck, through Docling ingest, LanceDB retrieval, vLLM models behind a LiteLLM gateway and python-pptx rendering — all on local GPU hardware.

[auto-conf](/projects/auto-conf) handles the documentation case, syncing Markdown against on-prem Confluence in both directions, with its later features aimed squarely at LLM workflows: RAG-optimised Markdown output, metadata sidecars, and LLM-powered knowledge-graph extraction into SQLite.

[transmeet-server](/projects/transmeet-server) added a small, sharp instance in September: a pasted or uploaded transcript from Teams, Zoom, Meet, Otter or Fathom is parsed by running every format strategy and scoring each by how many lines it explains, then fed into the same rename-and-summary workflow as a recording.

[Star](/projects/star), the dashboard behind this copilot, is the same pattern applied to the portfolio itself — hybrid keyword and vector search over chunked session summaries, a knowledge graph extracted per session with quoted evidence, and full histories synthesised into briefs, themes and an FAQ that a small on-prem model can retrieve but could not have written.

A shared constraint runs through all of them: the small local models used at serve time are good at retrieval and bad at whole-corpus synthesis, so the synthesis is done once, offline, by a larger model and shipped as data.
