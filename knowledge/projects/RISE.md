---
kind: project-brief
title: RISE Framework (Rapid Innovation in Software Execution)
project: RISE
sessions_through: 2025-12-15
generated: 2026-07-28
---

## What it is

The RISE Framework is the origin document repository of the RISE family: a strategy and methodology repo, not an application. It frames the problem — engineering organizations facing an inflection point as AI becomes embedded in mainstream software development — and lays out a standardized approach to rapid software execution with AI-driven workflows. Everything else in the family implements or extends it: [RISE Interactive](/projects/RISE-interactive) is the assessment web app built on the framework, [RISE Interactive (TWS line)](/projects/RISE-TWS) is its parallel deployment line, and [RISE Mini](/projects/rise-mini) packages the framework's workshop format into a hands-on kit.

## Evolution

All five sessions fall in a twelve-day window in December 2025, and they are commit-derived summaries rather than full session write-ups, so the record is thin but clear in shape. Work opened on 2025-12-04 with the initial commits establishing the strategic framework and a phased implementation roadmap ("phased", "expecting trouble"). The roadmap was completed the next day, and the 2025-12-06 session added governance frameworks and assessment methodology alongside a GitLab-related commit. The remaining sessions were documentation refinement: README updates for clarity and onboarding (2025-12-08) and the creation of `ai.md` (2025-12-15), described as the foundational framing for AI integration. After that the repo went quiet — by late February 2026 the framework's centre of gravity had moved to the RISE Interactive application, whose sessions describe assessments, role scorecards, and training modules that operationalize what this repo defined.

## Key decisions

The commit-level session data records what was produced, not the reasoning behind it, so only direction-of-travel decisions are visible:

- **A phased roadmap from the outset** — the first day's commits already structured the work into phases rather than a single deliverable, and the roadmap was treated as a first-class artifact completed before further content.
- **Governance and assessment defined at the framework level** — the 2025-12-06 session formalized governance frameworks and assessment methodologies in the docs repo itself, which is the assessment structure the later applications implement.
- **AI integration written down as its own foundation** — the final session's `ai.md` separated the AI-integration framing from the general framework documentation.

## Current state

A complete, static strategy repository: framework definition, phased roadmap, governance and assessment methodology, and AI-integration notes. No sessions have landed since 2025-12-15, and there is no code — the repo's tech list is empty. Its content lives on through the applications: the six-dimension, role-based maturity assessment that RISE Interactive ships is the framework in executable form.

## Open threads

- No remaining work was recorded in any session, and none of the five summaries lists follow-ups; the repo appears intentionally finished as a v1 framework document.
- Whether framework evolution (for example the function-agnostic expansion guide written in RISE Interactive in July 2026) should flow back into this repo is not addressed anywhere in the session record.
