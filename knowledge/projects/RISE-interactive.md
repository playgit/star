---
kind: project-brief
title: RISE Interactive
project: RISE-interactive
sessions_through: 2026-11-12
generated: 2026-11-16
---

## What it is

RISE Interactive is the web application for the RISE (Rapid Innovation in Software Execution)
Framework. A person picks their role, assesses themselves against its AI-maturity behaviours (six
dimensions, five levels) and gets a recommended lesson track; admins read results by role, team
and organisation, and super admins run assessment rounds that end in a snapshot email. It carries
29 roles on a Next.js, Prisma and PostgreSQL monorepo and feeds AI Hub its module catalogue.

## Evolution

The history opens in February 2026 with a working app and a workshop built on "RISE Mini", a copy
with planted bugs. July brought a "Silver adaptation" to the corporate platform standard
(monorepo, ECS logging, Zod validation, a Helm chart), a public landing page with a GPU-backed
lesson chat, and Exchange email.

From August most work was content: marketing, HR, Build and Run infrastructure, analytics and, in
October, IT-service and security roles. The CIO rollout drove team scoping with per-vertical admin
access and a role explorer with job-title search.

A pilot with the CIO's AI champions (26 registered, 17 assessed) showed the admin analytics were
unreadable. The resulting roadmap corrected the figures and added help, then in November built
assessment rounds, reminder and snapshot emails, a learner `/snapshot` page and a rule that opting
in to Levels 4–5 only raises a score; a pre-release pass hardened the sender. On 12 November a
content refresh began with Software Engineering: 60 behaviours became 30 and its lessons grew to
60.

## Key decisions

- **Build vs Run, not one wide DevOps role** — Platform Engineering was the old DevOps role,
  shelved because without lessons it returned Foundation-only recommendations, so both roles
  shipped at full parity.
- **Admin scope is a ready-made `userWhere` fragment** — no route can forget the team clause, and a
  source-text test fails any that does. A team grant later replaced a lead's domain scope: leads
  ran teams staffed from other organisations and saw nobody.
- **Fix the numbers before explaining them** — the pilot's confusion traced to defects (0–5 scores
  against 0–1 cut-offs, N/A in a denominator), so one stage helper and one thresholds module feed
  screens, help, guide and emails.
- **Snapshot emails use words, never numbers, and go exactly once** — low scores demotivate and
  high ones breed complacency, and groups under five are suppressed. A one-row SQL claim
  (`FOR UPDATE SKIP LOCKED`) guards each send, because a sent email cannot be recalled.
- **Content is generated from a design spine by script, and rewrites keep slugs** — text is
  copied verbatim and swap-tested against neighbouring roles, kept slugs preserve completions,
  and reset migrations orphan old answers instead of re-pointing them.

## Current state

Version 4.6.0 (rounds and snapshot emails) is cut with a deploy runbook. 4.7.0, the Software
Engineering refresh, sits on the `content-refresh` branch: 870 behaviours and 1,063 lessons in 351
modules, 2,055 passing tests, clean lint. It deploys to the corporate Kubernetes platform (DLCP)
through a manual, change-approved job; nothing from November is pushed or deployed.

## Open threads

- The 4.6.0 release: copy sign-off, push, the DLCP deploy, a first real Exchange send and the
  rescore there. The rollout lead still owes the first round's dates and audience.
- Review and merge the Software Engineering refresh behind its three deploy gates, then scaffold
  Wave 2 (Business Analysis, Business Process Management, Foundation).
- Undecided: refusing a round delete while its send lease is held. The snapshot HTML is untested
  in a real Outlook client.
- Recorded, not fixed: an L4/L5 chain-unlock gap and a silent-loss path in the assessment save.
