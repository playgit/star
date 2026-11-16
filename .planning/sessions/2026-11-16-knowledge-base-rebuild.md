# Session: Knowledge base rebuild through 16 November

**Date:** 2026-11-16
**Branch:** main

## Summary

Brought the copilot's knowledge base up to date with the three weeks since the 27 October rebuild.
The morning's ingest (10:21) and enrich (10:22–10:23, three new Campaign briefing tool sessions,
ids 1789–1791) left `data/star.db` at 1,700 sessions, all enriched. `/build-knowledge`'s staleness
scan (`knowledge:stale --json`, `minSessions` 5) found 6 stale briefs, 2 missing and 32 fresh. All 8
were rewritten from their projects' full histories, which were dumped from the DB to the scratchpad:
RISE-interactive, action-tracker, ai-hub, gods-eye, poc-server and star, plus first briefs for
artisan and campaign-brief. Every writer agent worked from one shared brief spec. Then the run
regenerated the overview (now through 16 November, with a November paragraph), the FAQ (15
questions, down from 16) and all ten themes. `npm run redact -- --people-files knowledge/` reports 0
listed names, and `npm run knowledge:sync` loaded the docs at 10:42. `knowledge:stale` now reports
40/40 briefs fresh, and the `knowledge` table holds exactly the 52 docs on disk. **Not shipped:**
neither `embed` nor `push:db` has run (`embed --dry-run` shows 100 pending chunks), so the devserver
still serves the 27 October knowledge.

## Changes

- `knowledge/overview.md`: regenerated. It now covers 1,700 sessions over 236 active days, from
  December 2025 to 16 November 2026, and 121 non-fork projects (74 with sessions). The October
  paragraph now counts 291 sessions. A new "November 2026: the platform pays off" paragraph covers:
  - the Campaign briefing tool's 49 sessions in five days, on a clone of Clarity's platform;
  - Compass's Vitals harness;
  - RISE Interactive's assessment rounds;
  - ArtisanX's Commander's Intent;
  - auto-ontology.

  The position "Delivery is planned in gated sessions" gave way to "Rebuilds are proven against what
  they replace". "Current focus" was rewritten around releases and people still being waited on, and
  it includes poc-server's backup timer, which was never installed.
- `knowledge/faq.md`: regenerated, now 15 questions (it was 16). "How much do projects build on each
  other?" was added. "How are claims about AI quality checked?" and "What distinguishes this body of
  work overall?" were dropped.
- `knowledge/projects/artisan.md` (new): "ArtisanX: the enterprise stack, built to work with AI".
  5 sessions, 2026-10-29 → 2026-11-10.
- `knowledge/projects/campaign-brief.md` (new): "Campaign briefing tool", 49 sessions,
  2026-11-12 → 2026-11-16. Release 1.5.0 has been live on DLCP since 15 November. The brief notes
  that `campaign-brief-release` is a separate project row holding copies of the first three logs.
- `knowledge/projects/RISE-interactive.md`: 109 sessions, through 2026-11-12 (was 2026-10-20). It
  adds assessment rounds with snapshot emails (4.6.0, cut but not pushed) and the 4.7.0 content
  refresh on `content-refresh`.
- `knowledge/projects/action-tracker.md`: 118 sessions, through 2026-10-28 (was 2026-10-26). The
  title changed from "Action Tracker" to "Clarity (Action Tracker)", following the project's DB name.
- `knowledge/projects/ai-hub.md`: 31 sessions, through 2026-11-10 (was 2026-07-06). The title
  changed from "ai-hub" to "AI Hub".
- `knowledge/projects/gods-eye.md`: 57 sessions, through 2026-11-12 (was 2026-10-12). It adds the
  Vitals harness, 10 of its 12 sessions built.
- `knowledge/projects/poc-server.md`: 6 sessions, through 2026-10-29 (was 2026-09-06). The title
  changed from "poc-server" to "poc-server / devserver-reaper".
