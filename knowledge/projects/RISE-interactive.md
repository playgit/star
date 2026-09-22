---
kind: project-brief
title: RISE Interactive
project: RISE-interactive
sessions_through: 2026-09-20
generated: 2026-09-21
---

## What it is

RISE Interactive is a web application for the RISE (Rapid Innovation in Software Execution)
Framework, letting an organisation assess, track and improve AI maturity role by role. Each role
carries behaviours across six dimensions and five levels, a maturity matrix, a training track and
analytics over the results. It now holds 22 active roles, 690 behaviours, 660 maturity cells and
798 lessons across 264 modules, on a Next.js + Prisma + PostgreSQL monorepo.

## Evolution

It entered this period already working, in feature-and-fix mode: analytics filters, CSV exports,
a role × dimension scorecard, assessment bug fixes. In April it grew a public API so a sibling
"AI Hub" app could consume the module catalogue. An eight-session "Silver adaptation" roadmap
then lifted it to the corporate platform standard (monorepo, ECS logging, Prometheus, Zod, soft
delete, a Helm chart proved on k3d), with a CI/CDP pipeline stalled on corporate access. Content roughly doubled
alongside, from Business Process Management through marketing and HR families, plus an
Exchange/EWS email transport and a public landing page with GPU-backed lesson chat. A nine-session
team-scoping roadmap then added a team taxonomy, per-vertical scoped admin access, lesson feedback
and a CSV round trip; a follow-up put the registration team picker behind a super-admin flag. The
latest arc turned a client's "add a DevOps role" request into an eight-session roadmap that split
infrastructure work on Build vs Run: a new Infrastructure & Operations role and a revived,
rewritten Platform Engineering role, each with a full 36-lesson track, closed out with a
wiki-ready overview of the two.

## Key decisions

- **Two sharply scoped roles split on Build vs Run, not one wide DevOps role** — Platform
  Engineering already existed as a shelved DevOps role with no lessons, so a new wide role would
  have overlapped it almost entirely. Both shipped at full parity, because a role without a lesson
  track returns Foundation-only recommendations, which is why Platform was shelved.
- **Rewritten Platform behaviours and cells get fresh rows via reset migrations** — the seed upserts
  behaviours by position, not text, so an in-place rewrite would silently re-point old answers at
  new questions; orphaning them is the repo's established safe pattern.
- **The registration team picker defaults off and a stale `teamId` is dropped, not rejected** —
  the flag is a readiness switch while the real taxonomy is provisional, not a security boundary.
- **Analytics scope is a ready-made `scope.userWhere` fragment handed to every calculator**, so a
  route cannot forget the team clause.
- **The two-level team depth ceiling is a database trigger**, because a CHECK constraint cannot see
  the parent row.

## Current state

The assessment engine, training hub, public landing, scoped admin analytics, exports, lesson
feedback and team management all work; 1041 unit tests pass, lint and build are clean, and a
`roleConsistency` test guards seed-data drift. The app runs in Docker on an internal server and
serves the AI Hub. The Infrastructure & Operations work sits on its own branch, awaiting merge and
push on request. The Kubernetes/DLCP path is authored and locally verified but not deployed.

## Open threads

- Merge the infrastructure branch, after a human read of the headless-authored spine, behaviours
  and cells and a review of the two Platform reset migrations; publish the wiki page.
- A role-agnostic L4/L5 chain-unlock gap shows all advanced behaviours despite a phase-1
  "Not yet"; a stale `behavior_roles` row gives UX/UI Design a 31st behaviour.
- The real CIO team taxonomy has not landed, lead grants are unprovisioned and the registration
  picker is off everywhere.
- The CDP pipeline and DLCP deploy remain blocked on external access.
