---
kind: theme
title: Enterprise applications
generated: 2026-12-23
---

The enterprise applications share a shape: replace a spreadsheet, an inbox, a prototype or an
undocumented process with one system that holds the truth and records how it changed.

[NexusOS](/projects/nexusos) is the largest at 181 sessions. An organisation records its structure
as a tree of Groups and Nodes, declares what each part offers and models the contracts between them,
with a change-cascade analyser that answers what breaks if a part changes. [IT Asset
Consolidator](/projects/it-assets) merges dozens of site spreadsheets into one reviewed dataset. The
[M&A CRM](/projects/mama) replaces an emailed Excel sheet with a deal pipeline, and exists twice, on
Kubernetes and as [ma-crm](/projects/ma-crm) on Cloudflare. [AI Registry](/projects/ai-registry) is
the system of record for AI work itself.

Autumn added four more. [Clarity](/projects/action-tracker) turns a person's Exchange inboxes into
one reviewed list of actions, each tied to the quote it came from, and since December takes tasks
from chat messages and wiki pages through a browser side panel. The [Campaign briefing
tool](/projects/campaign-brief) rebuilds a colleague's single-file prototype as a multi-user app: a
marketer briefs a campaign once, and marketing operations gets one brief to build from and its
tickets made in Jira. [Compass](/projects/gods-eye) builds the record of a weekly management rhythm
from the meetings themselves. [Runsheet](/projects/runsheet) replaces an event's emailed run-of-show
with a shared live page where each supplier owns a column.

What changed at the end of the year is who steers them. The Campaign briefing tool finished twelve
roadmaps after its first, most of them answering its users, and now sends each batch of feedback
back as one sheet of questions with recommendations before anything is planned. Every Jira ticket is
made with the sender's own token, because marketing operations wanted a person's name on each one.

The recurring decisions favour auditability and correctness under concurrency over convenience.
Stage changes go through one endpoint so history is always written. Runsheet enforces its rules
inside the same database batch as the write, so two people acting at once cannot both succeed, and
the Campaign briefing tool applies every edit as a typed operation, in the browser and again on the
locked row. One line recurs across these projects: nothing is silently dropped. A failure is kept,
flagged and shown, not discarded.
