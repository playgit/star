---
kind: project-brief
title: transmeet-server
project: transmeet-server
sessions_through: 2026-06-15
generated: 2026-07-28
---

## What it is

transmeet-server is the FastAPI backend for the meeting-recording stack: the [TransMeet](/projects/transmeet) Chrome extension records and uploads audio, and everything else lives here — ASR orchestration against [Parakeet Whisper-Compatible API](/projects/parakeet-diarized), the token-gated meeting page (`/m/<token>`) with speaker rename and per-speaker colouring, LLM summarisation, Mattermost DM link delivery, exports, retention, and deletion. It runs as a single service with SQLite state, deployed on the wanda-gpu-2 box behind a Traefik ingress at a `/transmeet` path prefix, with Kubernetes manifests owned by the marvin-base platform repo.

## Evolution

The repo's session history opens in late April 2026 already mid-hardening: a full PROJECT_AUDIT fix pass (schema migrations, atomic SQLite worker leases, DM idempotency, 63→91 tests) landed alongside a meeting-page redesign that fixed a path-prefix bug which had silently broken the Summarize button behind the ingress. Late April and early May added the operational layer: a dev-ingest CLI for end-to-end pipeline testing, per-section exports (summary/transcript × md/txt/docx), a second audit batch (DM reconciler, retry budgets, 166 tests), and an immediate upload-receipt DM. A May incident — a mistyped Mattermost username causing HTTP 400 and a discarded recording — produced both a recovery runbook and a policy change: the upload is always saved. June turned toward production maturity: configurable limits for multi-hour meetings, Prometheus metrics with SLO histograms scraped by the platform, transcript download before summarising, on-demand meeting deletion, copy-as-markdown, and finally reliable date-named blob downloads that work behind the ingress prefix.

## Key decisions

- **SQLite compare-and-swap leases over an external lock service** — fits the project's "no Redis/Celery" rule; stale leases auto-expire so a crashed ASR/LLM worker cannot permanently block its job.
- **Never reject an upload for a bad Mattermost username** — the username is DM-only metadata that ASR/LLM never read; losing a recording over a notification typo was the wrong trade-off, so the username is normalised best-effort and only DM delivery can fail.
- **Relative URLs instead of `root_path` configuration** — templates use `../static/...` and JS derives API URLs from `window.location.pathname`, so the app works under any deploy prefix with zero platform-repo changes.
- **Server-side markdown via `markdown-it-py` with `html: false`** — replaces the extension's hand-rolled parser and disables raw HTML, so LLM output cannot inject script tags without needing a separate sanitiser.
- **Raise limits rather than chunk long audio** — for 5-hour meetings the user explicitly chose env-configurable ceilings (ASR poll timeout, 2 GiB upload cap, LLM timeout/max_tokens) over a much larger chunking project.
- **JS blob downloads over `Content-Disposition` links** — plain anchors misbehaved behind the ingress prefix; same-origin `fetch()` (already proven by the Copy buttons) with explicit date-based filenames made downloads reliable.

## Current state

Deployed and in real use: 205 passing tests, ruff-clean, Prometheus `/metrics` scraped by a platform ServiceMonitor (pipeline funnel counters, ingest→transcript and ingest→summary SLO histograms, DB-backed state gauges). The meeting page supports rename, summary templates with visible descriptions, per-section export in three formats, copy-as-markdown, and idempotent token-gated deletion. Optional `INGEST_API_KEY` auth exists but the extension side has not enabled it.

## Open threads

- End-to-end validation of a genuinely long meeting against live Parakeet, plus setting the six new limit keys in the marvin-base configmap.
- A Playwright end-to-end test asserting the saved blob filename — the only coverage gap left by the download-race fix.
- Platform-side `transmeet-alerts.yaml` (alert rules on the new metrics) was deferred to marvin-base.
- Deciding whether Delete/Copy belong on the rename page as well as the completed view.
