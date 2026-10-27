---
kind: project-brief
title: findserver
project: findserver
sessions_through: 2026-10-23
generated: 2026-10-27
---

## What it is

findserver is a Python command-line tool that works out, to city level, where a domain's servers are hosted. Collectors gather evidence from DNS, registry, routing, geolocation, facility, anycast, CDN and header sources; a classifier gives each IP a role (CDN edge, DNS, mail, back office, suspect, candidate origin), and fusion scores the city claims into an auditable report. It is passive-first: anything above the passive tier runs only when the user asserts authorisation and gives a contact.

## Evolution

All thirteen sessions fell on 23 October 2026, many of them run by autopilot. The first five built the spine: a pydantic evidence model and Typer CLI; an authorisation, rate-limit and cost gate with an audit log and one shared HTTP client; then DNS, registry, BGP, geolocation, facility, anycast and CDN collectors, with PoP-code decoders. Tests grew from 24 to 90.

A re-verification pass then audited each session against the plan and found real defects: half-met logging, a concurrency hole in the rate limiter, a rule letting an active collector bypass the gate, collectors swallowing budget aborts, and lookups quietly using the machine's own resolver. Fixing that showed the live gate, which expects one of the reference domain's addresses inside particular hosting networks, had only passed by breaking the plan's public-resolver rule; Kam chose to reword the assertion rather than bend the rule.

The role classifier and the header, TLS and certificate-transparency collectors completed Phase 1's evidence inputs, followed by fusion, the report and an offline rescore. Acceptance then stalled outside the code: every run against the reference domain was killed about 34 seconds in, along with the whole VS Code process tree, on a machine running Palo Alto Cortex XDR.

## Key decisions

- **The dry run and the live gate share one rule**: the gate reuses the registry's skip reason, so a dry run's plan cannot disagree with a live run.
- **Tests stay on public resolvers, even when that fails a gate**, because a gate that passes only by breaking the boundary hasn't passed. Letting a covering prefix's origin count, from public routing data, kept that hosting lead without a machine-dependent exception.
- **One vote per evidence family**: all geolocation vendors share one, so three databases naming the same city count once, not as independent corroboration.
- **Never fabricate a subject**: an archived PoP header names the edge city but not the edge IP, so the claim's subject may be a hostname rather than an invented address.
- **The acceptance test skips without its fixture**, keeping "full suite green" meaningful, and the fixture is recorded on public resolvers only so it reproduces on any machine.

## Current state

Phase 1 is written: twelve collectors (two active), the role classifier, fusion, Markdown and JSON reports and an offline rescore, using free data tiers by default. It has 229 unit tests, with ruff, format and mypy clean. Acceptance is blocked (tracker row 7 ⛔) on the reference domain's fixture, which the build machine cannot record.

## Open threads

- **Record the fixture on a machine without Cortex XDR**, on public resolvers only; once it is committed, the acceptance test turns itself on.
- **Prove Phase 1 on it**: the acceptance test, a byte-identical offline rescore and a passive run under five minutes. Scoring is pure, so failures reproduce offline. That closes Session 7.
- **The next phase is unstarted**: passive-DNS history in Session 8, where the plan expects the hosting lead to survive, and consumers of the certificate data.
