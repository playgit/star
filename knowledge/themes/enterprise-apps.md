---
kind: theme
title: Enterprise applications
generated: 2026-10-27
---

The enterprise applications share a shape: replace a spreadsheet, an inbox or an undocumented
process with one system that holds the truth and records how it changed.

[NexusOS](/projects/nexusos) is the largest single body of work at 181 sessions. An organisation
records its structure as a tree of Groups and Nodes, declares what each part offers, and models
the contracts between them, against roughly 200 positions and 4,700 contracts, with a
change-cascade analyser that answers what breaks if a part changes. [IT Asset
Consolidator](/projects/it-assets) merges dozens of site asset spreadsheets into one reviewed
dataset. [Summit](/projects/summit) replaces the emails and chat groups around a corporate event.
The [M&A CRM](/projects/mama) replaces an emailed Excel sheet with a deal pipeline, and exists
twice, on Kubernetes and as [ma-crm](/projects/ma-crm) on Cloudflare. [AI Registry](/projects/ai-registry)
becomes the system of record for AI work itself.

Autumn 2026 added three more of the same kind. [Action Tracker](/projects/action-tracker) turns a
person's Exchange inboxes into one reviewed list of actions, each tied to the quote it came from,
and is in pilot on the corporate Kubernetes platform. [Runsheet](/projects/runsheet) replaces an
event's emailed run-of-show with a shared live page where each supplier owns a column.
[Compass](/projects/gods-eye) prototypes three ways to run an executive team's weekly management
rhythm over one generated data set, and is moving towards a capture-first rollout.

The recurring decisions favour auditability and correctness under concurrency over convenience.
Pick-lists are lookup tables rather than enums, stage changes go through one endpoint so history
is always written, and append-only logs sit beside denormalised status fields. Runsheet enforces
its rules (last admin, last owner, day locks, stale reads) as guards inside the same database batch
as the write, so two people acting at once cannot both succeed. Action Tracker locks an email
before its actions so concurrent decisions take turns, and [RISE Interactive](/projects/RISE-interactive)
asserts that team headcounts reconcile to the total. A line that recurs across these projects
states the common rule: nothing is silently dropped. A failure is kept, flagged and shown, not
discarded.
