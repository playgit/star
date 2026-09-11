---
kind: project-brief
title: Sovereign Translate
project: sovereign-translate
sessions_through: 2026-09-01
generated: 2026-09-11
---

## What it is

Sovereign Translate is a self-hosted document and text translation service — an alternative to commercial translation APIs where no user content leaves the organisation's hardware or touches disk. It accepts text, DOCX, XLSX, PDF and photographs, OCRs what has no text layer, translates through an on-cluster LLM, and returns either a reflowed document or the translation rendered back over the original layout. Internal teams use it for material — bank statements, passports, contracts — that could not be sent to a cloud translator.

## Evolution

It began in April 2026 as `open-translate`, a FastAPI wrapper around NLLB-200. It gained a plain web UI and, in the same session, a privacy audit: the GET translate and detect endpoints were deleted because query strings leak into logs, access logging was switched off, no-store headers added. Document translation arrived next via PaddleOCR, then output modes that render translations back onto the source page.

The middle of the project is a long run of correctness work driven by real failing documents rather than synthetic tests: OCR hallucinations on a Ukrainian bank statement, PDF lines shattered into per-glyph rectangles on an invoice, sideways phone photos, Persian numerals mangled by the model, and overlay text erased by a neighbouring box's white-out rectangle. Each was root-caused against the actual file before a fix was written.

Architecturally the two big turns were moving inference out of process to a remote vLLM backend serving Tower-Plus-9B, and splitting the ~2,200-line `server.py` into an `svtranslate` package. Later work added an async job engine, hybrid-PDF recovery, vector PDF output, and a Qwen vision tier for detection and for languages Tower-Plus never learned.

## Key decisions

- **Moved to a remote vLLM backend with no feature flag** — the in-process model path was deleted outright rather than kept behind a branch, because this was the new architecture, not an experiment; rollback is `git revert`, not an env var.
- **The three-line Tower-Plus prompt template is byte-exact and guarded by a regression test** — paraphrasing it measurably dropped quality on the bake-off corpus (XCOMET-XXL 93.92 → 81.60), so style and entity-preservation instructions are prepended as extra lines rather than rewrites.
- **Recovered PDF image regions are composited onto synthetic sheets rather than OCR'd strip by strip** — measured at ~1,560 recognition calls versus ~2–32, and compositing also improves accuracy because the detector was trained on page-like inputs.
- **For Hebrew and Mongolian the overlay modes degrade to DOCX with a warning** — the renderers have no bidi pass and no guaranteed font, and an honest reflowed document beats reversed text that merely looks translated.

## Current state

Version 0.3.19, with 437 tests passing. It runs in production on the wanda-gpu-2 k3s cluster, serving text, documents, batches and multi-target fan-out jobs. Job state carries only counts and fixed error categories — never filenames or user text — so the privacy contract survives the async endpoints. Deployment is deliberately driven from the marvin-base platform repo rather than from this one.

## Open threads

- v0.3.19 is committed but not rolled out, and the VLM environment variables are absent from the production manifest, so vision detection and the Hebrew/Mongolian fallback tier are inert in production — the intended safe default until deployed.
- An open question over document unwarping: it may return OCR boxes in the unwarped image's coordinate space while the overlay draws on the pre-unwarp canvas, the same class of bug as an earlier orientation fault. Needs a skewed photo tested against the live pod before any code change.
- Right-to-left overlay rendering still needs a bidi pass and a Hebrew-capable font in the image.
- Per-fragment OCR confidence is not plumbed through hybrid-PDF recovery, which stamps every recovered fragment with the run-level mean.
