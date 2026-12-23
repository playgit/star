---
kind: theme
title: Knowledge and document pipelines
generated: 2026-12-23
---

Several projects share one underlying job: take unstructured documents, understand them well enough
to transform them, and produce something a person can use, without sending any of it to a third
party.

[Sovereign Translate](/projects/sovereign-translate) is the deepest document example. It accepts
text, Office files, PDFs and photographs, OCRs what has no text layer and returns a reflowed
document or the translation drawn over the original layout. Most of its sessions are
document-understanding problems: PDFs that emit one rectangle per glyph, hybrid files whose
filled-in values are images, sideways phone photos. Its successor on the corporate platform,
[Translate](/projects/translate), kept that pipeline as it was and added a check on every translated
paragraph for changed numbers, dates and leftover Cyrillic, with one more request when it fails.
[FasterPPT](/projects/pptx-harness) runs the other way, turning source documents and a brief into a
brand-compliant PowerPoint deck. [auto-conf](/projects/auto-conf) syncs Markdown with on-prem
Confluence, with output shaped for retrieval.

[Clarity](/projects/action-tracker) applies the same craft to email. Each thread is split into
authored, quoted and forwarded segments, and every extracted action must quote text that is actually
in the segment it names; since December it drafts tasks from chat messages and wiki pages too.
[Compass](/projects/gods-eye)'s Vitals harness does it for recorded meetings: items are extracted
with a grounding in the transcript, matched to the team's own wiki write-ups, and turned into draft
action lists. The meeting owners' comments taught it that a faithful extract is not yet a useful
page: most of what they rejected was a real item that did not belong on the page, so the drafting
step now selects.

The [PLUTO v2](/projects/pluto-v2) pack turned the idea on its own documents. Its requirements are
drawn from transcripts, each with a standing such as agreed, asked or only suspected, and every
quotation is checked against its source by script.

The principle running through these is that nothing is lost silently. Sovereign Translate closed
clipped text and dropped pages as silent-loss paths, and Clarity keeps an unverifiable action
flagged for review rather than deleting it. In [SLS 2026](/projects/sls-2026) and
[Star](/projects/star), code computes and the model only writes. Small local models are good at
retrieval and poor at whole-history synthesis, so the synthesis in these briefs is done offline by a
larger model and shipped as data.
