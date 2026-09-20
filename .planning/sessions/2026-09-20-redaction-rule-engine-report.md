# Session: The redaction rule, the engine, and the dry-run report

**Date:** 2026-09-20
**Branch:** main
**Roadmap:** `.planning/hostname-redaction`

## Summary

Session 1 of 3. Built the redaction engine and the report Kam approves before anything is written —
and **wrote no data**: `data/star.db`'s md5 is unchanged, no `.md` under `.planning/sessions/` or
`knowledge/` was touched, and the only files that changed are the three new ones plus four script
lines in `package.json`.

`src/lib/redact.ts` is the rule: three explicit tables (25 private suffixes, 1 exact alias, 42
vendor domains, 53 exempt dotted names), one candidate regex, one longest-suffix-wins classifier,
and three ordered passes — **emails → hosts → IPs**. That order is what keeps
`git@git.internal.ru.com` readable as an ssh remote while `kam@kamstar.net` becomes `[email]`.
`scripts/redact.ts` applies it read-only to every text column of eight tables and to the on-disk
session sources, in four modes (`--report` / `--check` / `--changed-sessions` /
`--stale-enriched`). `scripts/lab/redact-check.ts` is 125 pure cases, including every false
positive the survey found and an idempotence sweep over the whole case corpus.

The report did its job immediately: its first run surfaced four things the plan's tables did not
cover, and fixing them cut the `unclassified` section from **hundreds of entries to one**. Two
table gaps were put to Kam and answered (`pageassist.xyz` → private; `gx10.local` / `domain.local`
/ `svc.cluster.local` → exempt), closing the tracker's one hold-out. The rule now changes 166 of
1,128 sessions and would report 1,496 leaks against today's DB, which is exactly what
`redact:check` must refuse to push in Session 2.

The session stops here, at the human gate, as PLAN §4 requires. The tracker row stays 🟡.

## Changes

- `src/lib/redact.ts` (new) — the rule. `PRIVATE_SUFFIXES`, `HOST_ALIASES`, `VENDOR_DOMAINS`,
  `EXEMPT_DOMAINS`, `GENERIC_LOCAL_PARTS`, `EXEMPT_IPS` as typed exported consts (in code, not
  `config/`: `config/` is excluded from the Docker image and a security control must not silently
  no-op because a file is missing). `redactText`, `findLeaks`, `classifyDomain`, `findDomains`,
  `isReportableDomain`.
  - **One scanner, two readers.** `scan()` returns every edit it would make; `redactText` applies
    them and `findLeaks` reports them, so the redactor and the guard can never disagree about what
    counts as a leak. `findLeaks(redactText(s)).length === 0` is the invariant the roadmap rests on.
  - **Label boundaries** come from the candidate regex's guards, not from post-processing:
    `notkampoc.gsq.internal` is one candidate with the prefix `notkampoc`, never a
    `kampoc.gsq.internal` alias hit inside a longer label. Path, port and query simply fall outside
    the match, so `tm.expertsplus.ai/v1` and `kampoc.gsq.internal:3010` need no special case.
  - **Longest-match-wins** across all three tables, tie-broken exempt > private > vendor. That is
    what makes `host.docker.internal` beat the `.internal` catch-all and `kamstar1.workers.dev`
    beat the vendor `workers.dev`, without any hand-authored ordering.
  - **Idempotence is structural**: `[email]` and `[ip]` hold no dot or `@`, and `EXEMPT_DOMAINS`
    carries the RFC 2606 reserved suffixes, so every pseudonym the engine emits classifies exempt
    on the next pass.
- `scripts/redact.ts` (new) — the report and the guard. Opens its own
  `new Database(path, { readonly: true, fileMustExist: true })` rather than `getDb()`, because
  `getDb()` runs `initSchema` and would touch the file. `--apply` is explicitly refused with a
  pointer to Session 2.
- `scripts/lab/redact-check.ts` (new) — 125 cases in the `Case[]` + `✓/✗` + `process.exit(1)`
  shape of `kg-norm-check.ts`. The last two cases sweep **every** input the file uses for
  idempotence and cleanliness, so the property is re-checked whenever a case is added.
