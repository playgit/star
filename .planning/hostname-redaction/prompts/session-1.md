---
model: fable
effort: max
rationale: "a missed suffix ships private data and an over-broad match silently corrupts 750+ records; the lab cases are the only automated guard"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model fable` and `/effort max` (autopilot applies it automatically).

---

# Session 1 of 3 — The rule, the engine, the report

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/hostname-redaction/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 1"; `TRACKER.md` — mark row 1 🟡.
2. `PROMPT.md` in the same directory — the original ask, kept for context. **PLAN.md supersedes it**; §3 lists every divergence and why. Don't re-derive its survey numbers; PLAN §1 has the measured ones.
3. `CLAUDE.md`; `src/lib/kg/norm.ts` (`hasPersonalData` `:174`, `EMAIL_RE`/`USER_AT_HOST_RE`/`SECRET_RE` `:159-171`), `scripts/lab/kg-norm-check.ts` (the test harness shape you are copying), `scripts/ingest.ts:92-100` (the existing credential/blob filter — the precedent, not the seam), `src/lib/db.ts:116-282` (every text column).

## Objective

A reviewable redaction engine and a dry-run report Kam can approve. **No data is written** — not the DB, not the source files. The report *is* the deliverable.

## Do

1. **`src/lib/redact.ts`** — the three tables from PLAN §2 as typed exported consts (`PRIVATE_SUFFIXES`, `HOST_ALIASES`, `VENDOR_DOMAINS`, `EXEMPT_DOMAINS`, `GENERIC_LOCAL_PARTS`, `EXEMPT_IPS`). Tables live in code, not `config/`: `config/` is excluded from the Docker image and a security control must not silently no-op because a file is missing. Exports:
   - `redactText(s, opts?)` — **emails → hosts → IPs, in that order.** That order is what keeps `git@git.internal.ru.com` readable as an ssh remote while `kam@kamstar.net` becomes `[email]`.
   - `findLeaks(s)` — every deny-listed suffix, non-exempt email and non-exempt IP still present, with its offset and the rule that should have caught it.
   - `classifyDomain(d)` → `"private" | "vendor" | "exempt" | "unclassified"`.
   - Matching: case-insensitive; respects **label boundaries** (`notkampoc.gsq.internal` must not match as a suffix inside a longer label); leaves path/port/query attached (`tm.expertsplus.ai/v1` → `tm.client-a.example/v1`, `kampoc.gsq.internal:3010` → `devserver.internal.example:3010`); works inside backticks, inside URLs, and inside the JSON string that is `sessions.changes`. Subdomain modes per PLAN §2: `keep` / `first` / `hash`.
2. **`scripts/redact.ts`** + `redact:report` / `redact:check` in `package.json`. Four modes:
   - `--report` — dry run over every text column of `sessions`, `projects`, `knowledge`, `chunks`, `kg_nodes`, `kg_aliases`, `kg_mentions`, `kg_raw` **and** the 137 on-disk source files. Grouped by rule, with before/after prose samples, per-column row counts, and a final **`unclassified`** section showing each unrecognised domain in context.
   - `--check` — exit non-zero if any leak survives anywhere in the DB. Silent on success.
   - `--changed-sessions` — session ids whose text would change, one per line (Session 2 feeds these to `graph:extract --sessions`).
   - `--stale-enriched` — session and project ids whose *enrich-owned* columns (`headline`, `value_bullets`, `tagline`, `overview`, `category`) hold a leak. **Read-only in this session**; the `--apply` half lands in Session 2.
   - `tsx` scripts don't load `.env.local` and run as CommonJS — call `loadLocalEnv()` from `scripts/lib/env.ts` and wrap the flow in `main().catch(…)` like `scripts/embed.ts`.
3. **`scripts/lab/redact-check.ts`** → `npm run lab:redact`, following the `Case[]` + `✓/✗` + `process.exit(1)` shape of `scripts/lab/kg-norm-check.ts`. Pure, offline, no DB. Minimum coverage:
   - Every false positive the survey found: `llama.cpp`, `window.confirm`, `chrome.storage.sync`, `audioContext.destination`, `gx10-meet.service`, `template.potx`, `env.production`, `wrangler.jsonc`, `schema.prisma`, `sqlite3.connect`, `document.execCommand`.
   - Every exempt dotted name: `networking.k8s.io`, `app.kubernetes.io`, `cert-manager.io`, `socket.io`, `harness.api.app`, `chainlit.server.app`, `asyncio.run`, `subprocess.run`, `window.location.host`, `host.docker.internal`, and **`BeatAction.link`** — a `SceneRef` field on a `BeatAction`, the one dotted name in the flagged set that turned out to be code rather than a domain.
   - The email-routing domains as a set: `kapa.group`, `vinu.group`, `tava.group` must each map to a **distinct** pseudonym, because the sessions that mention them are *about* routing between them (`kapa.group → primary, vinu.group → vinu, else → external`). The bare code property `node.group` stays untouched — the rules are exact registrable domains, never the `.group` TLD.
   - Each private suffix with its subdomain mode, including `wanda-gpu-2-a.lat.internal.ru.com` staying distinct from `wanda-gpu-2.lat.internal.ru.com`, and the `kampoc.` → `devserver.` exact alias.
   - Email order: `git@git.internal.ru.com` kept-then-host-rewritten, `kam@kamstar.net` → `[email]`, `test@example.com` untouched.
   - IPs: `10.107.32.41:8000` → `[ip]:8000`, `127.0.0.1` / `8.8.8.8` untouched, and a version-string negative.
   - **Idempotence**: `redactText(redactText(s)) === redactText(s)` over the whole case corpus.

## Boundaries

No writes to `data/star.db`. No edits to any `.md` under `.planning/sessions/` or `knowledge/`. No changes to `scripts/ingest.ts`, `scripts/knowledge-sync.ts`, `src/lib/kg/norm.ts`, `scripts/extract-graph.ts` or `scripts/sync-data.sh` — those are Session 2. Don't touch `eval/`. Don't run `npm run sync`, `npm run ingest` or `npm run embed`.

## Verification gate

- `npm run lab:redact` — all cases pass, including idempotence and every survey false positive.
- `npm run redact:report` produces the report; its `unclassified` section is readable and short. The seven domains the survey first flagged were classified on 2026-09-20 (PLAN §2) and must **not** appear there — if they do, the tables are wrong.
- `git status` shows **no** modification to `data/star.db`, `knowledge/`, or anything outside the three new files and `package.json`.
- `npx tsc --noEmit && npm run lint` clean.
- **Human gate: Kam reads the report and approves the rule.**

## Finish

1. Confirm the gate's automated lines passed, then **surface the report to Kam and stop for approval**.
2. Session summary (`wrapup` format, `**Roadmap:** .planning/hostname-redaction`); one commit.
3. `TRACKER.md`: row 1 → **✅ only once Kam has approved the rule**, recording any table edits he asked for. If the code is done but approval is still pending, leave the row **🟡** with "report produced, awaiting approval" and **stop** — do not output Session 2's prompt. An unattended run always stops here.
4. Once approved: output `prompts/session-2.md` (without frontmatter; mention `/model opus` `/effort max`).