- `knowledge/projects/star.md`: 41 sessions, through 2026-10-27 (was 2026-10-14).
- `knowledge/themes/*.md` (all ten): regenerated at 347–393 words each. The set of themes is
  unchanged. Projects linked for the first time:
  - campaign-brief, in ai-assisted-development, deployment-and-operations, enterprise-apps and
    measurement-and-evaluation;
  - artisan, in corporate-ai-adoption, facilitation-and-serious-games and privacy-and-security;
  - gods-eye, in knowledge-pipelines, measurement-and-evaluation and privacy-and-security;
  - auto-ontology, in measurement-and-evaluation and self-hosted-ai-infrastructure.

  Links dropped:
  - ai-registry and ma-crm, from ai-assisted-development;
  - RISE-TWS, from corporate-ai-adoption;
  - transmeet-server, from deployment-and-operations and knowledge-pipelines;
  - RISE-interactive and summit, from enterprise-apps;
  - findserver, from measurement-and-evaluation;
  - sls-2026, from privacy-and-security.

  speech-and-meetings has the same links as before.
- `.planning/sessions/2026-11-16-knowledge-base-rebuild.md` (new): this summary.

## Decisions & Rationale

- **Only the 8 stale or missing briefs were regenerated.** That is the skill's rule without
  `--force`. The 32 fresh briefs already cover every session in their projects.
- **The writers read whole histories, never samples, under one shared spec**, the same method as on
  27 October. The spec's rules:
  - write only your own file;
  - no DB writes and no git;
  - no names except Kam's, and no hostnames;
  - run the people check on your own output before reporting.
- **campaign-brief-release has no brief of its own.** It has 3 sessions, below `minSessions` (5),
  and they are copies of campaign-brief's first three logs. The campaign-brief brief explains the
  duplicate row instead, and that project's history was dumped alongside it for context.
- **Two unclassified candidates were left as written.** "clarity" (7 hits, the product name) and
  "atlassian" (the vendor) are not people.

## Remaining Work

1. **Review `git diff knowledge/`, then ship it with `npm run knowledge:push`** (sync, embed,
   push:db). `embed --dry-run` shows 100 pending chunks (29 new, 71 changed, 4 removed): the
   knowledge docs plus the chunks for sessions 1789–1791. It needs Wanda and the VPN. `npm run sync`
   does the same and also covers point 2.
2. **campaign-brief archived its roadmap at 12:06 today, after this build.** Its 49 logs moved to
   `.planning/archive/campaign-brief-v1/sessions/`. The next ingest should re-point those rows via
   `planMoves`, keeping their ids, enrichment, chunks and `kg_raw`. Read its move and held report.
3. **`~/_Dev/campaign-brief-release` is gone.** Its 3 rows (1729–1731) are held, so
   `meta.prune_held` reads 3. If the folder was deleted on purpose, run `npm run ingest -- --prune`.
   That makes the campaign-brief brief's sentence about the separate row out of date (a minor fix for
   the next refresh).
4. The body of `knowledge/projects/artisan.md` is 601 words by `wc -w`, one over the skill's
   ceiling of 600. Trim a word if that matters.
5. Optionally, add "clarity" and "atlassian" to `notPerson` in `config/redact-people.local.json` so
   the people check stops flagging them.
6. Outside Star, surfaced by the rebuild: poc-server's daily backup timer was never installed, so
   the devserver has had no backups since 2026-08-17 (see the poc-server brief and the overview's
   "Current focus").

## Resumption Context

Key files to review when picking this up:
- `knowledge/` (the diff to review before shipping)
- `.claude/skills/build-knowledge/SKILL.md`
- `scripts/sync-data.sh`, `scripts/knowledge-sync.ts`
- `scripts/lib/session-files.ts` (move handling for campaign-brief's archived logs)

Suggested opening prompt for next session:
> "The 16 November knowledge rebuild is committed but not shipped. Run `npm run sync`. It should
> ingest campaign-brief's archived roadmap as moves, embed the ~100 pending chunks and push. Check
> the ingest's move and held report for campaign-brief and campaign-brief-release, prune the
> release copy's 3 held rows if its folder was deleted on purpose, and confirm the devserver's
> star.db matches the laptop's."
