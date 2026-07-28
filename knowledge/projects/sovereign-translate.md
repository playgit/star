---
kind: project-brief
title: 🌍 Sovereign Translate
project: sovereign-translate
sessions_through: 2026-07-21
generated: 2026-07-28
---

**What it is**

Sovereign Translate is a privacy-hardened, self-hosted alternative to commercial translation APIs: a FastAPI service with a Google-Translate-style web UI that translates text and documents (DOCX, PDF, images) with integrated OCR for scans, three output modes (reflowed DOCX, layout-matching, and overlay-on-source), and an asynchronous job engine for batches. Inference runs on a remote vLLM backend (Tower-Plus); it serves internal teams — the Risk & Fraud team is a named user — from the wanda-gpu-2 k3s cluster.

**Evolution**

Work began in April 2026 by putting a no-build static UI on an existing FastAPI/NLLB-200 service and hardening it so no user text can land on disk (GET endpoints removed, access logs off). PaddleOCR document translation followed, then per-request output modes including the Google-style overlay. The backend was swapped from local NLLB to remote vLLM (Tower-Plus) in late April. May's Quick-Wins PRD landed seven features in one pass — most importantly the async job-ID engine with status/download endpoints and expanded language/format support. From there the dominant theme was making the OCR/overlay pipeline survive real-world documents: fixing hallucinated OCR output, PDF line-clustering and per-glyph rect shattering, multi-script OCR routing with confidence gating (from Risk & Fraud feedback), rotated phone-photo handling, and Persian/Arabic numeral normalization. A documents-first UI redesign (v0.2) made document translation the default surface. July brought the largest structural work: hybrid-PDF text recovery (compositing embedded image strips onto synthetic OCR sheets) with no-silent-truncation guarantees, a 6-phase split of the monolithic `server.py` into an `svtranslate` package verified by parallel audit agents, and v0.3.11's source-derived font sizing plus vector PDF output with selectable text.

**Key decisions**

- Removed the GET translate and detect endpoints and ran uvicorn with `--no-access-log` because URL-borne user text is an on-disk leak class — privacy was the explicit primary requirement, accepted as a breaking change.
- Backend swap to remote vLLM shipped without a feature flag because the user directed it as a replacement, not an option.
- Per-script PaddleOCR engine registry with a "refuse, don't evict" cap — eviction churn under mixed-script load is worse than asking the operator to raise `OCR_MAX_ENGINES`; the cap was later set to 5 (all script groups) to make the 503 structurally impossible.
- Async job-ID flow over a synchronous zip for batches — roughly 2× endpoint surface, but long batches stay responsive with per-row progress and the same endpoints serve fan-out and batch.
- Deterministic numeral normalization (`str.translate`) over a prompt instruction — a prompt only nudges the LLM, which was observed mangling digit values; glyph mapping is exact and free.
- Text-layer bypass for non-Latin PDFs instead of multi-language OCR in overlay mode — root-cause fix for Cyrillic homoglyph gibberish, mirroring the DOCX path.

**Current state**

At v0.3.11 with the package refactor audited and regression-tested. Text, document, batch, and fan-out translation all work; warnings surface in job status and download headers under a strict "static category strings only" privacy contract; vector PDF output is default-on with raster fallback. Deployed on wanda-gpu-2 k3s (the same GPU host that serves [ai-hub](/projects/ai-hub)'s chat endpoint); deploys are handed off to a marvin-base session by standing practice.

**Open threads**

- End-to-end GPU verification of the July work: the Rostelecom contract PDF should return `embedded-image-text-recovered`, and the Iranian ID card overlay should show Western digits — untestable locally without PaddleOCR/GPU.
- CJK vector-PDF enablement: add a TrueType CJK font to the Docker image; until then CJK targets fall back to raster with a warning.
- The plain-text `/language/translate/v2` endpoint has no truncation-warning surface (noted as deliberate, escalation still applies).
