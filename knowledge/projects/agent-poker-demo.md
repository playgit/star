---
kind: project-brief
title: StackLink demo
project: agent-poker-demo
sessions_through: 2026-11-18
generated: 2026-11-23
---

## What it is

StackLink demo is a throwaway, front-end-only sales demo of StackLink, a proposed back office for
the agents who run networks of poker players: player and sub-agent management, wallets and
transfers, revenue-share commission and weekly settlement. It is a single self-contained HTML file
that opens from disk, works offline and runs entirely on generated sample data. It is a pitch
asset, not the product. The repository and file still carry the earlier working name, Agent Poker.

## Evolution

The whole demo was built in a seven-session roadmap on 17 November 2026. The first session set up
a single-file Vite, React 19 and Tailwind 4 build, a shell with a striped demo strip (sample-data
label, persona switch, reset) and three candidate visual directions. Kam then picked one look and
approved an English naming map, two gates the roadmap would not pass without.

The second session generated the sample world in the browser from a fixed seed in about 50 ms:
31 agents in three tiers across six countries, about 1,950 players, 14 weeks of activity and a
ledger of about 53,000 entries. Commission and settlement with carryover debt follow the real
plan's rules, and golden tests reproduce its worked examples exactly. Presenter story beats are
built in. Later sessions added
a hand-made SVG chart kit and overviews, a reusable data grid with a network tree, money movement
(send, bulk CSV transfer, rate changes with approvals, a weekly statement), and per-persona reports
and operations screens with a denial page. The last session polished the UI and used Playwright
scripts to generate the deck's nine screenshots and a 156-second walkthrough video.

On 18 November the file showed a black screen once uploaded to AI Hub, which serves uploads from a
`blob:` URL in a sandboxed iframe. The first-load redirect and form submission were both blocked
there. Both were fixed in the demo rather than in AI Hub. The README now uses the proposal's new name,
StackLink.

## Key decisions

- **Integer money in minor units, not floats or bigint.** The ledger refuses any value that is not a
  safe integer, so nothing rounds silently, and generation stays fast enough to run on every load.
- **Menus are data, and the naming map is generated from them.** A test fails on drift, so the demo
  and the document the real build will reuse cannot disagree.
- **Tests compute expected figures from the raw world, not through the demo's own API.** A slip in
  the API's sums would then show up as a failing tile.
- **Where the demo departs from the real plan, it says so.** Applying a batch's valid lines (the
  real plan refuses the whole batch) and showing every persona the full report set are both recorded
  as differences.
- **Fix the demo, not the host.** Hash-only URLs and plain containers with click and Enter handlers
  replaced the redirect and `<form>`, so AI Hub's sandbox stays unchanged for every other upload.

## Current state

The roadmap is complete. The single file is about 0.76 MB, with 71 unit tests and 74 end-to-end
tests passing from `file://` with no network requests, and axe checks passing in light and dark
themes.

## Open threads

- Upload the rebuilt file to AI Hub and check it on the live site. It was tested only in a local
  copy of the iframe setup, and CSV export inside the iframe is untried.
- Build the pitch deck from the storyboard and captures, and reword the leftover references to a
  Spanish and Portuguese version that no longer exists.
- Optionally tune the sample world's volumes if the regional agent team's anonymised affiliate data
  arrives.
