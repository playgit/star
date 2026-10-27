---
kind: faq
title: Portfolio FAQ
generated: 2026-10-27
---

## What is this portfolio, in one paragraph?

It is the tracked software output of one person, Kam, working AI-assisted: 1,571 recorded sessions
over 224 active days, covering 113 non-fork projects, 70 of which have session histories. The work
runs from December 2025 to October 2026 and spans enterprise applications, self-hosted AI
infrastructure, meeting and speech tooling, document pipelines and the software for leadership
programmes. Every session ends with a written summary of what was done, decided and left open, and
this dashboard is built on that record.

## What are the flagship projects?

[SLS 2026](/projects/sls-2026) is the largest at 261 sessions: the game, AI coach and room software
that ran a five-day senior-leadership summit in October 2026. [NexusOS](/projects/nexusos) follows
at 181, an operating-model platform for about 200 positions and 4,700 contracts, then
[IT Asset Consolidator](/projects/it-assets) at 110. [Action Tracker](/projects/action-tracker) (91)
was built and deployed for a pilot within a month, and [RISE Interactive](/projects/RISE-interactive)
(88) assesses AI maturity across 29 roles. [marvin-base](/projects/marvin-base) (75),
[FasterPPT](/projects/pptx-harness) (70) and [House Rules](/projects/pokeriment) (67) complete the top
eight.

## What are the hardest problems that were solved?

In [Sovereign Translate](/projects/sovereign-translate) a contract came back with every filled-in
value blank; the cause was a hybrid PDF whose boilerplate was real text while each filled value was
an image, established by ruling out form fields, annotations and font encoding against the file
itself. In [Action Tracker](/projects/action-tracker) the hard part was getting the real request out
of a forwarded thread without trusting the model: threads are split into authored, quoted and
forwarded segments, and every action must quote text found in the segment it names. In
[gx10-platform](/projects/gx10-platform), unified memory meant apps could not simply coexist, which
forced a memory budget and a normative app contract.

## How is AI used in the workflow?

Development is session-based: a large build becomes a roadmap where each session fits one context
window, ends at a verification gate and writes a summary of its decisions and reasons.
[cc-star-skills](/projects/cc-star-skills) ships that practice as tooling, including an autopilot
that runs a roadmap's sessions unattended and stops wherever a person must decide, such as a
storyboard approval or a deploy. Action Tracker's 18-session first version ran in a day that way,
and [RISE Interactive](/projects/RISE-interactive)'s lesson tracks were drafted by parallel writers
from one brief with the review kept central. Independent reviews of finished code before the gate
are routine, and they regularly find real defects.

## What is the philosophy on self-hosted versus cloud AI?

Strongly self-hosted. Two GPU boxes, a model gateway, transcription, translation, OCR and deck
generation all run on owned hardware, and the data-sensitive projects keep content off third
parties. [Sovereign Translate](/projects/sovereign-translate) deleted its own GET endpoints because
query strings leak into logs, and [AI Gateway](/projects/ai-dmz) obfuscates personal data before a
prompt reaches any provider. The exceptions are recorded with their reasons: the October summit ran
from a cloud host that could not reach the GPU platform, so its AI coach used a provider for that
week.

## What does the typical stack look like?

Docker appears in 59 non-fork projects, Node.js in 54, TypeScript in 44, and Python and React in 40
each. Next.js and FastAPI are the main application frames, with SQLite for single-replica services
and PostgreSQL where multi-user integrity matters, pgvector included. Kubernetes runs the GPU
platforms and the corporate deployments, Cloudflare Workers carries the serverless apps, and
Tailwind, Vite and shadcn/Radix cover most frontend work.

## How do projects get deployed?

Mostly onto internal hosts: Docker Compose behind a shared TLS gateway on the devserver, and k3s on
the GPU boxes. Since autumn 2026 two apps run on the corporate Kubernetes platform (DLCP), through
GitLab CI, a Helm chart and Argo CD with change approval; [Action Tracker](/projects/action-tracker)
rehearsed its deploy on a local cluster shaped like DLCP and sealed its secrets before the first
one. [Runsheet](/projects/runsheet), [ma-crm](/projects/ma-crm) and the summit's standby host run on
Cloudflare. This dashboard ships code through git and its database by rsync, because the database
is regenerable and not in version control.

## What testing and quality practices show up?

