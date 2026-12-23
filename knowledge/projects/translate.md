---
kind: project-brief
title: Translate
project: translate
sessions_through: 2026-12-22
generated: 2026-12-23
---

## What it is

Translate is the corporate-platform edition of [Sovereign Translate](/projects/sovereign-translate):
a web app and Google-compatible API that turns text, Word, Excel, PDF and photographed pages from
one language into another with models hosted inside the organisation, keeping the layout where it
can. It is a stateless, CPU-only service on the corporate Kubernetes platform (DLCP); translation,
page reading and OCR are HTTPS calls to GPU servers elsewhere.

The 25 session logs in this repo are copies that came with the import, so that history belongs to
the Sovereign Translate brief. The work since then was logged in
[marvin-base](/projects/marvin-base) and [wanda-gpu-2](/projects/wanda-gpu-2), and is what this
brief covers.

## Evolution

The repo began on 7 December 2026 as an exact copy of Sovereign Translate v0.3.19. An eight-session
roadmap over two days changed the transport and the packaging and left the pipeline alone. OCR
became a key-checked API on the GPU box, the model libraries came out of the image, and the app
gained metrics, an identity file, a Helm chart, a pipeline and a rehearsal in k3d.

Version 1.0.0 went live on 8 December. The same day a 50-page scan ran the pod out of memory, and
1.1.0 raised the limit; by 1.3.0 the old address redirected here, and the GPU box kept only the OCR.

Two weeks later the model changed. After three evaluation rounds in wanda-gpu-2, the app learnt to
translate with the general Qwen3.8-27B instead of the specialist Tower-Plus-9B, under a prompt
frozen before the test. Release 1.4.0 went live on 22 December, and no call has gone to Tower-Plus
since.

## Key decisions

- **Move the app, freeze the pipeline** — a remote engine mimics the old OCR library's interface, so
  code debugged on real documents did not change. A scanned bill came back with 125 of 125 lines
  identical.
- **User documents never reach a disk** — uploads over 1 MB spool to `/tmp`, so `/tmp` is held in
  memory; a disk-backed one would have broken the app's promise.
- **Check every paragraph, ask once more** — code looks for changed numbers and dates, leftover
  Cyrillic and commentary, and the second request names the failure. If that fails too, the first
  answer is kept with a warning.
- **Limit calls in the app as well as at the gateway** — at most eight paragraphs are in flight, the
  number a burst test showed the shared model takes without queuing.
- **The checks are looser than the evaluation's** — the app has no reference translation and serves
  35 languages, so rules that suited eight test languages would have flagged good output.

## Current state

Release 1.4.0 is live at Silver tier. Six reference documents matched the original service when the
app was moved, five of them line for line. Three commits of 23 December, which no session log covers
yet, point translation at the organisation's own LLM gateway and leave page reading, Hebrew,
Mongolian and OCR with the GPU box.

## Open threads

- A watch on the new model runs until 25 December at the earliest; then Tower-Plus-9B is scaled to
  zero.
- The next platform gate still needs a sponsor, cost and user numbers, a feedback box and reviews.
- Qwen misreads a synthetic Hebrew page on both servers: it gets the first line right and invents
  the rest.
