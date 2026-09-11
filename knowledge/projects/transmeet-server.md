---
kind: project-brief
title: transmeet-server
project: transmeet-server
sessions_through: 2026-09-06
generated: 2026-09-11
---

## What it is

transmeet-server is the Python/FastAPI backend behind the TransMeet meeting-capture stack. Its sibling repo, the TransMeet Chrome extension, does one thing — record a meeting and POST the audio to `/ingest`; everything after that lives here: ASR orchestration against a parakeet diarization service, the token-gated meeting page at `/m/<token>`, speaker renaming, LLM summarization, Mattermost DM delivery and retention sweeps. It runs in production on an internal GPU cluster as a single replica with SQLite on a node-local PVC, with no login — the capability link in the DM is the permission, and everything ages out after a retention window.

## Evolution

The first sessions were a production-readiness pass: a formal audit produced schema migrations, atomic worker leases, DM idempotency and an optional ingest API key, followed by a second audit batch covering a DM reconciler, ASR retry budgets and config validation. From there the work moved to the user-facing meeting page — a dark redesign, per-section exports in Markdown/text/docx, reliable date-named blob downloads, copy-as-markdown, delete. A run of operational work followed: a dev ingest CLI, raising long-meeting ceilings from ~30-minute assumptions to multi-hour configurable limits, and Prometheus instrumentation feeding platform dashboards. The largest arc is the eight-session `ui-improvements-2026-09` roadmap, which turned the page from a transcript viewer into a summary workbench — design tokens and light mode, live progress with a learned ETA, a summary-options backend (framing note, length, extended effort), the options UI, context-document attachments, regenerate-with-previous-version, inline transcript reattribution, and a feedback DM plus `/help` guide. Post-roadmap sessions hardened it: worker drain and stale-job sweeps, a test-suite hang traced to two independent causes, framing-note "direct" mode, and an upload-hardening pass that moved document parsing into a killable child process.

## Key decisions

- Never reject an upload over a bad Mattermost username — the username is DM-only metadata, so a typo must not cost the user their recording; the guard moved down to the DM layer.
- SQLite compare-and-swap worker leases rather than an external lock service or Redis/Celery, to honour the project's no-extra-infrastructure rule, with stale leases auto-expiring so a crashed worker cannot block a job forever.
- Document text extraction runs in a spawned child process rather than a thread or executor: a thread cannot be killed, pure-Python parsers hold the GIL, and a child can be counted, memory-capped and denied the parent's secrets.
- The previous summary is snapshotted inside the same guarded state-transition UPDATE as the claim, so two racing regenerates cannot both snapshot and a crashed worker still leaves the old summary readable.
- Extended LLM effort defaults to off rather than on-with-a-warning, because an unsupported chat template burns the full extended timeout per job before failing.

## Current state

The full pipeline — ingest, ASR, rename, summary, DMs, retention — runs end to end in production behind an ingress prefix, with Prometheus metrics scraped by the platform. The suite is around 693 tests and ruff-clean. Everything shipped since the 2026-09 roadmap is committed but not yet rolled out to the pod.

## Open threads

- The cluster rollout is outstanding: image rebuild via the `redeploy-transmeet` runbook, plus the marvin-base ConfigMap keys for the new context-extraction, feedback and LLM env vars.
- The extended-effort prompt harness has never been run against the real vLLM; that run gates enabling `LLM_EXTENDED_ENABLED` in production.
- Deliberately-left security items from the hardening review: no Content-Security-Policy header, no rate limit on `/summarize` or `/context`, and an unauthenticated `GET /v1/models` parakeet proxy.
- The test suite still hangs roughly one run in fifteen under parallel load, from lifespan tasks cancelled mid-DB-call wedging an aiosqlite worker thread.
