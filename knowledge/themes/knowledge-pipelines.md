---
kind: theme
title: Knowledge and document pipelines
generated: 2026-10-27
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

[Action Tracker](/projects/action-tracker) applies the same craft to email. Each thread is split
into authored, quoted and forwarded segments, and boilerplate is stripped only on evidence, because
a footer left in costs the model a few tokens while a request taken out is an action nobody sees.
Every extracted action must quote text that is actually in the segment it names. Templated
approval notices are read by code with no model call at all.
[transmeet-server](/projects/transmeet-server) parses transcripts pasted from other meeting tools by
running every format strategy and keeping the one that explains the most lines.

The principle running through these is that nothing is lost silently. Sovereign Translate closed
clipped text and dropped pages as silent-loss paths, and Action Tracker keeps an unverifiable
action flagged for review rather than deleting it.

[SLS 2026](/projects/sls-2026) and [Star](/projects/star) show the synthesis side, where the rule is
that code computes and the model only writes. The summit's syntheses file each item by the tables
that cite it rather than trusting the model's lists. Star, the dashboard behind this copilot, keeps
hybrid search over chunked session logs and a knowledge graph with quoted evidence. Small local
models at serve time are good at retrieval and poor at whole-history synthesis, so the synthesis in
these briefs and themes is done offline by a larger model and shipped as data.
