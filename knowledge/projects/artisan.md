---
kind: project-brief
title: "ArtisanX: the enterprise stack, built to work with AI"
project: artisan
sessions_through: 2026-11-10
generated: 2026-11-16
---

## What it is

ArtisanX is the planning workspace for the group's enterprise technology stack over the next
decade: one sovereign, on-premises platform of shared services on which every internal and
customer-facing application is built, with AI integrated throughout. The repository holds the
thinking, not product code: discovery, architecture, NFRs, a decision log and an interactive
review site. Its first wave is Artisan, the programme that exits Jira, Confluence and Bitbucket
before Atlassian's Data Center end of life (read-only from 28 March 2029).

## Evolution

The record starts on 29 October 2026, with four sessions in one day. An alignment roadmap turned
the owner's answers and a head-of-architecture conversation into cited evidence: seven
experiences, 64 use cases each with a verified source, and two platforms on one core. The review
site's data was reshaped around those experiences, and the site went live on the dev server at
`:3200`. The same day, a reframe widened the workspace from the Atlassian exit to the whole
enterprise stack, making Artisan its first wave. The roadmap closed by building the site's editing
loop: every text editable in place as an append-only overlay with history and revert, plus scripts
that fold a review round's edits back into the JSON.

On 10 November, conversations with the CEO and the CIO produced a Commander's Intent, drafted in
four versions. It changes the order of work, not the destination: value first, a thin enterprise
contract, and no long foundational phase. The principles, outline and site were amended to match.

## Key decisions

- **A thin contract with a gate at promotion (DEC-019), over a mandatory contract from day one or a
  registry with no gate** — teams that take the initiative are not blocked, while anything the
  enterprise comes to depend on still converges.
- **Value first (DEC-020), over shared core first or the Atlassian exit first** — budgeting, then
  headcount, each adopted from an application a team has already built, because fixing planning
  is worth more than a year of licence fees. The seven experiences on one core stay the
  destination.
- **Ids are never renamed (DEC-021)** — principles are amended in place, as ids are comment keys.
- **Owner figures are planning assumptions, not facts (DEC-014)** — headcount and organisation
  counts appear as "about", attributed, and are kept out of the diagrams, where they read as facts.
- **Sparse, blobless clone of `site/` on the dev server** — interview material and people's names
  never reach the box, and `git pull --ff-only` deploys still work.

## Current state

The review site runs on the dev server with the editing loop verified live. The repository is
ahead of it: the Approach tab's new groups (ways of working, the enterprise contract, the path) and
questions Q-23 to Q-26 are not deployed. DEC-019 to DEC-021 are proposed, not ratified, and the
site marks their answers "Proposed" or "Partly". The comments volume has no backup (the devserver
backup timer was never installed), so exports after each review round are the backup.

## Open threads

- Redeploy the site and record it in poc-server, then send the drafted email to the CEO with
  version 4 of the intent attached.
- Ratify DEC-019 to DEC-021 and settle Q-23 to Q-26 and the intent's open points with the CEO, the
  CIO and the head of the CTO group, who meet in the week of 16 November.
- Synthesise the CEO and CIO conversations by role, write a new handover, and file or drop the
  untracked `input/` folder.
- Write enterprise contract version 1, as a page and as a starter file for AI coding tools.
