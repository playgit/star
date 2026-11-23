---
kind: faq
title: Portfolio FAQ
generated: 2026-11-23
---

## What is this portfolio, in one paragraph?

It is the tracked software output of one person, Kam, working AI-assisted: 1,770 recorded sessions
over 242 active days, covering 123 non-fork projects, 76 of which have session histories. The work
runs from December 2025 to November 2026 and spans enterprise applications, self-hosted AI
infrastructure, meeting and speech tooling, document pipelines and the software for leadership
programmes. Every session ends with a written summary of what was done, decided and left open, and
this dashboard is built on that record.

## What are the flagship projects?

[SLS 2026](/projects/sls-2026) is the largest at 261 sessions: the game, AI coach and room software
that ran a five-day senior-leadership summit in October 2026. [NexusOS](/projects/nexusos) follows
at 181, an operating-model platform for about 200 positions and 4,700 contracts, then
[Clarity](/projects/action-tracker) at 118, built and piloted on the corporate platform within
October. [IT Asset Consolidator](/projects/it-assets) (110), [RISE Interactive](/projects/RISE-interactive)
(109), [marvin-base](/projects/marvin-base) (75), [FasterPPT](/projects/pptx-harness) (70) and
[House Rules](/projects/pokeriment) (67) complete the top eight. The newest is the
[Campaign briefing tool](/projects/campaign-brief), 49 sessions in five days in November.

## What are the hardest problems that were solved?

In [Sovereign Translate](/projects/sovereign-translate) a contract came back with every filled-in
value blank; the cause was a hybrid PDF whose boilerplate was real text while each filled value was
an image, established by ruling out form fields, annotations and font encoding against the file
itself. In [Clarity](/projects/action-tracker) the hard part was getting the real request out of a
forwarded thread without trusting the model: threads are split into authored, quoted and forwarded
segments, and every action must quote text found in the segment it names. In
[gx10-platform](/projects/gx10-platform), unified memory meant apps could not simply coexist, which
forced a memory budget and a normative app contract.

## How is AI used in the workflow?

Development is session-based: a large build becomes a roadmap where each session fits one context
window, ends at a verification gate and writes a summary of its decisions and reasons.
[cc-star-skills](/projects/cc-star-skills) ships that practice as tooling, including an autopilot
that runs a roadmap's sessions unattended and stops wherever a person must decide. Clarity's
18-session first version ran in a day that way, and the [Campaign briefing
tool](/projects/campaign-brief)'s 30-session roadmap ran mostly under autopilot. Independent reviews
of finished code before the gate are routine, and they regularly find real defects.

## What is the philosophy on self-hosted versus cloud AI?

Strongly self-hosted. Two GPU boxes, a model gateway, transcription, translation, OCR and deck
generation all run on owned hardware, and the data-sensitive projects keep content off third
parties. [Sovereign Translate](/projects/sovereign-translate) deleted its own GET endpoints because
query strings leak into logs, and [AI Gateway](/projects/ai-dmz) obfuscates personal data before a
prompt reaches any provider. The exceptions are recorded with their reasons: the October summit ran
from a cloud host that could not reach the GPU platform, so its AI coach used a provider for that
week.

## What does the typical stack look like?

Docker appears in 64 non-fork projects, Node.js in 58, TypeScript in 47, and Python and React in 42
each. Next.js, Express and FastAPI are the main application frames, with SQLite for single-replica
services and PostgreSQL where multi-user integrity matters. Kubernetes runs the GPU platforms and the
corporate deployments, Cloudflare Workers carries the serverless apps, and Tailwind, Vite and
shadcn/Radix cover most frontend work.

## How do projects get deployed?

Mostly onto internal hosts: Docker Compose behind a shared TLS gateway on the devserver, and k3s on
the GPU boxes. Since autumn 2026 three apps run on the corporate Kubernetes platform (DLCP), through
GitLab CI, a Helm chart and Argo CD with change approval: [RISE Interactive](/projects/RISE-interactive),
[Clarity](/projects/action-tracker), which rehearsed its deploy on a local cluster shaped like DLCP,
and the [Campaign briefing tool](/projects/campaign-brief), which reused Clarity's chart.
[Runsheet](/projects/runsheet), [ma-crm](/projects/ma-crm) and the summit's standby host run on
Cloudflare.

## What testing and quality practices show up?