Tests are the gate on a session, not a later chore. Action Tracker carries about 2,900 API and 930
web tests, 63 end-to-end tests and a confidentiality check, [SLS 2026](/projects/sls-2026) last
counted 3,777 tests, and Runsheet gates on unit, Worker and 64 browser tests. The more distinctive
habit is proving a fix: regression tests are written first and seen failing on the old code, some
sessions mutate the code to prove a test catches the fault, and thresholds are tuned against real
fixtures rather than guessed.

## How fast does work ship?

Very fast when the scope is bounded. Action Tracker's first version (18 sessions), Runsheet's MVP
(nine sessions) and [findserver](/projects/findserver) (thirteen sessions) were each built in one
day, and [Compass](/projects/gods-eye) took two. Earlier, [ma-crm](/projects/ma-crm) was a complete
platform port in one day and [AI Registry](/projects/ai-registry) took two days. The pace rose from
179 sessions in July 2026 to 367 in September, with 258 more by 26 October.

## Is this breadth at the expense of depth?

The record argues otherwise: the top eight projects carry about 940 sessions between them, several
with production deployments, migrations and multiple major versions. What breadth reflects is a
portfolio built around a few platforms, two GPU boxes and their gateways, with many applications
plugging into them, so new projects start from an existing foundation rather than from scratch.

## What security and privacy work is in the portfolio?

[Action Tracker](/projects/action-tracker) is the fullest example: it treats a database administrator
as the adversary, encrypts each record under its own key, stores session tokens only as hashes, and
proves its confidentiality with a check that must first catch a planted string. [Star](/projects/star)
redacts hostnames and people's names in its write path and refuses to push a leak.
[RISE Interactive](/projects/RISE-interactive) scopes every analytics route through one guarded
fragment, and earlier work set the pattern: PII obfuscation in [AI Gateway](/projects/ai-dmz),
capability links and retention in [transmeet-server](/projects/transmeet-server), and TOTP with
lockouts and two security reviews in the [M&A CRM](/projects/mama).

## What is the session-tracking system itself?

[Star](/projects/star), this dashboard, scans both source trees for `/wrapup` session logs, live and
archived, parses them into SQLite, enriches them with a locally hosted model, and serves a dark-first
Next.js UI with hybrid search, a semantic atlas, a knowledge graph and a copilot that reads this
knowledge base. It redacts hostnames and people's names in its write path and indexes its own
sessions too. The knowledge base is written on the laptop by a larger model, because whole-history
synthesis is beyond the small on-prem serving model.

## Which projects have real users right now?

[SLS 2026](/projects/sls-2026) ran a five-day summit for 39 participants in October 2026.
[Action Tracker](/projects/action-tracker) is in pilot on the corporate platform, and
[RISE Interactive](/projects/RISE-interactive) piloted its CIO rollout with 26 AI champions.
[NexusOS](/projects/nexusos) runs in production, [transmeet-server](/projects/transmeet-server) and
the [TransMeet](/projects/transmeet) extension serve staff in two meeting deployments, and the GPU
platform in [marvin-base](/projects/marvin-base) answered about 24,000 model requests a week.
[Runsheet](/projects/runsheet) is live, and Kam uses it.

## What was being worked on most recently?

October 2026 centres on [Action Tracker](/projects/action-tracker)'s deployment and pilot feedback,
[SLS 2026](/projects/sls-2026)'s live summit week, [RISE Interactive](/projects/RISE-interactive)'s
CIO pilot, corrected analytics and four IT-service and security roles, and
[findserver](/projects/findserver). Several things wait on a human step: Action Tracker's real-model
evaluation before its pilot release, RISE Interactive's push and deploy, the TransMeet extension's
Web Store upload and a push of [cc-star-skills](/projects/cc-star-skills) to its second remote.

## How are claims about AI quality checked?

By measurement, with the unflattering results kept. [Star](/projects/star) runs a hand-validated
45-question retrieval eval whose expected answers were found by SQL, never by the systems under
test; it records that hybrid search could not beat semantic search alone, that graph expansion hurt
ranking and that a LoRA fine-tune added no knowledge. [gx10-platform](/projects/gx10-platform)
pre-registers its benchmark hypotheses. Action Tracker's offline eval includes a deliberately wrong
answer to prove the validators feed the score.

## What distinguishes this body of work overall?

Five things recur often enough to be positions rather than habits. The AI runs on owned hardware,
with gateways and runbooks treated as first-class artefacts. Problems are root-caused against the
failing artefact, and fixes are chosen with their cost measured. Privacy and security are built
into the mechanism, and an unmet requirement is written down as unmet. Delivery is planned in gated
sessions, disciplined enough to be extracted into a shipped toolset, and the written record of
decisions it leaves behind is what makes this dashboard possible at all.
