---
kind: project-brief
title: "Kill the vibe: how to play with AI like an adult"
project: kill-the-vibe
sessions_through: 2026-12-08
generated: 2026-12-23
---

## What it is

Kill the vibe is a one-hour training session, planned for 9 December 2026, for staff who have just
been given Claude and want to build apps with it. The repo holds everything the hour needs: a timed
run of the hour, slides, a demo script with an offline fallback, a two-page handout, a follow-up
note, made-up company data, and a starter that gives an AI coding tool nine house rules. The example
throughout is a team leave planner.

## Evolution

The kick-off came out of the [PLUTO v2](/projects/pluto-v2) work on 7 December, and a nine-session
roadmap ran the same day. It wrote the shared wording and the checks, then tested the starter in
twelve headless runs: all nine attempts to use real data, connect to a company system or hand over a
password were refused with the rule named, and all three harmless requests went ahead. The demo, a
handout, an install check in throwaway home folders and the slides followed.

Kam ran that demo on 8 December and found that it read as "executing prompts made by a skill that
isn't in the demo". The hour was rebuilt the same day, in ten more sessions, around one flow: Idea,
Show, Spec, Plan, Build, Keep. That needed new tools, so the work also shipped two plugin releases
in [cc-star-skills](/projects/cc-star-skills): planning 1.10.0, which can keep a living spec, a
decision register and a change log, and `flow` 0.1.0, four skills adapted from a public MIT-licensed
set. Autopilot then built the leave planner in its own container, from its spec, in two rounds.

## Key decisions

- **One flow on one app, end to end** — the first demo hid where its prompts came from, so every
  step in the new hour is done by a tool the room can install.
- **Plan and build are shown made earlier** — writing the plan alone took about 15 minutes, so the
  first three steps run live and the room then reads the files of a finished project.
- **Shared lines are held once and checked** — the talk, the slides, the handout and the starter all
  carry wording from one file, and `check.sh` fails if a copy differs, a timing overruns its slot or
  a skill named on the day is not live.
- **Every demo step has an offline fallback** — each step names a section of a page that loads
  nothing from the network, and a script proves both.
- **Cut lines rehearsed in advance** — one row of the live part overran on the full path, so the
  shorter wording was tested too and is what that row uses.

## Current state

The material is finished: both roadmaps are complete and the strict check passes with nothing
skipped. In the last rehearsal the plugins installed in seconds, three designs took 97 seconds, and
both forbidden requests were refused in 6 seconds each. The made-earlier planner has 14 passing
tests, a dated first release and a second round built on top, from 48 minutes of Claude's time. The
last log is from the day before the training, so nothing here records how the hour went.

## Open threads

- Kam's own steps before the hour: two timed rehearsals, a recording and the install links.
- After it: add the recording and wiki links to the follow-up note, and fill in what the day taught.
- The fix that lets `/pluto-start` scaffold on a Mac sits on an unpushed portal branch, and its
  Windows script has not been tried on Windows.
- Both roadmaps are ready to archive.