- `package.json` — `redact`, `redact:report`, `redact:check`, `lab:redact`. The bare `redact`
  entry exists because PLAN §5 S2's backfill calls `npm run redact -- --stale-enriched --apply`.

## Decisions & Rationale

- **`pageassist.xyz` → private** (`legacy-brand.example`, subdomains keep). Kam's call, asked
  because the tracker listed it as the one hold-out. Context reads "New Adjaicent brand icon +
  legacy `pageassist.xyz` URL cleanup" — his own former brand, so it belongs with `kamstar.net`
  rather than with the public OSS project of the same name. Closes that open item.
- **`.local` names beyond `nexusos.local` → exempt.** Kam's call. `gx10.local`, `domain.local`
  (the `SRV01.domain.local` placeholder in an it-assets dedupe example) and `svc.cluster.local`
  join `EXEMPT_DOMAINS`. mDNS and cluster suffixes carry nothing past the bare label, and PLAN §3
  already decided bare labels survive — so redacting `gx10.local` buys nothing and breaks the
  Caddyfile prose. `nexusos.local` stays private as PLAN §2 says.
- **The vendor list was enumerated from the corpus, not invented.** PLAN §2's vendor list ends in
  "…" and §5 S1 never spells it out, so a read-only dotted-token histogram over all eight tables
  gave the 206 distinct domain-shaped tokens, and every public vendor in it is now an entry.
- **`.sh` is a real TLD, and that shaped the report.** `install.sh` (159), `smoke.sh` (156),
  `test.sh` (140) and ~60 more shell-script names are the largest source of domain-shaped tokens
  in the corpus. They can never reach `redactText`, which only matches explicit entries — but they
  would drown the triage list, so `REPORT_TLDS` gates the `unclassified` section only, and never
  redaction.
- **README.md / CLAUDE.md are not scanned as files.** Only their first paragraph reaches the DB,
  via `describeFromMarkdown`, as `projects.description` / `projects.readme_excerpt` — and those
  are already counted as DB columns. Scanning them whole double-counted and buried the triage list
  under the READMEs of ~30 vendored third-party forks (1,482 hits for
  `avatars.githubusercontent.com` alone). Dropping them took the file scan from 405 files / 81
  repos to 196 / 31, and the unclassified list from hundreds to 13.
- **Four table additions the plan could not have known about**, all found by reading the report:
  - `ru.com` (private, `first`) — an **ellipsised** host in a session table,
    `` `wanda-gpu-2…ru.com` (via the org nginx reverse proxy) ``, breaks the token and leaves the
    parent domain behind. The two longer `*.ru.com` suffixes still win by length.
  - `cfargotunnel.com` (private, `hash`) — a Cloudflare-owned domain whose *subdomain* is the
    secret: the tunnel UUID routing `evo.expertsplus.ai`. Exactly the case `hash` exists for.
  - `tekn.group` (private) — a real org domain found beside `kapa.group` in a user-management
    session. The deny-list surfacing a new client domain for triage is the whole design working.
  - `pytorch.org`, `npmjs.org/com`, `sheetjs.com`, `quay.io`, `draw.io`, `diagrams.net` (vendor);
    `dockerfile.dev`, `memory.oom.group`, `system.run`, `example.local`, `test.local` (exempt).
- **Two engine fixes the corpus forced**, both narrowing rather than widening:
  - `_` after a candidate means it is code, not a host. `settings.APP_VERSION` (50 hits) and
    `jobs.live_transcript_text` (12) were being read as `settings.app` and `jobs.live`. The right
    guard now rejects a following underscore, which is not a hostname character.
  - An octet with a leading zero is a serial, not an address: `13.3.1.008` was becoming `[ip]`.
