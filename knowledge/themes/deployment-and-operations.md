---
kind: theme
title: Deployment and operations
generated: 2026-07-28
---

Very little in this portfolio stops at "works on my machine". The deployment targets span the whole spectrum: Kubernetes ([mama](/projects/mama) validated its manifests against live cluster RBAC and ResourceQuota constraints; [marvin-base](/projects/marvin-base) runs a k3s platform namespace), Cloudflare Workers ([ma-crm](/projects/ma-crm) live with D1, KV, R2, and a monthly backup cron), Docker hosts ([ai-hub](/projects/ai-hub), [poc-show](/projects/poc-show), [rise-mini](/projects/rise-mini)'s 49MB nginx image), the Chrome Web Store ([TransMeet](/projects/transmeet), [ADJAICENT](/projects/adjaicent)), Cloudflare Pages, and a PyInstaller Windows desktop build ([it-assets](/projects/it-assets)).

Operational tooling is its own project line. [TLS Gateway for Docker Services](/projects/TLS-setup) centralizes HTTPS for every Compose service on a host behind one Nginx container with config-driven setup, cross-project network reach, and a full-reset "nuke" option — it fronts the devserver apps referenced across other briefs. [marvin-base](/projects/marvin-base) is operations as a discipline: disaster-recovery audits, image digest pinning after a real disk-pressure eviction, a connmark-based fix for 25 GbE asymmetric routing, blackbox synthetic probes, TLS-expiry alerts, and tiered Grafana dashboards.

The July 2026 [RISE Interactive](/projects/RISE-interactive) work shows the production-standards end: an eight-session Pluto Silver adaptation delivering ECS logging with PII redaction, security headers, Zod validation, a PostgreSQL upgrade, Prometheus alerts with SOPs, a Helm chart, and a GitLab CDP pipeline (blocked only on corporate access). Observability is treated as a feature: [transmeet-server](/projects/transmeet-server) exposes pipeline-funnel counters and ingest-to-summary SLO histograms scraped by the platform, and [ai-dmz](/projects/ai-dmz) ships Grafana/Prometheus alongside backup/restore and LDAP guides. The recurring stance is that a service is not done until it has metrics, alerts, runbooks, and a tested recovery path.
