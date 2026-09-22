---
kind: project-brief
title: transmeet-server
project: transmeet-server
sessions_through: 2026-09-18
generated: 2026-09-21
---

## What it is

transmeet-server is the Python/FastAPI backend behind the TransMeet meeting-capture stack. The
sibling Chrome extension records a meeting and POSTs the audio to `/ingest`. Everything after
that happens here: ASR orchestration against a parakeet diarization service, the token-gated
meeting page at `/m/<token>`, speaker renaming, LLM summarization, Mattermost DM delivery and
retention sweeps. It runs on an internal GPU cluster as a single replica with SQLite on a
node-local PVC. There is no login: the capability link in the DM is the permission.

## Evolution

The first sessions were a production-readiness pass. Two audit batches produced schema
migrations, atomic worker leases, DM idempotency, a DM reconciler, ASR retry budgets and config
validation. The work then moved to the meeting page (a dark redesign, per-section exports,
reliable date-named downloads, copy-as-markdown, delete) and to operations: a dev ingest CLI,
multi-hour meeting limits and Prometheus metrics. The eight-session `ui-improvements-2026-09`
roadmap turned the page into a summary workbench, with design tokens and light mode, live
progress with a learned ETA, summary options, context documents, regenerate, inline
reattribution, and a feedback DM plus a `/help` guide. Hardening followed: worker drain,
stale-job sweeps and document parsing in a killable child process. The latest arc, the `paste-transcript` roadmap, adds a second way in. A user
pastes or uploads a transcript exported by Teams, Zoom, Meet, Otter or Fathom and gets the
same rename and summary workflow, with no recording and no DM.

## Key decisions

- Never reject an upload over a bad Mattermost username. The username is DM-only metadata, so
  a typo must not cost the user their recording, and the guard moved down to the DM layer.
- SQLite compare-and-swap worker leases instead of Redis or a lock service, to honour the
  no-extra-infrastructure rule. Stale leases expire, so a crashed worker can't block a job forever.
- Document extraction runs in a spawned child process, not a thread. A thread can't be killed
  and pure-Python parsers hold the GIL. A child can be counted, memory-capped and kept away
  from the parent's secrets.
- The transcript parser runs every format strategy and scores each one by how many lines it
  explains and how plausible its speakers look, falling back to one "Unknown speaker" block. A
  bare `10:01` is read as an offset, not a clock time, so an excerpt keeps its times.

## Current state

The recording pipeline (ingest, ASR, rename, summary, DMs, retention) runs in production behind
an ingress prefix, and the platform scrapes its Prometheus metrics. Paste-transcript sessions
1–4 are built: the stdlib-only parser, migration v21, `GET`/`POST /paste` with rate limiting and
`.docx` through the extraction sandbox, and paste-aware pages and docs. The suite passes 929
tests and ruff is clean. Session 2 found and fixed a live bug: the no-store and referrer headers
were never sent under the production path prefix. Everything since the last cluster rollout,
the 2026-09 roadmap included, is committed but not running in the pod.

## Open threads

- The attended production deploy (paste-transcript session 5) is waiting for Kam's go-ahead. It
  also brings the header fix live. The real-file acceptance pass and a Web Store upload follow.
- The extended-effort prompt harness has never been run against the real vLLM. That run gates
  enabling `LLM_EXTENDED_ENABLED`.
- Security items still open: public `/metrics`, `/docs` and `/openapi.json`, no
  Content-Security-Policy header, and a prefix-strip contradiction between marvin-base's
  deployment and ingress manifests.
- The test suite still hangs occasionally under parallel load, from lifespan tasks cancelled
  mid-DB-call that wedge an aiosqlite thread.
