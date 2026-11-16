---
kind: theme
title: Knowledge and document pipelines
generated: 2026-11-16
---

Several projects share one underlying job: take unstructured documents, understand them well
enough to transform them, and produce something a person can use, without sending any of it to a
third party.

[Sovereign Translate](/projects/sovereign-translate) is the deepest document example. It accepts
text, Office files, PDFs and photographs, OCRs what has no text layer, translates on the internal
GPU platform and returns a reflowed document or the translation drawn over the original layout.
Most of its sessions are document-understanding problems: PDFs that emit one rectangle per glyph,
hybrid files whose filled-in values are images, sideways phone photos. [FasterPPT](/projects/pptx-harness)
runs the other way, turning a pack of source documents and a brief into a brand-compliant
PowerPoint deck on local hardware. [auto-conf](/projects/auto-conf) syncs Markdown with on-prem
Confluence, with output shaped for retrieval.

[Clarity](/projects/action-tracker) applies the same craft to email. Each thread is split into
authored, quoted and forwarded segments, boilerplate is stripped only on evidence, and every
extracted action must quote text that is actually in the segment it names. Templated approval
notices are read by code with no model call at all. [Compass](/projects/gods-eye)'s Vitals harness
does it for recorded meetings: four model passes extract items, each grounded in a transcript line,
meetings are paired with the team's own wiki write-ups, and reviewed sheets become an append-only
record. Its last run grounded 99.8% of 3,777 items from 41 meetings.

The principle running through these is that nothing is lost silently. Sovereign Translate closed
clipped text and dropped pages as silent-loss paths, and Clarity keeps an unverifiable action
flagged for review rather than deleting it.

[SLS 2026](/projects/sls-2026) and [Star](/projects/star) show the synthesis side, where the rule is
that code computes and the model only writes. The summit's syntheses file each item by the tables
that cite it rather than trusting the model's lists. Star, the dashboard behind this copilot, keeps
hybrid search over chunked session logs and a knowledge graph with quoted evidence. Small local
models at serve time are good at retrieval and poor at whole-history synthesis, so the synthesis in
these briefs and themes is done offline by a larger model and shipped as data.
