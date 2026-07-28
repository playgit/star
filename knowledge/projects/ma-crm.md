---
kind: project-brief
title: ma-crm
project: ma-crm
sessions_through: 2026-06-14
generated: 2026-07-28
---

**What it is** — ma-crm is the Cloudflare-native port of the M&A CRM (the `mama` repo): the same React 19 deal-pipeline SPA, re-hosted on Cloudflare Workers with a Hono HTTP layer, D1 for data, KV for rate limiting/lockouts, and R2 for backups. It exists to give the Kubernetes-hosted original a serverless twin — deployed in parallel, not as a replacement.

**Evolution** — The entire migration ran as a planned five-session sprint on 2026-06-13, plus a follow-up the next day. Session 1 scaffolded the repo: the SPA copied verbatim from `mama`, Fastify/better-sqlite3/otplib dependencies swapped for hono/otpauth/wrangler, and real D1/KV/R2 resources provisioned. Session 2 ported the data layer to D1 with Wrangler SQL migrations and an async pipeline repo, tested via `@cloudflare/vitest-pool-workers` (whose v4 API had to be reverse-engineered from the installed types — the published docs describe v3). Session 3, the highest-risk phase, moved auth crypto onto Workers-native WebCrypto (HKDF-derived AES-256-GCM key, `otpauth` for TOTP, KV-backed lockouts). Session 4 built the full Hono `/api/*` surface while preserving the frozen frontend API contract exactly. Session 5 added a monthly backup cron to R2, a guarded first-admin bootstrap route, CI, and a live deploy with the auth flow verified end-to-end against the running Worker. On 2026-06-14 a custom domain was attached for enroll links and the admin user lifecycle was completed (re-enable, resend login link, permanent delete) — features `mama` later ported back.

**Key decisions**
- WebCrypto directly, not the `nodejs_compat` shim — with a clean two-part AES-GCM stored format and no backward-compat tag-splitting, because the fresh D1 database was empty and needed no migration.
- Parallel deploy, no decommission: the K8S app and the `mama` source project stay live; this roadmap only stands Cloudflare up alongside them (user decision).
- Monthly backups with 6-month R2 lifecycle rotation instead of nightly ("nightly is insane"), because D1 Time Travel already provides 30-day point-in-time recovery and the R2 export is only a coarse off-database snapshot.
- `scheduled()` awaits the backup rather than using `ctx.waitUntil`, because the fire-and-forget promise was observably dropped before the R2 PUT settled (handler returned 200, no object written).
- Per-route `requireSession` on pipeline routes instead of a router-wide `use('*')`, because the merged `/api` prefix would have captured the public auth routes and 401'd login itself.
- Permanent delete guarded to disabled-only users (server and UI), making deletion a deliberate two-step action and ensuring a logged-in admin can never delete themselves; audit rows are kept on hard delete.

**Current state** — Live on Cloudflare Workers with the custom domain `ma-crm.client-a.example` attached; typecheck clean and all 58 tests passing. The 2026-06-14 user-lifecycle and domain changes were committed but not yet redeployed — the `PUBLIC_BASE_URL` change only takes effect after a rebuild and `wrangler deploy`.

**Open threads**
- Redeploy so the custom-domain enroll links go live (`npm run build` then `wrangler deploy`).
- Manual UI smoke test of the new admin buttons (create → resend link → disable → re-enable → delete).
- Four high-severity `npm audit` advisories in transitive deps were noted as out of scope and never triaged.
- The gated decommission of the K8S deployment remains an explicitly deferred decision.
