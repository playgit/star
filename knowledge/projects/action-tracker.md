---
kind: project-brief
title: Clarity (Action Tracker)
project: action-tracker
sessions_through: 2026-12-14
generated: 2026-12-23
---

## What it is

Clarity (`action-tracker` in code and deployment) reads each signed-in person's own Exchange
inboxes, works out what each email asks of them, and keeps one reviewed list of actions, each with
the verbatim quote it came from. It was built for the forwarded thread with a one-line ask. A
Chrome extension now puts the list in the browser's side panel and turns a Mattermost message or a
Confluence page into a task. It has no team view, and runs on the corporate Kubernetes platform
(DLCP) as an Express API and worker, a Next.js app and PostgreSQL, with models on the on-prem GPU
platform (Wanda).

## Evolution

The 18-session V1 roadmap ran on 1 October 2026 against a fake Exchange: encryption, an EWS client,
forward detection, two model passes checked in code, review, a learning loop, filing and a
confidentiality proof. October then added authenticator-code sign-in, dark mode and
self-registration, and by the 26th release 1.4.0 was live on DLCP. The month closed with pilot
users' nine requests, an eleven-session UX roadmap, a readiness review, and a narrated guide whose
headline avoids the word email, because Clarity might later read more than mail. November's three
logged sessions let people drag tasks into their own order.

December went beyond mail. A 20-session roadmap on 9 and 10 December built the side panel: the
task list in a narrow column, a button on each Mattermost message, a right-click grab on any page,
and tasks drafted from what was grabbed. Every gate passed, yet a code review then listed 19
defects and a walk in Kam's own Chrome found seven more; all but one, never reproduced, were fixed.
Release 1.18.0 went to production on 14 December.

## Key decisions

- **The model's answer is checked in code, and nothing is silently dropped** — each quote must
  appear in the email and each title use a telling word from it, or the action goes to review; a
  word list alone let some fifty vague titles through.
- **Each record has its own data key, bound to its row** — the design names a database
  administrator as the adversary, so credentials are bound to their Exchange endpoint and session
  tokens are stored only as hashes.
- **A rejected password is sent exactly once** — each retry is a failed sign-in on the person's
  account, so one gateway guards Exchange and a refusal stops every mailbox on that account.
- **Deploys are rehearsed locally first** — nobody can see pods or logs on DLCP, so the chart is
  checked at render time and installed on k3d.
- **The extension was fenced before it had a feature** — a build check admits only pinned GET
  reads, made one at a time so a signed-out site is asked once; the server calls neither site.

## Current state

Production runs release 1.18.0, with the extension (1.0.2) installed by hand, not from the Chrome
Web Store. The last gates passed 5,466 unit and integration tests, 132 end-to-end tests and
the confidentiality check. The README still reads "built, pilot pending": what remains is people
and real mailboxes, not code.

## Open threads

- The production walk, by hand with Kam, for what the made-up chat could not cover (Mattermost's
  Threads view, search) and the unreproduced defect.
- The store submission: listing, reviewer demo and privacy text are written, and submitting is
  Kam's step.
- Drafts from grabs are scored only against the fake model; the real-model run is also Kam's.
- The guide film's narrator model shuts down on 6 January 2027, after which the film cannot be
  re-voiced.
