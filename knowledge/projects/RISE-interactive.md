---
kind: project-brief
title: RISE Interactive
project: RISE-interactive
sessions_through: 2026-12-10
generated: 2026-12-23
---

## What it is

RISE Interactive is the web application for the RISE (Rapid Innovation in Software Execution)
Framework. A person picks a role, assesses themselves against its AI-maturity behaviours (six
dimensions, five levels) and gets a recommended lesson track; admins read results by role, team and
organisation, and super admins run assessment rounds that end in a personal snapshot email. It
covers 29 roles on a Next.js, Prisma and PostgreSQL monorepo and feeds AI Hub its module catalogue.

## Evolution

The history opens in February 2026 with a working app. Spring added admin analytics and a workshop
on "RISE Mini", a copy with planted bugs. July adapted it to the corporate platform's Silver
standard (monorepo, ECS logging, Zod validation, a Helm chart) and added a public landing page with
a GPU-backed lesson chat.

From late August to October most work was content: marketing, HR, infrastructure, analytics and IT
security took the active roles from 12 to 29, each new one with 30 behaviours and 36 lessons. For
the CIO rollout, September added team scoping, so leads see only their own teams.

A pilot with the CIO's AI champions (26 registered, 17 assessed) showed admins could not read the
analytics. October corrected the figures and added on-screen help, and 4.6.0 in November built
assessment rounds with reminder and snapshot emails. 4.7.0 began a content refresh, taking Software
Engineering from 60 behaviours to 30 and from 53 lessons to 60. On 10 December twelve sessions let
super admins safely delete an unsent round and test its emails (4.9.0), then edit its wording until
the first full send locks it (4.10.0).

## Key decisions

- **A role ships only with its lessons** — the old DevOps role was shelved because, without a
  track, it returned Foundation-only recommendations. It became Platform Engineering (Build) beside
  a new Infrastructure & Operations (Run), and new roles stay inactive until their lessons exist.
- **Admin scope is one ready-made `userWhere` filter** — a source-text test fails any route that
  skips it, because the omission would compile and return organisation-wide data. A team grant
  replaces a lead's email-domain scope: leads whose teams came from other organisations saw nobody.
- **Fix the numbers before explaining them** — the pilot's confusion traced to defects (0–5 scores
  against 0–1 cut-offs, N/A in a denominator), so one stage helper and one thresholds module feed
  screens, help, guide and emails.
- **Snapshot emails use words, and go once** — low scores demotivate and high ones breed
  complacency. Sends are claimed in SQL, because an email cannot be recalled, and the statements
  are raced on a real Postgres: one judged safe on paper failed 19 of 25 races before the fix.
- **Content comes from a design spine, and rewrites keep slugs** — scripts copy behaviour text
  verbatim, kept slugs preserve completions, and reset migrations orphan old answers instead of
  re-pointing them at new questions.

## Current state

4.9.0 and 4.10.0 are finished on `main`, neither pushed nor deployed. The corporate Kubernetes
platform (DLCP) appears to run 4.8.0: the logs plan 4.9.0 as one migration on top of it, but none
records 4.8.0's release or a first real round. The last gate passed 2,542 unit tests and 32 of 33
end-to-end tests, the exception a known flake. The 29 roles carry 870 behaviours; the 1,063 lessons
all teach Levels 1–3.

## Open threads

- Kam's release of 4.9.0 and 4.10.0: back up, push, get the change approved, deploy while no round
  is sending, then check each round's wording.
- Kam has yet to read the sample emails and see a test arrive in a real mailbox.
- Waves 2 to 4 of the content refresh, Business Analysis first; no log shows them started.
