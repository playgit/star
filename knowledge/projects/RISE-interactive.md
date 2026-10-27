---
kind: project-brief
title: RISE Interactive
project: RISE-interactive
sessions_through: 2026-10-20
generated: 2026-10-27
---

## What it is

RISE Interactive is the web application for the RISE (Rapid Innovation in Software Execution)
Framework. A person picks the role that matches their work, assesses themselves against its
AI-maturity behaviours (six dimensions, five levels) and gets a recommended lesson track; admins
read the results by role, team and organisation. It carries 29 roles, from software and data to
marketing, HR and security, on a Next.js, Prisma and PostgreSQL monorepo, and feeds its module
catalogue to the sibling AI Hub.

## Evolution

The history opens in February 2026 with a working app in feature-and-fix mode, plus a two-hour
AI workshop built on "RISE Mini", a cut-down copy with planted bugs. In April it gained a public
module catalogue for AI Hub. July brought an eight-session "Silver adaptation" to the corporate
platform standard (monorepo, ECS logging, Zod validation, soft delete, a Helm chart), a public
landing page with a lesson chat on the internal GPU, and Exchange email.

From August most work was content, run as roadmaps: marketing and HR roles; a client's "add a
DevOps role" request, which became separate Build and Run roles; analytics and data-science
roles; and, in October, four IT-service and security roles. The CIO rollout drove the platform
side: team scoping with per-vertical admin access, then pickers that grew into a role explorer
with job-title search. In
October a pilot with the CIO's AI champions (26 registered, 17 assessed) showed that the admin
analytics could not be read, which started an analytics-and-benchmark roadmap.

## Key decisions

- **Two sharply scoped roles split on Build vs Run, not one wide DevOps role.** The existing
  Platform Engineering role was the old DevOps role, shelved because without lessons it returned
  Foundation-only recommendations. Both shipped at full parity (30 behaviours, 30 maturity cells,
  36 lessons), inactive until their tracks landed.
- **Admin scope is a ready-made `userWhere` fragment handed to every calculator**, so no route can
  forget the team clause, and a source-text test fails any route that skips it. A team grant later
  replaced, rather than narrowed, a lead's domain scope: leads run teams staffed from other
  organisations and had seen nobody.
- **Fix the numbers before explaining them.** The pilot's confusion traced to defects (0–5 scores
  graded against 0–1 cut-offs, N/A answers in a denominator, one answer shown as 100% Critical),
  so one stage helper and one thresholds module now feed the screens, the help text and a
  test-pinned admin guide.
- **Content is generated from a design spine by script, not retyped**, so behaviour text is
  verbatim; each role is swap-tested against its neighbours, and parallel writers work from one
  brief with worked figures recomputed.
- **Rewritten lessons keep their slugs**, so learners' completions survive a content refresh.

## Current state

Version 4.5.0 holds 29 active roles, 900 behaviours and 1,056 lessons in 350 modules; 1,459 unit
tests pass and lint is clean. The first analytics phase (corrected figures, on-screen help, an
admin guide) is complete and releasable. The app runs on the corporate Kubernetes platform
(DLCP), deployed by a manual, change-approved pipeline job; the latest work is committed but not
pushed.

## Open threads

- Phase B: super-admin assessment rounds and a private "Your RISE snapshot" email (stages in
  words, no numbers, groups under five suppressed), planned as 4.6.0. The first round needs the
  rollout lead's dates and audience.
- Push and deploy, then load the real CIO team taxonomy over the placeholder one.
- A human review of the drafted role-explorer content: 109 job titles and 34 "Not quite?"
  pointers.
- Recorded, not fixed: an L4/L5 chain-unlock gap and a silent-loss path in the assessment-save
  route.
