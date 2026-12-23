---
kind: project-brief
title: poc-server / devserver-reaper
project: poc-server
sessions_through: 2026-12-01
generated: 2026-12-23
---

## What it is

poc-server (also called devserver-reaper) is the operational tooling repo for `devserver`
(devserver.internal.example), the single host that runs the portfolio's docker-compose projects
behind one nginx TLS gateway. It gives that box an inventory of what is running, read-only backups
of every database, named volume and bind mount, a way to archive the whole host and bring it back,
and a record of each app deployed there. Source lives on the Mac and is rsynced up; the scripts run
on devserver.

## Evolution

Work began in April 2026 with a survey that found 33 containers across 14 compose projects, five
Postgres databases, a Redis, a SQLite file, no automated backups and a disk at 83 per cent. One
bootstrap session produced `inventory.py`, `backup.py` and `restore.py`, smoke-tested against
SQLite, Postgres and Redis targets. A second pulled the inventory back to the Mac and added
`bin/sync-inventory.sh`. In July RISE Interactive's old endpoint became a permanent redirect, and in
August a kernel CIFS mount gave the box its first off-host backup target.

From September the repo became the box's deploy ledger, recording SLS 2026 and, in late October, the
ArtisanX review site. In November the network team announced that the server would move, with no
certainty that the machine would survive, so the work turned to `reaper/migrate.py`: a snapshot of
every app, with its data and images, that could be redeployed on a fresh host. Three apps
(action-tracker, SLS 2026 and pluto-launchpad) were archived and retired on 27 November. The move
closed on 1 December with the same 13 containers up and all 16 gateway routes answering as before.

## Key decisions

- **Compose over k3s** — a single low-traffic host does not justify k3s overhead, and the real
  problems were visibility and backups, which k3s solves no better.
- **Kernel CIFS mount plus `rclone copy`, over rclone's native SMB backend** — the corporate share
  is a domain-based DFS namespace and rclone cannot follow DFS referrals; the Linux cifs client can.
  `copy` rather than `sync`, because the off-host archive is meant to be deeper than the local one.
- **Verify paths automation-safe, restore paths not** — `verify-*` always creates a throwaway
  container, while `to-pg`/`to-volume`/`to-bind` require `--confirm` and a banner, because the
  databases are actively used.
- **Sparse, blobless clones for review sites** — `artisan-review` checks out only `site/`, so the
  programme's interview material and people's names never land on the box, while `deploy.sh`'s `git
  pull --ff-only` keeps working.
- **One pre-move bundle, plus the retired apps' archive for good** — the older snapshot was deleted
  only in the command that first re-hashed both others, because the retired bundle is the only copy
  of those three apps.

## Current state

The box answers as it did before the move. That rests on the owner's own check of the data, not a
byte-by-byte comparison. Inventory, backup and restore work, with three of five backup kinds
(Postgres, Redis, SQLite) verified by round trip. The nightly timer was never installed, so no
routine backup has run since 17 August, and the off-host share failed to mount at the boot after the
move. The kept bundle has passed `verify` but has not been restore-rehearsed; the November rehearsal
used the deleted snapshot, made by the same tool.

## Open threads

- Find out why the off-host share did not mount after the move, run the canary, then install the
  systemd timer.
- Rehearse a restore from the kept bundle, and ask the owner before deleting it.
- Decide whether to merge and push the `migration-prep-20261127` branch.
- Renew the gateway certificate before it expires on 16 February 2027.
