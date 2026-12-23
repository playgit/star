---
kind: faq
title: Portfolio FAQ
generated: 2026-12-23
---

## What is this portfolio, in one paragraph?

It is the tracked software output of one person, Kam, working AI-assisted: 2,109 recorded sessions
over 264 active days, covering 137 non-fork projects, 82 of which have session histories. The work
runs from December 2025 to December 2026 and spans enterprise applications, self-hosted AI
infrastructure, meeting and speech tooling, document pipelines and the software for leadership
programmes. Every session ends with a written summary of what was done, decided and left open, and
this dashboard is built on that record. The dashboard's own count is a little higher, because two
copied repositories repeat logs.

## What are the flagship projects?

[SLS 2026](/projects/sls-2026) is the largest at 261 sessions: the game, AI coach and room software
that ran a five-day senior-leadership summit in October 2026. [NexusOS](/projects/nexusos) follows
at 181, an operating-model platform. Then come three autumn applications in daily or weekly use:
[Clarity](/projects/action-tracker) (147), which turns inboxes into reviewed actions,
[Compass](/projects/gods-eye) (143), which turns weekly meetings into a record, and the [Campaign
briefing tool](/projects/campaign-brief) (143). [RISE Interactive](/projects/RISE-interactive)
(121), [IT Asset Consolidator](/projects/it-assets) (110) and [marvin-base](/projects/marvin-base)
(97) complete the top eight.

## What are the hardest problems that were solved?

In [Sovereign Translate](/projects/sovereign-translate) a contract came back with every filled-in
value blank; the cause was a hybrid PDF whose boilerplate was real text while each filled value was
an image, established by ruling out form fields, annotations and font encoding against the file
itself. In [Clarity](/projects/action-tracker) the hard part was getting the real request out of a
forwarded thread without trusting the model, so every action must quote text found in the segment it
names. In [Compass](/projects/gods-eye) it was learning that a faithful list of what was said in a
meeting is not yet a useful one, which 183 comments from meeting owners made plain.

## How is AI used in the workflow?

Development is session-based: a large build becomes a roadmap where each session fits one context
window, ends at a verification gate and writes a summary of its decisions and reasons.
[cc-star-skills](/projects/cc-star-skills) ships that practice as tooling, including an autopilot
that runs a roadmap's sessions unattended and stops wherever a person must decide. Clarity's
18-session first version ran in a day that way, and ten sessions on 30 November wrote most of the
[PLUTO v2](/projects/pluto-v2) proposal. Independent reviews of finished code are routine, and they
regularly find real defects.

## What is the philosophy on self-hosted versus cloud AI?

Strongly self-hosted. Two GPU boxes, a model gateway, transcription, translation and OCR all run on
owned hardware, and the data-sensitive projects keep content off third parties. [Sovereign
Translate](/projects/sovereign-translate) deleted its own GET endpoints because query strings leak
into logs, and [AI Gateway](/projects/ai-dmz) obfuscates personal data before a prompt reaches any
provider. The exceptions are recorded with their reasons: the October summit ran from a cloud host
that could not reach the GPU platform, and Compass uses a cloud model only to referee trials.

## What does the typical stack look like?

Docker appears in 72 non-fork projects, Node.js in 63, TypeScript in 52, Python in 50 and React in
45. Next.js, Express and FastAPI are the main application frames, with SQLite for single-replica
services and PostgreSQL where multi-user integrity matters. Kubernetes runs the GPU platforms and
the corporate deployments, Cloudflare Workers carries the serverless apps, and Tailwind, Vite and
shadcn/Radix cover most frontend work.

## How do projects get deployed?

Smaller tools run as Docker Compose services behind a shared TLS gateway on the devserver, and
models run on k3s on the GPU boxes. The larger applications now live on the corporate Kubernetes
platform (DLCP), through GitLab CI, a Helm chart and Argo CD with change approval: [RISE
Interactive](/projects/RISE-interactive), [Clarity](/projects/action-tracker), the [Campaign
briefing tool](/projects/campaign-brief), and since December [Translate](/projects/translate),
[NexusOS](/projects/nexusos) and the chat UI, which all moved off the GPU box.
[Runsheet](/projects/runsheet) and [ma-crm](/projects/ma-crm) run on Cloudflare.

## What testing and quality practices show up?

Tests are the gate on a session, not a later chore. The Campaign briefing tool's last release passed
8,268 tests and 217 end-to-end tests, Clarity's 5,466 and 132, and Compass, RISE Interactive and
[SLS 2026](/projects/sls-2026) each last counted between about 2,400 and 3,800. The more distinctive
habit is proving a fix or a rebuild: regression tests are written first and seen failing on the old
code, and the Campaign briefing tool compared every engine result byte for byte with the prototype
it replaced. A green gate is not taken as the end: Clarity's side panel was still reviewed and
walked by hand.

