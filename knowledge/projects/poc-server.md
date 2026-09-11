---
kind: project-brief
title: poc-server
project: poc-server
sessions_through: 2026-09-06
generated: 2026-09-11
---

## What it is

poc-server (also called devserver-reaper) is the operational tooling repo for `devserver`
(devserver.internal.example), the single host running roughly fifteen docker-compose projects behind one
nginx TLS gateway. It gives that box an inventory of what is running, automated read-only backups of
every database, named volume and bind mount, and a triage path for retiring dead projects. Source
lives on the Mac and is rsynced up; the scripts run on devserver.

## Evolution

Work began in April 2026 with a survey that found 33 containers across 14 compose projects, five
Postgres databases, a Redis, a SQLite file, no automated backups and a disk at 83 percent. A
four-phase plan (inventory, backup, verify, rationalize) produced `inventory.py`, `backup.py` and
`restore.py` in one bootstrap session, smoke-tested against SQLite, Postgres and Redis targets. A
follow-up pulled the inventory back to the Mac, fixed a dedup bug splitting `AIM`/`aim`-style
projects into two stubs, and added `bin/sync-inventory.sh`. Three quiet months followed, broken by a
July gateway change turning the rise `:3010` endpoint into a 301 redirect. August closed the
long-standing off-host backup blocker; the latest session is upkeep, committing a hand-annotated
stub for `sls-2026`.

## Key decisions

- **Compose over k3s** — a single low-traffic host does not justify k3s overhead, and the real
  problems were visibility and backups, which k3s solves no better.
- **Kernel CIFS mount plus `rclone copy`, over rclone's native SMB backend** — the corporate share is
  a domain-based DFS namespace and rclone cannot follow DFS referrals; the Linux cifs client can.
- **`rclone copy`, not `sync`** — the off-host archive is meant to be deeper than the local one,
  which sync structurally cannot deliver.
- **Verify paths automation-safe, restore paths not** — `verify-*` always creates a throwaway
  container, while `to-pg`/`to-volume`/`to-bind` require `--confirm` and a banner, because the
  databases are actively used.
- **Annotation stubs committed, never overwritten** — `inventory/apps/<proj>.md` holds human
  criticality notes, so regeneration only creates missing files while the rest of `inventory/` stays
  gitignored runtime state.

## Current state

Inventory, backup and restore work, with three of five backup kinds (Postgres, Redis, SQLite)
verified by round trip. The off-host target is mounted at `/mnt/backup-smb` and `backup.py` copies
staged artifacts into it. The rise redirect is live and verified. The daily systemd timer is written
but not installed, so backups remain manual.

## Open threads

- Run the canary on devserver, confirm artifacts land on the share, then install the systemd service
  and timer.
- Smoke-test the two unexercised backup kinds, named volume and bind mount.
- Annotate the remaining `unset` projects, regenerate the kill list, and execute it starting with the
  `ai-dmz` orphan volumes and the duplicate `nexusos_pgdata`.
- Cosmetic bugs: cold-project false positives from case-sensitive name comparison, and bind-mount
  rows in `INVENTORY.md` showing the container instead of the host path.
