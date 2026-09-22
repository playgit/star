---
kind: faq
title: Portfolio FAQ
generated: 2026-09-21
---

## What is this portfolio, in one paragraph?

It is the tracked software output of one person working AI-assisted: 1,158 recorded sessions across 195 active days, covering 106 non-fork projects, 66 of which have session histories. The work runs from December 2025 to September 2026 and spans enterprise applications, self-hosted AI infrastructure, meeting and speech tooling, document pipelines, and facilitation systems for leadership programmes. Every session ends with a written summary of what was done, decided and left open, and this dashboard is built on that record.

## What are the flagship projects?

[NexusOS](/projects/nexusos) is the largest at 181 sessions — an enterprise operating-model platform modelling ~200 positions and ~4,700 contracts with a change-cascade analyser. [IT Asset Consolidator](/projects/it-assets) follows at 110, merging dozens of site asset spreadsheets into one reviewed dataset. [Capacity Crunch](/projects/sls-2026) has grown to 96, a leadership-programme game plus an LLM-coached diagnosis room. [marvin-base](/projects/marvin-base) (71) and [FasterPPT](/projects/pptx-harness) (70) are the GPU platform runbook and the local document-to-deck pipeline, and [House Rules](/projects/pokeriment) at 67 rounds out the top six.

## What are the hardest problems that were solved?

The deepest diagnostic work is in [Sovereign Translate](/projects/sovereign-translate): a Russian contract came back with every filled-in value blank, and the cause turned out to be a hybrid PDF whose boilerplate was genuine text while each filled value was an inline image — established by ruling out AcroForm fields, annotations and font encoding directly against the file. A separate bug had PDFs emitting one rectangle per glyph, shattering every line. In [gx10-platform](/projects/gx10-platform), unified memory on a DGX Spark meant apps could not simply coexist, which forced a budget ledger and a normative app contract.

## How is AI used in the workflow?

Development is session-based: large builds are decomposed into roadmaps where each session fits one context window and ends at a verification gate, and every session writes a summary carrying its decisions and rationale. That practice is itself shipped as tooling in [cc-star-skills](/projects/cc-star-skills), including an autopilot loop that runs a roadmap's remaining sessions unattended and a calibration step that assigns each session its own model and effort. Several [gx10-platform](/projects/gx10-platform) benchmark sessions ran that way, unattended, on the GPU box. Separately, verification passes are run as adversarial audits — one used parallel agents doing function-by-function equivalence checks against a pre-refactor baseline and caught a wiring bug that had silently disabled a whole feature.

## What is the philosophy on self-hosted versus cloud AI?

Strongly self-hosted. Two GPU boxes, an LLM gateway, transcription, translation, OCR and deck generation all run on owned hardware, and the data-sensitive projects are built so user content never leaves the LAN or touches disk. [Sovereign Translate](/projects/sovereign-translate) deleted its own GET endpoints because query strings leak into logs; [AI Gateway](/projects/ai-dmz) obfuscates PII before prompts reach any provider. Where a cloud service would have been easier, the requirement was usually the opposite.

## What does the typical stack look like?

Docker appears in 56 projects, Node.js in 48, TypeScript in 40, Python in 38 and React in 36. The two dominant application frames are FastAPI on the Python side and Next.js on the JavaScript side, with SQLite for single-replica services and PostgreSQL where multi-user integrity matters. Kubernetes (16 projects) shows up on the GPU cluster and for internal enterprise apps; Tailwind, Vite and shadcn/Radix carry most of the frontend work.

## How do projects get deployed?

Mostly onto internal hosts rather than cloud platforms: Docker Compose behind a shared TLS gateway on the devserver, k3s on the GPU boxes, and Caddy fronting the gx10 machine. Data and code are deliberately separated where it matters — this dashboard, for example, ships code through git and its enriched database by rsync, because the database is regenerable and not in version control. [ma-crm](/projects/ma-crm) is the one serverless outlier, on Cloudflare Workers with D1, KV and R2.

## What testing and quality practices show up?

Tests are treated as the gate on a session rather than a later chore. [Sovereign Translate](/projects/sovereign-translate) carries 437 tests, [Astrolabe](/projects/astrolabe-demo) 355 acceptance tests, [Summit](/projects/summit) ended its v2.0 milestone at 307. The more distinctive habit is proving a fix: regression tests are verified to fail against the pre-fix code by temporary revert, and thresholds are tuned against real fixtures rather than guessed — one OCR gate was retuned after measuring that the planned values fired on two documents that already worked.

