---
kind: project-brief
title: gx10-meet
project: gx10-meet
sessions_through: 2026-08-11
generated: 2026-09-11
---

## What it is

gx10-meet is a standalone meeting transcription and summarization stack for the gx10 box (NVIDIA GB10 / DGX Spark — Grace ARM64, Blackwell sm_121, 121 GiB unified memory). Audio recorded or uploaded through a FastAPI/SQLite dashboard is transcribed by Parakeet-TDT with pyannote diarization and summarized by Qwen3.6-27B-FP8 on vLLM, with a live transcript streaming as the room talks. This repo owns the GB10 dependency stack, both parakeet images, the dashboard, the live ASR engine and its compose/Caddy/systemd deployment; shared host services belong to gx10-platform, and TransMeet is the Mattermost-coupled ancestor the dashboard was forked from, not a dependency.

## Evolution

Eighteen sessions across two days, run as two roadmaps largely under unattended autopilot. The nine-session build worked outward from the hardware: box prep and model staging, vLLM serving Qwen, then the flagged high-risk spike proving Parakeet and pyannote actually run on sm_121/aarch64, which passed and froze a constraints file. The dashboard arrived as a trimmed fork of transmeet-server, gained its own index/record/upload pages, then came up as four containers behind Caddy HTTPS surviving a reboot, closed out by an end-to-end smoke and a hardening pass. A second six-session roadmap added live transcripts — mic controls, websocket plumbing shipped dark behind a flag, the `parakeet-live` engine, an on-box probe gate, and a six-stream load check that passed with five times the expected headroom while exposing two real defects.

## Key decisions

- **`ubuntu:24.04` + cu130 wheels as the parakeet base, not NGC PyTorch** — NGC's custom torch build is ABI-incompatible with every published torchcodec wheel, which pyannote 4.x hard-requires, so the torch stack had to come from one index.
- **Bare `nemo_toolkit==2.4.1`, with `use_lhotse=False` stripped from upstream's transcribe path** — 2.5.3+ fail at import on an unpublished NVIDIA package, and the `[asr]` extra needs `pynini`, which has no aarch64 wheel. Removal beat pinning a NeMo that accepts the kwarg, because no such version existed.
- **Kept `--reasoning-parser qwen3` even though it broke the roadmap's literal gate** — without it Qwen's chain-of-thought lands in `message.content` and would be stored verbatim as every meeting summary. A passing gate over silently wrong output was the worse trade; the gate was corrected instead.
- **Dashboard forked with `_MIGRATIONS` reset to `[]`** — transmeet's thirteen additive migrations were folded into one baseline schema because a fresh repo has no legacy DB to upgrade.
- **Live is best-effort, the batch archive is the record** — watcher queues drop oldest rather than block and engine failure keeps the publisher socket open while discarding audio, so one slow watcher never backpressures the recorder.

## Current state

Complete and running. Five containers start on boot via systemd behind Caddy's internal-CA HTTPS and survive an unattended reboot; `scripts/smoke.sh` passes end to end, asserting two distinct non-null speakers, a non-empty summary, valid `.md`/`.docx` downloads and first live transcript text. The dashboard suite is at 272 tests, and a one-hour joint soak stayed swap-free at 87.8 GiB of 121. Nightly SQLite backups with a tested restore, 30-day retention and digest-pinned images are in place. It is a single-user LAN appliance — the `/v1` passthrough is unauthenticated and Prometheus/Grafana were deliberately skipped.

## Open threads

- The manual two-browser check is still owed; `GxLive`'s reconnect/resume, ring buffer and backpressure have never run in a real browser.
- `linkcheck.py`, the one-off that caught the stranded-watcher defect, should fold into `smoke.sh`; the live probe never links a batch job.
- `backup.sh` fails silently as non-root, leaving a 0-byte snapshot; it wants `set -o pipefail` and a non-empty assertion.
- Headroom is thinnest under six live streams (28 GiB free of 121) and one CUDA OOM was already seen; lowering vLLM's `--gpu-memory-utilization` from 0.55 is the first lever.
