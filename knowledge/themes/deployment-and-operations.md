---
kind: theme
title: Deployment and operations
generated: 2026-10-27
---

A large share of this portfolio's sessions are not about features at all. They are about getting
software onto a box and keeping it there.

The house style started small. [TLS Gateway](/projects/TLS-setup) puts one Nginx reverse proxy in
front of every Docker Compose service on a host, with one certificate and one place to rotate it.
[poc-server](/projects/poc-server) gives the devserver an inventory of its compose projects,
read-only backups of every database and volume, and a kill list for dead projects.
[marvin-base](/projects/marvin-base) and [gx10-platform](/projects/gx10-platform) carry the runbooks
for the two GPU hosts, including boot handed to systemd, a planned-outage cutover and one deploy
key per repo so every app deploys by `git pull`.

In October the work reached the corporate Kubernetes platform (DLCP), where nobody can see pods or
logs. [RISE Interactive](/projects/RISE-interactive) deploys there through a manual,
change-approved pipeline job. [Action Tracker](/projects/action-tracker) shows the full path: a
Silver audit found the stack already conformed, so the work went into the deployment layer, with
render-time chart checks, a bootstrap admin code because there is no shell access, and a rehearsal
on a local cluster shaped like DLCP. Its secrets were sealed before the first deploy. Two of its
four first deploys fixed what only DLCP could show, a storage class that could not provision and
DNS that could not resolve the Exchange host. Metrics, 13 alerts with an SOP each, and egress
locked to two addresses followed.

The cloud appears where it fits the job. [SLS 2026](/projects/sls-2026) ran its five-day summit from
a Cloudflare copy built as a standby. [Runsheet](/projects/runsheet) lives on Cloudflare's free
Workers plan and is engineered to its limits: reading change highlights per cell cut a refresh from
about 231,000 database rows read to 210.

The recurring lesson is that deployment breaks in ways local testing cannot see: a macOS-written
lockfile that omits Linux-only dependencies yet passes every local check, a WAL-mode SQLite file
that cannot open on a read-only mount, a proxy forwarding a host header without its port and
tripping a framework's CSRF guard. The response is consistent: each fix becomes a preflight, a
check or a documented gotcha, not a memory. [transmeet-server](/projects/transmeet-server)'s
production rollout, gated on an idle queue with a database backup before its migration, shows the
same caution at release time.