- **`findLeaks` also does a residual scan**, which `redactText` then fixes. `HOST_RE` matches a
  whole dotted token, so a private suffix buried in a token whose *last* label is not a domain
  (`foo.kamstar.net.backup`) would classify as unclassified and leak silently. A false negative
  here ships private data, so the dotted private suffixes are also looked for directly, at a label
  boundary. Deliberately private-only and dotted-only: the bare `internal` catch-all would match
  the English word and a vendor needle would flag `notgithub.com`. The corpus currently has **zero**
  residuals, which is the answer you want from a belt-and-braces check.
- **`--check` is strict and DB-only.** Any leak, vendor included, fails it — after Session 2's
  backfill there should be none of either. The on-disk source files are counted in the report but
  are not a gate, because PLAN §3 decided they are never rewritten.
- **The tables were not changed away from PLAN §2 where PLAN was explicit.** In particular
  `robo.ru.com` keeps `hash`, despite the readability cost described below. The Session 1 report is
  what Kam approves; diverging from the plan silently would defeat the gate.

## Remaining Work

**The human gate. Nothing proceeds until Kam approves the rule** (`npm run redact:report`).

One thing to decide while reading it: **`robo.ru.com` uses `hash`, and two it-assets sessions are
*about* the hostnames it hashes.** Session #77 ("Hostname Scoring Refactor & Cross-Match Fix")
reads "structured hostnames like `SCM-APPS01-ESLU` were cross-matching wrong FQDNs
(`LSW-APPS01-LATR.ru-corp.robo.ru.com`) at 68% confidence. The shared middle token `APPS01`
inflated fuzzy scores" — and under `hash` that FQDN becomes `hf9f8.client-c.example`, so the
sentence still parses but loses its evidence. Session #78 is the same shape. The options are (a)
keep `hash` as PLAN §2 says — asset tags are the most identifying strings in the corpus and 2 of 7
sessions lose their example; or (b) switch `robo.ru.com` to `first`, giving
`lsw-apps01-latr.client-c.example`, which keeps the token story and keeps the asset tag. Session 2
records whichever he picks.

Also still open and unchanged: dotless ssh targets (`ks@evo`) are **off by default**;
`npm run redact:report -- --ssh-targets` shows what turning them on would do.

Everything else is Session 2: the four write-path seams, `hasPersonalData`, the `dropped[]` quote
leak, `extract-graph --sessions`, the `sync-data.sh` guard, the 7 `knowledge/projects/*.md` fixes,
the `kg-overrides.json` retire/re-point, the backfill, and `docs/lab/10-redaction.md`.

## Resumption Context

The rule is `src/lib/redact.ts` and it is importable from both `scripts/` and `src/`. Session 2
wires it into `scripts/ingest.ts` (three seams), `scripts/knowledge-sync.ts` and
`src/lib/kg/norm.ts`, then runs the backfill in PLAN §5 S2's order and puts `npm run redact:check`
in `scripts/sync-data.sh` immediately before `push:db`.

What today's DB would do, for comparison after the backfill:

```
npm run redact:report          # 166 sessions change; unclassified = 1 (a build hash)
npm run redact -- --changed-sessions   # 166 ids, for graph:extract --sessions
npm run redact -- --stale-enriched     # session 219, session 495 — re-enrich only these two
npm run redact:check           # exits 1 with 1,496 leaks today; must exit 0 after Session 2
```

Per-column: `sessions.summary` 93/1,128, `remaining_work` 65, `resumption` 57, `changes` 52,
`decisions` 39, `title` 8, `value_bullets` 2; `chunks.text` 312/5,825; `kg_mentions.quote`
87/22,270; `kg_raw.json` 67/1,128; `kg_nodes.name` 38/8,982; `kg_aliases.surface` 28/8,062;
`knowledge.content` 8/44. `sessions.headline`, `projects.tagline/overview/category` and
`knowledge.title` are clean. On disk, 196 of 1,105 session sources across 31 repos hold a match —
not rewritten, by PLAN §3.

`npm run lab:redact -- "some.host or a whole sentence"` prints one string's class, redaction and
leaks, which is the fastest way to interrogate a rule.
