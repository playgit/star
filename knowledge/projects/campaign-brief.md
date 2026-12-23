---
kind: project-brief
title: Campaign briefing tool
project: campaign-brief
sessions_through: 2026-12-23
generated: 2026-12-23
---

## What it is

The Campaign briefing tool lets a marketer in Retention brief a campaign once (campaign, audiences,
activities, schedule, creative request). It gives MarkOps one consolidated brief to build from and
makes the matching tickets in Jira. It is the multi-user rebuild of a colleague's single-file
prototype: an Express API, a Next.js web app, PostgreSQL and a pure TypeScript brief engine, running
on DLCP at Silver tier.

## Evolution

A 30-session roadmap began on 12 November 2026, mostly under autopilot, and grew to 45. It cloned
the platform from Clarity, recorded the prototype's answers for 17 fixture briefs and rebuilt the
engine against them, then added the screens, roles and a submit workflow with frozen versions. The
app was on DLCP on the first day and at 1.5.0 by the fourth, after 1.4.0 failed on a migration.

Twelve more roadmaps were finished by 11 December, most of them answering the teams who use the
tool. Retention's lists brought bonus approvals, reading limited by brand and worked-out maximum
payouts. MarkOps' review of 24 November turned the send summary into the grid they build from. An
eleven-session full check hardened the API and the screens, the creative request gained tiers with
turnaround dates, and the prototype was retired.

December was about Jira. MarkOps had found the tool's CSV export about 32% usable for one real
campaign, so between 4 and 7 December it gave way to Push to Jira, which makes and updates the
tickets itself, including the Creative team's. Pushes on 9 December failed, and three releases from
9 to 14 December taught the push to carry on where Jira lacks a field or a value; the second also
brought pack 10, which asks briefers less.

## Key decisions

- **The prototype as yardstick, then as a frozen record**: every engine result was compared byte for
  byte with its output, and each deliberate difference was listed and tested. Once those answers
  were stored, the prototype was deleted and the tests replay the record.
- **Packs are generated and frozen once released**: each is derived in code from the last and briefs
  migrate on read, so a version keeps the words it was submitted under while packs 2 to 10 were
  added.
- **Each person's own Jira token, used only on a push**: MarkOps ruled out a service account because
  every ticket must carry a person's name. Approval alone sends nothing to Jira.
- **A push makes what Jira will take**: a missing field goes into the ticket's description and a
  refused ticket waits with its reason, because one bad value used to stop the whole push.
- **Questions go out before plans**: each batch of feedback becomes one sheet with options and a
  recommendation, so no session builds on a guess.

## Current state

Release 1.18.0, on pack 10, has been live since 14 December. Its candidate passed 8,268 tests, 217
end-to-end tests and the upgrade probe added after 1.4.0 failed. A test push on 10 December made
three tickets, held two on a retired value and left four waiting behind them; 1.18.0 lets an admin
match such values.

## Open threads

- Retention's feedback of 23 December is planned as eight sessions and one release. Three sessions
  can start now; three others wait for answers.
- A roadmap for the VIP and Conversion teams, in two releases, is on hold until five questions are
  answered.
- The website schedule and the Creative team's own changes, on hold since November, moved to a
  separate plan that still waits on people. The tiers and the team's tickets were built without
  them.
