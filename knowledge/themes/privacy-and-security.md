---
kind: theme
title: Privacy and security by design
generated: 2026-10-27
---

Across the portfolio, privacy and security are built into the mechanism rather than left to
convention, and a requirement that is not met is written down as unmet.

[Action Tracker](/projects/action-tracker) is the fullest example, because it reads people's
mailboxes. Its design names a database administrator as the adversary: every record has its own
data key bound to its row, credentials are bound to the Exchange endpoint they were tested against,
session tokens are stored only as hashes, and logs accept allowlisted fields only, enforced by a
static check. Its confidentiality check drives the whole app over HTTP, then searches database
dumps, logs, queues and metrics for every fixture string, and counts only if it first catches a
planted one. A rejected password is sent to Exchange exactly once. The production secrets were sealed before the first deploy.

[Star](/projects/star), this dashboard, redacts hostnames and people's names in its write path, so a
plain ingest is the sweep, and a guard refuses any push that would leak; the list of names is kept
out of git, because committing it would publish them. [RISE Interactive](/projects/RISE-interactive)
hands every analytics route a ready-made scope and fails a source-text test if a route skips it,
answers out-of-reach requests as "not found" so nothing confirms an account exists, and keeps team
columns out of anonymised exports, because team, role and score together re-identify a small
cohort. [SLS 2026](/projects/sls-2026) keeps seating names out of git and puts its standby host's
pass word after the link's `#`, where no server or log sees it.

The earlier work set the pattern. [AI Gateway](/projects/ai-dmz) obfuscates personal data before a
prompt reaches any provider. [Sovereign Translate](/projects/sovereign-translate) writes no user text
to disk and deleted its own GET endpoints because query strings leak into logs.
[transmeet-server](/projects/transmeet-server) has no login at all: a capability link is the
permission, and everything ages out. [findserver](/projects/findserver) is passive by default and
runs an active probe only when the user asserts authorisation and gives a contact.
