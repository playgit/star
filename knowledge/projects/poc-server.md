---
kind: project-brief
title: poc-server / devserver-reaper
project: poc-server
sessions_through: 2026-10-29
generated: 2026-11-16
---

## What it is

poc-server (also called devserver-reaper) is the operational tooling repo for `devserver`
(devserver.internal.example), the single host that runs the portfolio's docker-compose projects
behind one nginx TLS gateway. It gives that box an inventory of what is running, read-only backups
of every database, named volume and bind mount, a triage path for retiring dead projects, and the
record of each app deployed there. Source lives on the Mac and is rsynced up; the scripts run on
devserver.

## Evolution

Work began in April 2026 with a survey that found 33 containers across 14 compose projects, five
Postgres databases, a Redis, a SQLite file, no automated backups and a disk at 83 percent. A
four-phase plan (inventory, backup, verify, rationalize) produced `inventory.py`, `backup.py` and
`restore.py` in one bootstrap session, smoke-tested against SQLite, Postgres and Redis targets. A
follow-up pulled the inventory back to the Mac, fixed a dedup bug splitting `AIM`/`aim`-style
projects into two stubs, and added `bin/sync-inventory.sh`. After three quiet months, a July
session turned the rise `:3010` endpoint into a 301 redirect, and August closed the off-host backup
blocker with a kernel CIFS mount. Since then the repo has become the deploy ledger for the box:
September committed the annotated stub for `sls-2026`, and late October deployed the artisan
repository's review site as `artisan-review` on `:3200`, following the pattern set by the gods-eye
deploy.

## Key decisions

- **Compose over k3s** — a single low-traffic host does not justify k3s overhead, and the real
  problems were visibility and backups, which k3s solves no better.
- **Kernel CIFS mount plus `rclone copy`, over rclone's native SMB backend** — the corporate share is
  a domain-based DFS namespace and rclone cannot follow DFS referrals; the Linux cifs client can.
  `copy` rather than `sync`, because the off-host archive is meant to be deeper than the local one.
- **Verify paths automation-safe, restore paths not** — `verify-*` always creates a throwaway
  container, while `to-pg`/`to-volume`/`to-bind` require `--confirm` and a banner, because the
  databases are actively used.
- **Annotation stubs committed, never overwritten** — `inventory/apps/<proj>.md` holds human
  criticality notes, so regeneration only creates missing files while the rest of `inventory/` stays
  gitignored runtime state.
- **Sparse, blobless clones for review sites** — `artisan-review` checks out only `site/`, so the
  programme's interview material and people's names never land on the box, while `deploy.sh`'s
  `git pull --ff-only` keeps working.

## Current state

Inventory, backup and restore work, with three of five backup kinds (Postgres, Redis, SQLite)
verified by round trip. The off-host target is mounted and `backup.py` copies staged artifacts into
it, but the daily systemd timer was never installed, so there have been no backups since
2026-08-17. The rise redirect and `artisan-review` are live and verified through the gateway. By
29 October every action-tracker container had exited (`:3090` and `:3091` answer 502), and the
Mac's copy of `inventory/apps/` is behind the box's.

## Open threads

- Run the canary on devserver and install the systemd service and timer. Until then,
  `artisan-review`'s comments are protected only by exporting them into the artisan repository
  after each review round.
- Decide whether to restart or retire action-tracker on the box. Its absence also produces a
  phantom `devserver` project on every inventory run, until `_project_from_dir` reads the path
  segment under `~/_Dev/` rather than the `compose_dir` basename.
- Pull and commit the box's newer stubs (`action-tracker`, `pluto-launchpad`, `sls-2026`) before
  any `sync-inventory.sh push`, which would otherwise overwrite them.
- Smoke-test the named-volume and bind-mount backup kinds; annotate the remaining `unset`
  projects and work the kill list, starting with the `ai-dmz` orphan volumes.
