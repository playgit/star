---
kind: theme
title: Deployment and operations
generated: 2026-09-21
---

A large share of this portfolio's sessions are not about features at all — they are about getting software onto a box and keeping it there. The pattern repeats across projects: build the thing, then spend real sessions on the unglamorous path to production.

[TLS Gateway](/projects/TLS-setup) is the earliest example of the house style: rather than handle certificates per service, one Nginx reverse proxy adds HTTPS to every Docker Compose service on a host — one container, one certificate, one place to rotate. [poc-server](/projects/poc-server) does the same for the other direction, giving the `devserver` host an inventory of its roughly fifteen compose projects, automated read-only backups of every database, named volume and bind mount, and an annotation-driven kill list for retiring dead projects.

Kubernetes appears where it earns its place. The [M&A CRM](/projects/mama) was containerised as a single non-root image and validated against the live cluster, which surfaced real Gatekeeper and ResourceQuota constraints — including discovering by probing RBAC that the service account could only create workloads in one namespace. [marvin-base](/projects/marvin-base) and [gx10-platform](/projects/gx10-platform) carry the runbooks for two GPU hosts, including unattended-reboot handover via systemd and a planned-outage cutover. Both kept maturing in September: gx10-platform closed a four-week rsync exception by giving the box one deploy key per repo, so every app now deploys by `git pull`, and marvin-base migrated [FasterPPT](/projects/pptx-harness) onto shared GPUs over six sessions, including a contention test against the meeting stack, then published a dated model-provenance record read from the running pods.

The recurring lesson recorded across these sessions is that deployment breaks in environment-specific ways that local testing cannot see: a macOS-written lockfile that omits Linux-only optional dependencies and still passes every local check; a WAL-mode SQLite file that cannot open on a read-only mount because it cannot create its sidecar; a reverse proxy forwarding a host header without its port and tripping a framework's CSRF guard; `ELECTRON_RUN_AS_NODE` lingering in a shell and masquerading as an import bug.

The response is consistent — encode the fix as a preflight or a documented gotcha rather than a memory. [ma-crm](/projects/ma-crm) shows the same instinct applied to serverless: a scheduled backup had to `await` rather than fire-and-forget, because the handler was observably returning before the write settled.