Tests are the gate on a session, not a later chore. Clarity carries about 3,040 API and 1,060 web
tests, 75 end-to-end tests and a confidentiality check; the Campaign briefing tool about 2,860
domain, 2,200 API, 900 web and 118 end-to-end tests; [SLS 2026](/projects/sls-2026) last counted
3,777. The more distinctive habit is proving a fix or a rebuild: regression tests are written first
and seen failing on the old code, and the Campaign briefing tool compares every engine result byte
for byte with the prototype it replaces.

## How fast does work ship?

Very fast when the scope is bounded. The Campaign briefing tool reached the corporate platform on
its first day and had its pack-3 release live on its fourth. Clarity's first version (18 sessions),
Runsheet's MVP (nine sessions), [findserver](/projects/findserver) (thirteen sessions) and the
[StackLink demo](/projects/agent-poker-demo) (seven sessions) were each built in one day, and [Compass](/projects/gods-eye) took two. The pace rose from 179 sessions in July
2026 to 367 in September, with 291 in October and 166 in November by the 23rd.

## Is this breadth at the expense of depth?

The record argues otherwise: the top eight projects carry about 990 sessions between them, several
with production deployments, migrations and multiple major versions. What breadth reflects is a
portfolio built around a few platforms, two GPU boxes and their gateways, with many applications
plugging into them, so new projects start from an existing foundation rather than from scratch.

## How much do projects build on each other?

A great deal, and on purpose. The Campaign briefing tool cloned Clarity's platform, web shell and
deploy chart, which is why its first day ended on the corporate platform rather than on a laptop.
Apps on the gx10 box ask its gateway for a role rather than a model, so a model swap changes no
app. [AI Hub](/projects/ai-hub) absorbed [Project Showcase](/projects/poc-show)'s backend and booted
its existing database without a migration, retiring that service.

## What security and privacy work is in the portfolio?

[Clarity](/projects/action-tracker) is the fullest example: it treats a database administrator as the
adversary, encrypts each record under its own key, stores session tokens only as hashes, and proves
its confidentiality with a check that must first catch a planted string. [Star](/projects/star)
redacts hostnames and people's names in its write path and refuses to push a leak.
[RISE Interactive](/projects/RISE-interactive) scopes every analytics route through one guarded
fragment and sends snapshot emails in words, never scores, suppressing groups under five. Earlier
work set the pattern: PII obfuscation in [AI Gateway](/projects/ai-dmz) and capability links with
retention in [transmeet-server](/projects/transmeet-server).

## What is the session-tracking system itself?

[Star](/projects/star), this dashboard, scans both source trees for `/wrapup` session logs, live and
archived, parses them into SQLite, enriches them with a locally hosted model, and serves a dark-first
Next.js UI with hybrid search, a semantic atlas, a knowledge graph and a copilot that reads this
knowledge base. It redacts hostnames and people's names in its write path and indexes its own
sessions too. The knowledge base is written on the laptop by a larger model, because whole-history
synthesis is beyond the small on-prem serving model.

## Which projects have real users right now?

[SLS 2026](/projects/sls-2026) ran a five-day summit for 39 participants in October 2026.
[Clarity](/projects/action-tracker) is in pilot on the corporate platform, the
[Campaign briefing tool](/projects/campaign-brief)'s 1.5.0 has been live there for the Retention
team since 15 November, and [RISE Interactive](/projects/RISE-interactive) piloted its CIO rollout
with 26 AI champions. [NexusOS](/projects/nexusos) runs in production,
[transmeet-server](/projects/transmeet-server) serves staff in two meeting deployments, and
[Runsheet](/projects/runsheet) is live, and Kam uses it.

## What was being worked on most recently?

November centres on the [Campaign briefing tool](/projects/campaign-brief), which followed its
first release with three roadmaps of user feedback, and [Compass](/projects/gods-eye)'s Vitals
harness over recorded management meetings, now hardened into a weekly routine. Alongside them,
[cc-star-skills](/projects/cc-star-skills) shipped its `user-guides` plugin and the
[StackLink demo](/projects/agent-poker-demo) was built as an offline sales prototype. Several things
wait on a human step: the Campaign briefing tool's next release, Compass's real Monday run and
1 December checkpoint, RISE Interactive's 4.6.0 push, and Clarity's real-model evaluation.
