---
kind: project-brief
title: transmeet-server
project: transmeet-server
sessions_through: 2026-10-26
generated: 2026-12-23
---

## What it is

transmeet-server is the Python/FastAPI backend of TransMeet, a meeting-capture tool. A sibling
Chrome extension uploads the recorded audio; this service runs parakeet ASR with diarization, serves
a token-gated page where the user names the speakers and generates an LLM summary, sends the link by
Mattermost DM and purges meetings after seven days. Since September it also takes transcripts pasted
from other meeting tools. It runs as a Kubernetes pod on the GPU platform (Wanda), with SQLite on
node-local storage and no login: the capability link is the only identity.

## Evolution

It began in late April 2026 as a production-readiness pass. Two audit batches brought schema
migrations, atomic worker leases, DM idempotency, ASR retry budgets and config validation, and the
meeting page was fixed behind the ingress's `/transmeet` prefix and redesigned. May and June were
driven by use: a misdirected DM that exposed a worse bug (a malformed username discarded the whole
upload), higher limits for multi-hour meetings (Kam chose raising the ceilings over chunking the
audio), Prometheus metrics, client-requested delete and copy-as-markdown, and reliable downloads. In
early September the eight-session `ui-improvements-2026-09` roadmap turned the page into a summary
workbench: light mode, live progress with a learned ETA, framing, length and effort options, context
documents, regenerate with the previous version kept, inline speaker reattribution, a feedback DM
and a `/help` guide. A hardening pass followed: worker drain, stale-job sweeps, a test-suite hang
traced to a conda SQLite build, and upload hygiene. The last arc, the `paste-transcript` roadmap,
added pasted transcripts as a second way in, parsing exports from Teams, Zoom, Google Meet, Otter
and Fathom, with no DM. Autopilot stopped, as designed, at the attended deploy, which ran on 21–22
September with Kam's go-ahead.

## Key decisions

- **SQLite compare-and-swap leases, not Redis or a lock service**: the project allows no extra
  infrastructure, and an expiring lease means a crashed worker cannot hold a job forever.
- **Prefix-agnostic URLs, not a configured root path**, which would mean editing the deployment
  ConfigMap in another repo (marvin-base). The bug class kept returning: until September the
  no-store headers were never sent in production, because the middleware matched the prefixed path.
- **Never reject an upload over a bad Mattermost username**: it is DM-only metadata, and a typo must
  not cost the user a recording.
- **Document extraction in a killable child process, not a thread**: a thread cannot be stopped and
  pure-Python parsers hold the GIL, while a child can be killed, counted, memory-capped and denied
  the parent's secrets.
- **The paste parser scores every format strategy** by the lines it explains and how plausible its
  speakers look, falling back to one "Unknown speaker" block.

## Current state

Since 22 September production runs the current code, paste release included, after an idle-gated
rollout with a database backup before migration v21; every production check passed. Kam's real
transcripts were parsed locally, never uploaded, and the two gaps they exposed were fixed and
redeployed the same day. The suite grew from 63 tests in April to 929 by mid-September, with ruff
clean.  In October the webbridge meeting platform was retired, and transcription dropped from three
workers to one.

## Open threads

- The Web Store upload of extension v3.22.0 is Kam's; its commit, the server's real-file fix and a
  marvin-base commit were left unpushed.
- The Teams parsing heuristics are unverified against a real Teams export.
- Meeting summaries are due to move to the organisation's own LLM gateway, which the GPU box could
  not reach on 23 December; speech stays where it is.
- Extended effort is still off. Its prompt check has passed against a live model only on that
  gateway, not on Wanda.
