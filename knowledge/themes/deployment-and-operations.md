---
kind: theme
title: Deployment and operations
generated: 2026-11-16
---

A large share of this portfolio's sessions are not about features at all. They are about getting
software onto a box and keeping it there.

The house style started small. [TLS Gateway](/projects/TLS-setup) puts one Nginx reverse proxy in
front of every Docker Compose service on a host, with one certificate and one place to rotate it.
[poc-server](/projects/poc-server) gives the devserver an inventory of its compose projects,
read-only backups of every database and volume, and a record of each app deployed there, such as a
review site served from a sparse clone so that interview material never reaches the box. Its daily
backup timer was never installed, though, so the box has had no backup since 17 August.
[marvin-base](/projects/marvin-base) and [gx10-platform](/projects/gx10-platform) carry the runbooks
for the two GPU hosts, including one deploy key per repo so every app deploys by `git pull`.

In October the work reached the corporate Kubernetes platform (DLCP), where nobody can see pods or
logs. [Clarity](/projects/action-tracker) set the path: render-time chart checks, a bootstrap admin
code because there is no shell access, a rehearsal on a local cluster shaped like DLCP, and secrets
sealed before the first deploy. Two of its first four deploys fixed what only DLCP could show, a
storage class that could not provision and DNS that could not resolve the Exchange host. Alerts with
an SOP each and egress locked to named hosts followed, and a readiness review moved it to three
workers. In November the [Campaign briefing tool](/projects/campaign-brief) reused that platform and
chart and was on DLCP the day it started; its pack-3 release failed as 1.4.0 on a migration and went
live as 1.5.0. [RISE Interactive](/projects/RISE-interactive) deploys there through a manual,
change-approved job.

The cloud appears where it fits the job. [SLS 2026](/projects/sls-2026) ran its five-day summit from
a Cloudflare copy built as a standby, and [Runsheet](/projects/runsheet) is engineered to the limits
of Cloudflare's free Workers plan.

The recurring lesson is that deployment breaks in ways local testing cannot see: a macOS-written
lockfile that omits Linux-only dependencies yet passes every local check, a WAL-mode SQLite file
that cannot open on a read-only mount, a proxy forwarding a host header without its port. Each fix
becomes a preflight, a check or a documented gotcha, not a memory.
