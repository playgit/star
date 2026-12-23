---
kind: theme
title: Privacy and security by design
generated: 2026-12-23
---

Across the portfolio, privacy and security are built into the mechanism rather than left to
convention.

[Clarity](/projects/action-tracker) is the fullest example, because it reads people's mailboxes. Its
design names a database administrator as the adversary: every record has its own data key bound to
its row, credentials are bound to the Exchange endpoint they were tested against, session tokens are
stored only as hashes, and logs accept allowlisted fields only. Its confidentiality check drives the
whole app over HTTP, then searches database dumps, logs, queues and metrics for every planted
string. When the app gained a browser extension in December, the fence came before the first
feature: a build check admits only a fixed list of read requests, chat and wiki pages are read in
the person's own browser, and the server never contacts either site.

[Star](/projects/star), this dashboard, redacts hostnames and people's names in its write path, and
a guard refuses any push that would leak a listed one; the list itself is kept out of git, because
committing it would publish the names. [RISE Interactive](/projects/RISE-interactive) hands every
analytics route a ready-made scope and fails a source-text test if a route skips it. Its snapshot
emails describe results in words rather than scores and never compare groups under five.
[Compass](/projects/gods-eye)'s harness writes drafts only to wiki pages it owns, and the AI
sessions that improve it read transcripts and comments only as masked copies.

Newer projects carry the idea further. [Translate](/projects/translate) holds uploads in memory
because its promise is that user documents never reach a disk. On the [gx10](/projects/gx10), AI
agents get computers of their own behind a filter that allows one exact container shape, a proxy and
a host firewall, and all 44 forbidden calls were refused. [The mask](/projects/mask) is a small new
program that lets a cloud coding assistant work on private files without seeing the names in them,
and refuses a file when it cannot account for every letter.

Earlier, [AI Gateway](/projects/ai-dmz) obfuscates personal data before a prompt reaches any
provider. [Sovereign Translate](/projects/sovereign-translate) deleted its own GET endpoints because
query strings leak into logs.  [findserver](/projects/findserver) is passive by default and runs an
active probe only when the user asserts authorisation and gives a contact.

It also reaches how AI is taught. The starter in [Kill the vibe](/projects/kill-the-vibe) makes an
AI tool refuse real data, connections to company systems and passwords, and offer made-up data
instead.
