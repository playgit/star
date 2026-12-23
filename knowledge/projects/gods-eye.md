---
kind: project-brief
title: Compass (with Vitals)
project: gods-eye
sessions_through: 2026-12-16
generated: 2026-12-23
---

## What it is

Compass is two things in one repo. The demo is a prototype of three ways to run an iGaming
operator's weekly management rhythm, on synthetic data: The Rhythm (meeting-led), Command Centre
(map-led) and The Analyst (chat-led). The Vitals harness (`pnpm vitals`, and since December a local
web app) is in weekly use: it turns the organisation's recorded weekly meetings into a record
checked against the team's wiki, and posts draft action lists there.

## Evolution

The demo came first: a 24-session roadmap built it on 23–24 September 2026, and presenter mode and
self-playing tours followed. In October a dry run of a new meeting format changed the plan: observe
and record the meetings first, and bring Compass in as their log after a go-or-not-yet checkpoint on
1 December.

November built the harness for that: grounded extraction, pairing with the wiki, action lists, a
66-metric canon, the conferencing tool's API and a safe weekly routine. The checkpoint's last
recorded reading was 56 of 87 sessions recorded and written up (64% against a target of 70%); no
session records the call itself.

From 24 November the work turned to the people using the output. The drafts took the wiki's own
shape, a page per brand group with a tab per week, and the meeting owners' 183 comments drove model
trials on 10–11 December, which ended in a new drafting prompt on the same in-house model. The
harness app took ten sessions on 14–15 December, closed by a real weekly run from the page. By 16
December old weeks were archived, an eight-session round of fixes was complete and nine of ten
usability sessions were done.

## Key decisions

- **One app on one core, behind one AI seam**: separate prototypes would drift, so the three
  concepts share data, metrics and stories; a scripted model behind the on-prem one's seam keeps the
  demo working offline.
- **The wiki as the check, not a reviewer**: every extracted meeting counts, matched to the team's
  rows, because only two had been reviewed by hand; reviewed rows win.
- **Posting only adds**: rewriting pages weekly would orphan the owners' inline comments, so a
  posted week stays as it is and a late meeting is spliced in.
- **Change the draft, not the model**: the owners' "not an action" was mostly about what belongs on
  the page, and code had put every commitment in a row, so the draft now selects. Kam ruled out
  cloud models for extraction; the one tried heard fewer of the team's rows.
- **The page decides nothing**: it starts the command line's own commands and answers questions
  through the same code, so the two can't disagree.

## Current state

The weekly run works from the page on real data: on 15 December it took 67 minutes, fetched 13
meetings and posted 101 rows to five group pages. A live run on 16 December ended with no problems
and no defects. Weeks before the latest two are archived: videos removed, transcripts and screens
kept. The last recorded test count is 2,417, all passing. The demo deploys to the devserver as one
Docker container, on the on-prem model.

## Open threads

- **The last usability session**, with Kam: the desktop launcher, then a weekly run with sure
  questions settled automatically.
- **The 21 December run**, which should have moved the archive on a week, is not recorded.
- **The 1 December checkpoint**: its items were still on Kam's list on 16 December. The next build,
  the log, waits on its brief's preconditions.
- **Figures read off dashboard screens**: the pass kept 1 of 21 on a real meeting; how much to keep
  is Kam's choice.
