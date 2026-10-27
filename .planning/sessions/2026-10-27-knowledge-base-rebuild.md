# Session: Knowledge base rebuild through 26 October

**Date:** 2026-10-27
**Branch:** main

## Summary

Brought the copilot's knowledge base up to date with five weeks of sessions and shipped it. The
morning's `npm run sync` (ingest 08:12, atlas re-mapped 08:14, graph rebuilt 08:16) left
`data/star.db` at 1,571 sessions, all enriched, embedded and graph-extracted. `/build-knowledge`'s
staleness scan then found 7 stale briefs, 4 missing and 27 fresh. All 11 were rewritten from their
projects' full histories: RISE-interactive, cc-star-skills, gx10-platform, marvin-base, sls-2026,
star and transmeet-server, plus first briefs for action-tracker, findserver, gods-eye and runsheet.
The run also rewrote the overview (now through 26 October, with an October paragraph and a fifth
position on privacy by design) and the FAQ (the same 16 questions, with new evidence). Nine themes
were rewritten, `rapid-prototyping` was retired and `privacy-and-security` added, leaving ten themes
of 320–377 words each. `npm run knowledge:push` shipped it at 13:30 (knowledge:sync → embed →
push:db). The devserver's `star.db` is that 13:30 snapshot, the same byte size as the laptop's, and
its container restarted at 13:31. Afterwards `npm run knowledge:stale` reports all 38 briefs fresh,
and the `knowledge` table holds exactly the 50 docs on disk. The commit also carries a pending hand
edit to `config/portfolio.json` that adds two `skipEntries`.

## Changes

- `knowledge/overview.md` — regenerated: 1,571 sessions over 224 active days, 113 non-fork projects
  (70 with sessions), December 2025 → 26 October 2026. New "October 2026: real rooms and real
  platforms" paragraph (Action Tracker's pilot on the corporate Kubernetes platform, SLS 2026's
  five-day summit, RISE Interactive's CIO rollout, Star's move-aware ingest, cc-star-skills'
  `showcase`, findserver). It adds a fifth position ("Privacy is built into the mechanism") and
  rewrites "Current focus" around releases waiting on an evaluation, a push or an acceptance run.
- `knowledge/faq.md` — regenerated. The 16 questions are unchanged and the answers are re-grounded
  in the October record. For example, "How fast does work ship?" now cites Action Tracker, Runsheet,
  findserver and Compass, and the monthly pace of 179 (July) → 367 (September) → 258 (October, to the
  26th).