## What has gone wrong, and what changed because of it?

The logs record failures as plainly as successes. [Star](/projects/star) lost 305 sessions when its
clean-up treated moved files as deleted; now a missing file's record is held, never removed, until
someone says so. The [Campaign briefing tool](/projects/campaign-brief)'s release 1.4.0 failed on a
database migration, and an upgrade rehearsal became a permanent gate. Clarity's side panel passed
every automated check, then a review and a walk by hand found 26 defects, all but one since fixed.
In [Compass](/projects/gods-eye) the first press of a new button failed on a browser detail that
made-up data had never shown.

## How fast does work ship?

Very fast when the scope is bounded. The Campaign briefing tool reached the corporate platform on
its first day and release 1.18.0 about a month later. Clarity's first version (18 sessions),
Runsheet's MVP (nine), [findserver](/projects/findserver) (thirteen) and the [StackLink
demo](/projects/agent-poker-demo) (seven) were each built in one day, and
[Compass](/projects/gods-eye)'s harness app took two. The pace rose from 178 sessions in July 2026
to 367 in September, with 309 in October, 258 in November and 231 in December by the 23rd. The
busiest day was 10 December, with 55.

## Is this breadth at the expense of depth?

The record argues otherwise: the top eight projects carry about 1,200 sessions between them, several
with production deployments, migrations and many releases. What breadth reflects is a portfolio
built around a few platforms, two GPU boxes and their gateways, with many applications plugging into
them, so new projects start from an existing foundation rather than from scratch.

## How much do projects build on each other?

A great deal, and on purpose. The Campaign briefing tool cloned Clarity's platform, web shell and
deploy chart, which is why its first day ended on the corporate platform rather than on a laptop.
[Translate](/projects/translate) is [Sovereign Translate](/projects/sovereign-translate) with its
pipeline untouched and its packaging replaced. Apps on the gx10 box ask its gateway for a role
rather than a model, so a model swap changes no app, and [AI Hub](/projects/ai-hub) absorbed
[Project Showcase](/projects/poc-show)'s backend and booted its existing database without a
migration.

## What security and privacy work is in the portfolio?

[Clarity](/projects/action-tracker) is the fullest example: it treats a database administrator as
the adversary, encrypts each record under its own key, stores session tokens only as hashes, and
searches dumps, logs and metrics for planted strings to prove that nothing leaks.
[Star](/projects/star) redacts hostnames and people's names in its write path and refuses to push a
listed name. [RISE Interactive](/projects/RISE-interactive) sends snapshot emails in words, never
scores, and never compares groups under five. [Translate](/projects/translate) keeps user documents
in memory and off the disk.

## What is the session-tracking system itself?

[Star](/projects/star), this dashboard, scans both source trees for `/wrapup` session logs, live and
archived, parses them into SQLite, enriches them with a locally hosted model, and serves a
dark-first Next.js UI with hybrid search, a semantic atlas, a knowledge graph and a copilot that
reads this knowledge base. It redacts hostnames and people's names in its write path and indexes its
own sessions too. The knowledge base is written on the laptop by a larger model, because
whole-history synthesis is beyond the small on-prem serving model.

## Which projects have real users right now?

The [Campaign briefing tool](/projects/campaign-brief) serves the Retention team and marketing
operations, and makes their Jira tickets. [Compass](/projects/gods-eye)'s harness posts draft action
lists every week to a wiki where the meeting owners comment on them.
[Clarity](/projects/action-tracker) is live on the corporate platform and has already been reshaped
by its pilot users' requests, [Translate](/projects/translate) and [NexusOS](/projects/nexusos) run
there too, and [transmeet-server](/projects/transmeet-server) turns staff meetings into summaries.
[RISE Interactive](/projects/RISE-interactive) piloted its CIO rollout with 26 AI champions, and
[SLS 2026](/projects/sls-2026) ran a summit for 39 participants in October.

## What was being worked on most recently?

In the week before 23 December, the change of model behind live translation in
[wanda-gpu-2](/projects/wanda-gpu-2) and [Translate](/projects/translate), and answers and feedback
for the [Campaign briefing tool](/projects/campaign-brief)'s next releases. Earlier in the month
came [Compass](/projects/gods-eye)'s harness app, Clarity's browser side panel, the move of three
applications off the GPU box, and [Kill the vibe](/projects/kill-the-vibe), a training hour. Several
things wait on a person: RISE Interactive's next two releases, Compass's last usability session, and
the skills marketplace from [PLUTO v2](/projects/pluto-v2).