## How fast does work ship?

Very fast when the scope is bounded. [ma-crm](/projects/ma-crm) was a complete platform port in one day across five planned sessions; [AI Registry](/projects/ai-registry) was built in two days and seven gated sessions; [AI Gateway](/projects/ai-dmz) had PII obfuscation, de-obfuscation and streaming working within two days. The pace has risen steadily: 179 sessions in July 2026, 183 in August, and 212 in the first twenty days of September.

## Is this breadth at the expense of depth?

The record argues otherwise: the top six projects carry nearly 600 sessions between them, and several have year-long histories with production deployments, migrations and multiple major versions. What breadth does reflect is a portfolio built around a small number of platforms — two GPU boxes and a gateway — with many applications plugging into them, so new projects start from an existing foundation rather than from scratch.

## What security and privacy work is in the portfolio?

[AI Gateway](/projects/ai-dmz) is the dedicated piece: PII obfuscation with streaming preserved, LDAP-backed RBAC with a default-deny posture on every endpoint, role-aware audit logging, and PII data compartmentalised behind its own role. Elsewhere the pattern is privacy by construction — no user text written to disk in Sovereign Translate, capability-link access with retention sweeps in [transmeet-server](/projects/transmeet-server), TOTP with lockouts and audit logs in the [M&A CRM](/projects/mama), and two independent security reviews recorded against that project.

## What is the session-tracking system itself?

[Star](/projects/star), this dashboard, scans both source trees for `/wrapup` session files, parses them into SQLite, enriches them with a locally hosted model, and serves a dark-first Next.js UI with hybrid keyword and vector search, a semantic atlas, a knowledge graph and a copilot that reads this knowledge base. Since September 2026 it redacts hostnames in its write path and indexes its own sessions too. The knowledge base is written on the laptop by a larger model because whole-history synthesis is beyond what the small on-prem serving model can do.

## Which projects have real users right now?

[NexusOS](/projects/nexusos) runs in production against a real organisational model. [transmeet-server](/projects/transmeet-server) and the [TransMeet](/projects/transmeet) extension serve staff across two Cisco Meeting Server deployments. [Sovereign Translate](/projects/sovereign-translate) is used by internal teams, including a Risk and Fraud group whose feedback drove a round of multi-script OCR work. [ADJAICENT](/projects/adjaicent) is published unlisted on the Chrome Web Store, the [M&A CRM](/projects/mama) is live on the internal cluster, and [RISE Interactive](/projects/RISE-interactive) runs a live deployment line.

## What was being worked on most recently?

September 2026 centres on [Star](/projects/star)'s retrieval course and redaction work, the gx10 box's model aliases and long-context benchmarks in [gx10-platform](/projects/gx10-platform), [Capacity Crunch](/projects/sls-2026)'s v4 rooms and YODA Day 1, [RISE Interactive](/projects/RISE-interactive)'s Build-versus-Run infrastructure roles, and paste-a-transcript in [transmeet-server](/projects/transmeet-server). Several releases are packed and waiting on a human step: TransMeet v3.21.0, [ADJAICENT](/projects/adjaicent) v1.0.8 and the transmeet-server production deploy.

## How are claims about AI quality checked?

By measurement, with the unflattering results kept. [Star](/projects/star) runs a hand-validated 45-question retrieval eval whose expected answers were found by SQL, never by the systems under test. It records that hybrid search could not be separated from semantic search, that graph expansion hurt ranking and that a LoRA fine-tune added no knowledge. [gx10-platform](/projects/gx10-platform) pre-registers its benchmark hypotheses, and it corrected its own earlier claim that the meeting pipeline was deterministic once a later run falsified it.

## What distinguishes this body of work overall?

Three things recur often enough to be positions rather than habits: the AI runs on owned hardware, with gateways and runbooks treated as first-class artefacts; problems are root-caused against the actual failing artefact and fixes chosen with their cost measured rather than assumed; and delivery is planned in gated sessions, a practice disciplined enough that it was eventually extracted into a shipped toolset. The written record of decisions and rationale — which is what makes this dashboard possible at all — is a by-product of that third one.
