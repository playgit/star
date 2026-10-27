---
kind: project-brief
title: Action Tracker
project: action-tracker
sessions_through: 2026-10-26
generated: 2026-10-27
---

## What it is

Action Tracker reads a person's own Exchange inboxes, across several mailboxes, works out what
each email is asking of them, and presents one reviewed list of actions, each with the verbatim
quote it came from. The case it exists for is the forwarded thread with a one-line ask. It is
multi-user with no team view, makes its model calls to the on-prem GPU platform (Wanda), and runs
as an Express API and worker, a Next.js web app and PostgreSQL, deployed for a pilot on the
corporate Kubernetes platform (DLCP).

## Evolution

The 18-session V1 roadmap ran on 1 October 2026, much of it headless under autopilot: a fake
Exchange to build against, envelope encryption, the EWS client, a Postgres-backed queue, a
pipeline that segments threads and finds forwards, two model passes checked in code, review with
reason-coded corrections, a learning loop over past corrections, filing, retention and a
confidentiality proof. An independent review the next day became an eleven-session fix roadmap,
and colleagues began a trial on the devserver.

Through October it gained authenticator-code sign-in, dark mode, self-registration with an
admin-set code, and a narrated landing film. From mid-October the work turned to deployment: a
Silver audit found the stack already conformed, so a roadmap adapted the chart to DLCP, added a
bootstrap admin code and rehearsed on a local cluster shaped like DLCP. The latest roadmap turned
the pilot users' nine requests into code.

## Key decisions

- **The model's answer is checked in code, and nothing is silently dropped.** Each action's
  evidence quote must appear in the segment it names, and its title must use a telling word from
  the email itself; anything that fails goes to review, flagged. A first word-list version let
  about fifty vague titles through, so it was rebuilt around that grounding.
- **The design treats a database administrator as the adversary.** Every record has its own data
  key bound to its row, credentials are bound to their Exchange endpoint, session tokens are
  stored only as hashes, and logs take allowlisted fields only. A confidentiality check searches
  dumps, logs, queues and metrics for every fixture string, and must first catch a planted one.
- **A rejected password is sent exactly once.** One mailbox gateway is the only path from a
  stored credential to Exchange, and the rule is enforced in four independent places.
- **Authenticator codes, with SSO parked rather than deleted.** They replaced one shared trial
  account.
- **Deploy as-is first, tighten later, and rehearse everything locally**, because nobody can see
  pods or logs on DLCP. Secrets were sealed before the first deploy, so no plain value reached git
  or a job log.

## Current state

Release 1.4.0 runs on DLCP with egress locked to the Exchange and GPU hosts and 13 alerts, each
with an SOP; a real mailbox syncs and extracts. The pilot changes (a waiting-on tally, Cc
awareness, SuccessFactors and Confluence notices read without a model call, new prompt versions)
are complete but unreleased. About 2,900 API and 930 web tests, 63 end-to-end tests and the
confidentiality check pass.

## Open threads

- The real-model evaluation has not been run; it gates the pilot release, after which the nine
  requests are walked through with the pilot users.
- Alerts fire only in Prometheus until the platform team says how the channel reaches a person.
- Hardening waits on other teams.
- Whether the pilot needs corporate SSO for a second factor.
