---
kind: project-brief
title: wanda-gpu-2
project: wanda-gpu-2
sessions_through: 2026-12-22
generated: 2026-12-23
---

## What it is

wanda-gpu-2 is the configuration and runbook repo for Wanda, the on-prem inference server of that
name: one bare-metal machine with four NVIDIA L40S cards running single-node k3s. It owns the model
servers, the LiteLLM gateway and its keys, the weights, TLS and ingress, and monitoring. The
applications that call the models keep their source elsewhere and are moving to other machines.
[marvin-base](/projects/marvin-base) built the platform and holds its history up to the handover.

## Evolution

The first session, on 16 September 2026, brought the repo level with marvin-base and made it the
source of truth. Embeddings became generally available, and a dated table recorded what each model
name actually serves. A week later, gateway keys gained a limit on parallel requests, and the status
dashboard gained lifetime counters that survive restarts and purges. October was careful
bookkeeping: a capacity estimate for translation, a re-measured GPU map, and a correction to docs
that named the wrong translation model. In November the company's egress filter stalled a
certificate renewal for 18 days, and renewal moved to Kam's laptop.

From 16 to 22 December the repo ran three evaluation roadmaps to decide whether anything could
replace Tower-Plus-9B, the specialist translation model. Stage E put the general Qwen3.8-27B and a
second candidate through 516 test segments: qwen came out conditional, and the other was ruled out
for leaving Cyrillic in English text. Stage G tried a third model, which failed the same check.
Stage F then froze a tuned prompt for qwen on new test documents, measured how many calls the shared
model could take, and rebuilt the path in the [Translate](/projects/translate) app. Release 1.4.0
moved live translation to qwen on 22 December.

## Key decisions

- **Cap parallel requests, not tokens** — token limits count prefix-cache hits, so they throttle
  agents on an idle card, while the scarce thing is room in the GPU's cache. A key gets two requests
  at once by default and an immediate refusal beyond that.
- **Record what is running, not what the model card says** — the provenance table is read from live
  pods, and service docs link to one GPU map, because card numbers written into three of them had
  gone stale.
- **Freeze the test, then run it** — test sets, prompts and pass marks were fixed before a candidate
  was scored, and stored scores were reproduced before they were reused.
- **Report a near miss as one** — the tuned prompt missed the bar set by Tower-Plus by 0.01 on one
  bound, a result that moves with the random seed; the report says so, and Kam approved the switch
  with that in front of him.
- **Renew from the laptop, not around the filter** — the network team declined to open the DNS
  provider's API, and a tunnel would have bypassed a deliberate company control.

## Current state

Live translation runs on qwen3.8-27b through a `translate-default` alias, with the app's key capped
at 16 calls at once. The switch passed its check on the live release, and a watch of at least three
working days began on 22 December; Tower-Plus-9B stays loaded until it ends. Commits of 23 December,
not yet in a session log, retire FasterPPT from the box and set out how the apps that call it would
move to the organisation's own LLM gateway, with OCR and speech staying here until that gateway can
serve them.

## Open threads

- After the watch, on 25 December at the earliest: review it, scale Tower-Plus to zero, and update
  the docs. This is Stage F's last session.
- No session records the certificate-renewal job being installed on the laptop, and the next renewal
  is due around 4 January 2027.
