---
kind: project-brief
title: Clarity (Action Tracker)
project: action-tracker
sessions_through: 2026-10-28
generated: 2026-11-16
---

## What it is

Clarity (still `action-tracker` in code and deployment) reads each signed-in person's own
Exchange inboxes, works out what each email asks of them, and keeps one reviewed list of
actions, each with the verbatim quote it came from. It was built for the forwarded thread with a
one-line ask. It is multi-user with no team view, calls the on-prem GPU platform (Wanda), and runs
as an Express API and worker, a Next.js web app and PostgreSQL on the corporate Kubernetes
platform (DLCP).

## Evolution

The 18-session V1 roadmap ran on 1 October 2026, much of it under autopilot: a fake Exchange,
envelope encryption, an EWS client, a Postgres queue, forward detection, two model passes checked
in code, reason-coded review, a learning loop, filing, retention and a confidentiality proof. An
independent review became an eleven-session fix roadmap while colleagues trialled the app.
October then added authenticator-code sign-in, dark mode, self-registration and a landing film.
Mid-month the chart was adapted to DLCP and rehearsed locally, and releases 1.3.0 and 1.4.0 went
live. The last week turned the pilot users' nine requests into code, ran an eleven-session UX
roadmap (longer sign-in, clearable flags, restore, AA contrast, shortcuts), held a readiness review
before more people join, and replaced the film with a narrated guide whose headline avoids the word
email, because Clarity may later read more than mail.

## Key decisions

- **The model's answer is checked in code, and nothing is silently dropped** — each evidence quote
  must appear in its segment and each title must use a telling word from the email, or the action
  goes to review, flagged. A word-list check let about fifty vague titles through, so it was
  rebuilt around grounding.
- **Each record has its own data key, bound to its row** — the design names a database
  administrator as the adversary, so credentials are bound to their Exchange endpoint and session
  tokens are stored as hashes.
- **A rejected password is sent exactly once** — each retry is a failed sign-in on the person's
  Exchange account, so one gateway is the only path to Exchange, and the rule now holds per
  account across mailboxes and in the browser.
- **Authenticator codes, with SSO parked rather than deleted** — they replaced a shared trial
  account.
- **Deploy as-is first and rehearse locally** — nobody can see pods or logs on DLCP, so the chart
  is checked at render time and installed on k3d first, and a bootstrap code makes the first admin
  because there is no `kubectl exec`.

## Current state

Sessions last verify release 1.4.0 on DLCP: egress locked to Exchange and GPU hosts, 13 alerts
with SOPs, a real mailbox syncing. The later work is on `main`, with the push to `dlcp-main` left
to Kam. The readiness review found no cross-user path but an app sized for one person, so DLCP now
runs three workers. The last gates passed 75 end-to-end tests and the confidentiality check.

## Open threads

- The real-model eval (`pnpm eval --model http`), which gates the release, and the by-hand checks
  on real Exchange are unrecorded, and CI runs no tests.
- After release, walk the nine requests and the UX changes with the pilot users.
- The guide film's narrator model shuts down on 6 January 2027; after that it can be re-rendered
  but not re-voiced.