- `knowledge/projects/action-tracker.md` (new) — 91 sessions, through 2026-10-26.
- `knowledge/projects/findserver.md` (new) — 13 sessions on one day, through 2026-10-23.
- `knowledge/projects/gods-eye.md` (new) — titled "Compass (with Vitals)", 42 sessions, through 2026-10-12.
- `knowledge/projects/runsheet.md` (new) — 16 sessions, through 2026-10-12.
- `knowledge/projects/RISE-interactive.md` — through 2026-10-20 (was 2026-09-20).
- `knowledge/projects/cc-star-skills.md` — through 2026-10-11 (was 2026-09-17).
- `knowledge/projects/gx10-platform.md` — through 2026-09-23 (was 2026-09-13).
- `knowledge/projects/marvin-base.md` — through 2026-10-26 (was 2026-09-14).
- `knowledge/projects/sls-2026.md` — through 2026-10-23 (was 2026-09-18). The title changed from
  "Capacity Crunch - playable walkthrough demo" to "SLS 2026 - the workshop tools". It follows the
  project's own name in the DB, which the brief header copies. The brief now covers the whole
  19–23 October summit (YODA's rooms, synthesis pages, seating), not just the Day 3 game.
- `knowledge/projects/star.md` — through 2026-10-14 (was 2026-09-20). It now covers name redaction,
  `/export`, the archived-sessions incident and restore, the offline embedding fallback and the
  showcase tour.
- `knowledge/projects/transmeet-server.md` — through 2026-09-22 (was 2026-09-18).
- `knowledge/themes/privacy-and-security.md` (new) — "Privacy and security by design". It covers
  Action Tracker's database-administrator-as-adversary design and its confidentiality proof, Star's
  write-path redaction, RISE Interactive's scoped analytics and anonymised exports, and SLS 2026.
  Before them come AI Gateway, Sovereign Translate, transmeet-server and findserver.
- `knowledge/themes/rapid-prototyping.md` (deleted) — retired (see Decisions). `knowledge:sync`
  dropped its row, so the copilot no longer retrieves it.
- `knowledge/themes/{ai-assisted-development, corporate-ai-adoption, deployment-and-operations,
  enterprise-apps, facilitation-and-serious-games, knowledge-pipelines, measurement-and-evaluation,
  self-hosted-ai-infrastructure, speech-and-meetings}.md` — regenerated with the October projects.
- `config/portfolio.json` — `skipEntries` gains `"startax"` and `"reconnect"`. This is a hand edit
  from 25 October, like the earlier `chore: portfolio` commits, and the morning's ingest already ran
  with it. Neither folder is in either scan root now and neither ever had a project row, so it
  changes no data.
- `.planning/sessions/2026-10-27-knowledge-base-rebuild.md` (new) — this summary.

## Decisions & Rationale

- **Only the 11 stale or missing briefs were regenerated** → this is the skill's rule without
  `--force`. The 27 fresh briefs already cover every session their projects have.
- **Writer agents shared one spec and read whole histories, never samples.**
  - Each project's full history was dumped from the DB into the scratchpad: every session's
    headline, summary and decisions, remaining work for the recent window, and resumption notes for
    the last three.
  - One brief spec carried the rules to every writer: no names but Kam, no hostnames, write only
    your own file, never touch the DB, never commit, and run the people check on your output.
  - sls-2026 (261 sessions, about 900k characters) was split into three parts and each part was
    digested before its brief was written, because one read can't hold the whole history.
- **`rapid-prototyping` was retired as a theme.** Its examples were the single-day roadmap builds
  (ma-crm, AI Registry, Star's first day), which are evidence for the session method. They now sit
  in `ai-assisted-development` beside October's single-day builds (Action Tracker V1, Runsheet,
  findserver, Compass in two days), and in the FAQ's "How fast does work ship?" and the overview.
- **`privacy-and-security` was added as a theme** → October made it a thread across projects with
  its own evidence. Action Tracker names a database administrator as the adversary and proves its
  confidentiality with a check that must first catch a planted string. Star redacts names in its
  write path. RISE Interactive keeps team columns out of anonymised exports. The overview's new
  fifth position cites the same evidence.

## Remaining Work

- **Check the next `npm run sync` re-points action-tracker's 27 archived logs instead of holding
  them.** A parallel action-tracker session ran `/archive-roadmap` at 08:36, after the 08:12 ingest.
  Its logs now sit under ten `.planning/archive/<roadmap>/sessions/` folders. `planMoves` should take
  each row over under its id. If ingest reports them HELD instead, investigate before any `--prune`.
  The action-tracker brief was written from the DB before the move, so the move does not affect it.
- **pokeriment's 67 rows are still HELD** (`meta.prune_held = 67`, a WARN on every sync).
  `~/_PRJ/pokeriment` is gone from both scan roots, and no renamed copy turned up. Put the folder
  back, or prune deliberately with `npm run ingest -- --prune`. Pruning deletes House Rules' 67
  sessions, and with them its kg_raw rows and, at the next embed, its chunks. Its brief (2026-09-20)
  would then describe sessions the DB no longer holds.
- **Triage the redaction advisories.** Today's `npm run redact:report` shows `unclassified=23`
  domains and `people_unclassified=35` name-shaped tokens in the DB (43 in files). `leaks` and
  `people_leaks` are both 0, so the push guard passes. The counts were 15 and 22 on 9 October. List
  each person in `config/redact-people.local.json` with a role and a slug, or add the word to
  `notPerson`, then run `npm run sync`.
- **The in-app tour is deployed.** Star's brief still lists "deploy and walk the in-app tour" as
  open, but the devserver runs `9a35bec` and its container image was built on 14 October. Only the
  walk-through on the box is unconfirmed. The payoff anchor ("Inline transcript reattribution") is
  now #9 of the 30 keyword hits for "meeting transcripts" (it was #8 on 11 October). The regenerated
  transmeet-server brief took #8, so the anchor holds, but each new meeting-related doc or session
  can push it further down.
- **Optional:** the sls-2026 brief says the event ran from a Cloudflare standby from 14 October and
  that "the history does not say why". A line in an sls-2026 session log would let the next rebuild
  give the reason.

## Resumption Context

Key files to review when picking this up:
- `knowledge/overview.md`, `knowledge/faq.md`, `knowledge/themes/*.md`, `knowledge/projects/*.md`
- `.claude/skills/build-knowledge/SKILL.md` — the rebuild procedure and its self-checks
- `scripts/knowledge-stale.ts`, `scripts/knowledge-sync.ts` — the staleness rule and the loader
- `scripts/ingest.ts` (the hold-all guard) and `scripts/lib/session-files.ts` (`planMoves`,
  `skipEntries`), for the action-tracker moves and pokeriment's held rows
- `config/portfolio.json`

Suggested opening prompt for next session:
> "Star's knowledge base was rebuilt through 26 October and pushed on 2026-10-27 (see
> `.planning/sessions/2026-10-27-knowledge-base-rebuild.md`). Run `npm run sync` and confirm
> action-tracker's 27 archived logs are re-pointed as moves, not held. Then help me decide about
> pokeriment's 67 held rows and triage the redaction advisories (23 domains, 35 name-shaped tokens)."
