---
kind: theme
title: Deployment and operations
generated: 2026-12-23
---

A large share of this portfolio's sessions are not about features at all. They are about getting
software onto a box and keeping it there.

The house style started small. [TLS Gateway](/projects/TLS-setup) puts one Nginx reverse proxy in
front of every Docker Compose service on a host, with one certificate and one place to rotate it.
[poc-server](/projects/poc-server) gives the devserver an inventory, backup and restore scripts, and
a record of each app deployed there. When that server had to move in November, with no promise that
the machine would survive, every app was archived in a form that could be redeployed elsewhere. It
came back on 1 December with every route answering as before, though the nightly backup timer has
still never been installed.

The larger shift is to the corporate Kubernetes platform (DLCP), where nobody can see pods or logs.
[Clarity](/projects/action-tracker) set the path in October: render-time chart checks, a rehearsal
on a local cluster, and secrets sealed before the first deploy. The [Campaign briefing
tool](/projects/campaign-brief) reused its chart and was live on its first day; when release 1.4.0
failed on a migration, an upgrade probe became a standing gate. In December the applications on the
GPU box followed. [Translate](/projects/translate) went live on 8 December and ran out of memory on
a 50-page scan the same day, which raised its limit. [NexusOS](/projects/nexusos) and the chat UI
moved on the 15th, after a rehearsal had matched 26,190 database rows by checksum; the final freeze
lasted 3 minutes 6 seconds. [RISE Interactive](/projects/RISE-interactive) deploys there too.

The cloud appears where it fits the job. [SLS 2026](/projects/sls-2026) ran its five-day summit from
a Cloudflare copy built as a standby, and [Runsheet](/projects/runsheet) is engineered to the limits
of Cloudflare's free Workers plan.

The recurring lesson is that deployment breaks in ways local testing cannot see: a lockfile written
on macOS that omits Linux-only dependencies, a WAL-mode SQLite file that cannot open on a read-only
mount, a trailing newline in a key file that broke every model call. The last was caught by a
rehearsal, which is the point of having one. Each fix becomes a preflight, a check or a documented
gotcha, not a memory.
