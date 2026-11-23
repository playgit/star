---
kind: project-brief
title: Campaign briefing tool
project: campaign-brief
sessions_through: 2026-11-19
generated: 2026-11-23
---

## What it is

The Campaign briefing tool lets a marketer in Retention brief a campaign once (campaign, audience
segments, activities, schedule, creative request) and produces one consolidated brief for MarkOps,
with text, workbook and Jira CSV exports. It is the multi-user rebuild of a colleague's
single-file prototype: an Express API, a Next.js web app, PostgreSQL and a pure TypeScript brief
engine, deployed to DLCP at Silver tier.

## Evolution

A 30-session roadmap began on 12 November 2026, mostly under autopilot. The platform was cloned
from Clarity, a parity oracle recorded the prototype over 17 fixture briefs, and the engine was
rebuilt against it. Screens, Central settings, roles and a submit workflow with frozen versions
followed; 1.3.0 shipped on 13 November and 1.5.0, with pack 3 and Mattermost routing, on 15
November. Illustrated guides went to the company wiki, and the roadmap was archived on 16
November. An early release copy of the repo, holding duplicates of the first three logs, has
since been removed.

Three follow-on roadmaps ran from 17 to 19 November. The first, from the Retention team's
feedback, added bonus approvals by retention and fraud approvers, pack 4
(Is Hosted?, several parent segments, earlier campaigns' audience codes, custom attributes with
suggestions, last-digit test splits, one send numbering), per-brand contribution templates,
reading limited by brand, a change summary on resubmission and a redesigned calendar. A second, from
feedback of 18 November, made names open Mattermost chats, added pack 5 (Commercial objective,
total uses), grouped payment methods under Crypto/LCLR or Fiat, and put change summaries into
downloads. The third made pack 6: required bonus dates, free games with one value per spin and a
worked-out maximum payout, and approvals shown one line per bonus with comments.

## Key decisions

- **The prototype is the yardstick** — every engine result is compared byte for byte with its
  recorded outputs, and each deliberate difference is a listed divergence with a test.
- **Packs are generated and frozen once released** — each pack is derived in code from the last
  and briefs migrate on read, so packs 1 to 3 and every parity suite stayed unchanged while 4 to 6
  grew; pack 4 ignores the retired Hosted exclusion rather than a changeset deleting it, because
  an admin-edited section would have kept it.
- **Every edit is a typed operation** — one pure reducer applies it in the browser and on the
  locked row; widening a key's shape (`parentSeg`) or reusing `dep.set` avoided new operation kinds.
- **Another brand's brief answers `404 not_found`** — before any other refusal, so its existence
  is never confirmed to someone outside the brand.
- **Approvals carry over by fingerprint** — a bonus's visible fields, segment and dates are
  hashed, so an unchanged bonus keeps its approval and a changed one is asked again.

## Current state

Release 1.5.0 is the last row in the rollout record, though the upgrade probe runs from 1.7.0 and
1.9.0 tags. The bonus-changes release (pack 6, approvals on one line) passed every gate on 19
November, including 148 end-to-end tests and the k3d rehearsal, and waits for Kam to push and
deploy it.

## Open threads

- Kam's release, then the live smoke test (a free games bonus's maximum, an approval comment
  reaching Mattermost, a name opening a chat) and the after-release list: tell briefers and
  approvers, file payment methods, untick self-approval, republish the wiki.
- Retire `.planning/bonus-changes` with `/archive-roadmap`; `.planning/links-website-creative/`
  is next and waits on people.
- Creative-brief sessions 14 to 16 stay on hold, needing the Creative team's list and open
  questions answered.
- Outbox and import API tests fail now and then under the shared test database.
