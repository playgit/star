# Hostname Redaction — Build Plan

> **Status:** scaffolded 2026-09-20 from the approved plan-mode plan; 3 sessions. Run the next with `/session`.

## 1. Context

Star holds no Person entities by design. Kam wants the same rule for **hostnames**: internal
infrastructure names, his own domains and client/company domains must not appear in any data that
can be queried — not in `data/star.db`, not in the embeddings, not in the knowledge graph — and a
**guard** must stop the next ingest putting them back.

This is the blocking item for the finished `embeddings-graph-lora` roadmap. Two approved items are
paused behind it (`.planning/embeddings-graph-lora/TRACKER.md:61-71`, `:124-133`): the fusion
measurement, because redaction moves the corpus it would measure, and indexing Star itself, because
Star's own 27 session logs are the densest source of internal hostnames in the corpus. Both are
Session 3 here.

The transformation is **lossy and one-way** over 1,128 session records, so the rule is approved from
a dry-run report before anything is written. That gate is the boundary between Session 1 and
Session 2, and it is the reason this is three sessions rather than one.

**Source of truth.** This PLAN.md supersedes the plan-mode file it was scaffolded from
(`~/.claude/plans/read-planning-hostname-redaction-prompt-cosmic-peacock.md`) and the original brief
(`.planning/hostname-redaction/PROMPT.md`, which stays as the record of the ask). Where they differ,
this file wins; §3 lists every divergence and why.

**Frozen / signed off (do not change):**
- `src/lib/parse-session.ts` — frozen by the previous roadmap's PLAN.md. Redaction goes *around* it,
  between `parseSession` and the upsert, never inside it.
- `eval/questions.jsonl` — the retrieval yardstick. Its sha is recorded in five result files
  (`scripts/lib/eval-set.ts:129`); editing it invalidates every recorded comparison.
- `scripts/enrich.ts`, `scripts/embed.ts`, `scripts/atlas.ts`, `scripts/build-graph.ts`,
  `src/lib/kg/resolve.ts` — all correctly derive from the DB, so a clean DB is enough.
- `config/portfolio.json` (`copilot`/`embeddings` base URLs), `.env.local`, `scripts/push-db.sh`,
  `scripts/deploy.sh`, `docker-compose.yml`, `next.config.ts` — these **must keep real hostnames to
  function**. Session 3 touches `skipEntries` only.

### What the survey actually found

A **suffix-driven** scan over every text-bearing table gives a far smaller blast radius than
PROMPT.md's broad dotted-name regex suggested:

| | PROMPT.md (broad regex) | suffix-driven (measured 2026-09-20) |
|---|---|---|
| `sessions` rows | 752 / 1,128 | **120 / 1,128** |
| `chunks` rows | 1,440 / 5,825 | **225 / 5,825** |
| `kg_raw` rows | 281 / 1,128 | **57 / 1,128** |
| `kg_nodes` | 215 / 8,982 | **35 / 8,982** |
| `knowledge` rows | 14 / 44 | **7 / 44** |
| on-disk `.md` | "~1,000 across ~30 repos" | **137 / 1,088 across 26 repos** |

The **last label** of a dotted token is a near-perfect discriminator. `llama.cpp`, `window.confirm`,
`chrome.storage.sync`, `gx10-meet.service`, `env.production`, `wrangler.jsonc` and the 6,458 `*.py` /
9,994 `*.ts` / 11,466 `*.md` tokens all end in labels that are not TLDs. Only ~90 distinct strings in
the whole corpus end in a real TLD position, and they are individually reviewable — which is why an
explicit list, not a shape heuristic, is the right instrument, and why PROMPT.md's central fear
(false positives corrupting technical prose) is answerable rather than inherent.

## 2. Target architecture

One pure module, four write-path seams, one guard.

```
SOURCE (untouched)                  WRITE PATH                         DERIVED (regenerated)
.planning/sessions/*.md  ─┐
  across 26 repos         │   scripts/ingest.ts :242 ─┐
                          ├──▶   (wrapup sessions)    │
README.md / CLAUDE.md     │   scripts/ingest.ts :167 ─┤
  per project             │     (--git-sessions)      ├─▶ sessions   ─┬─▶ chunks ─▶ vec_chunks
                          │   scripts/ingest.ts :92  ─┤    projects   │   (text_hash reconcile)
knowledge/**/*.md        ─┘     (describeFromMarkdown)│    knowledge  ├─▶ *_fts (contentless)
  (the 7 fixed at source)     scripts/knowledge-sync ─┘               ├─▶ atlas_* (full rebuild)
                                      │                               │
                                      │   redactText()                └─▶ kg_raw ─▶ kg_nodes
                                      ▼                                   (targeted   kg_aliases
                            ┌───────────────────────┐                      re-extract) kg_edges
                            │  src/lib/redact.ts    │                                  kg_mentions
                            │  private[] → pseudo   │
                            │  vendor[]  → brand    │◀── also imported by
                            │  exempt[]  → untouched│    src/lib/kg/norm.ts
                            │  emails → [email]     │    (hasPersonalData, defence in depth)
                            │  IPs    → [ip]        │
                            └───────────────────────┘
                                      │ findLeaks()
                                      ▼
                            scripts/redact.ts --check ──▶ hard gate in sync-data.sh before push:db
```

**The one exception, found in Session 2.** Re-ingest is the sweep only for a row that still has a
source file. A project deleted from `~/_Dev` after it was ingested (`matomo`, `matomo-tags`) is never
revisited, and a sticky git-derived session has no `.md` at all. `npm run redact -- --sweep [--apply]`
rewrites the ingest-owned text columns of exactly those rows in place — never the enrich-owned ones
(`--stale-enriched --apply` invalidates those so the model redoes them properly) and never `chunks`
or `kg_*`, where a text edit without a matching `text_hash` leaves a vector describing a string that
no longer exists. On a row the write path does reach it is a no-op, because the seam already produced
that result.

**Why the ingest path and not the source files.** `scripts/ingest.ts` re-reads every
`.planning/sessions/*.md` on every run and its upsert overwrites `summary`, `decisions`,
`remaining_work`, `resumption`, `changes`, `title` and `tech` unconditionally
(`ON CONFLICT(file_path) DO UPDATE SET`, `scripts/ingest.ts:51-60`). A DB-only scrub is therefore
self-undoing. With the redactor in the write path the relationship inverts: **the DB becomes a clean
derived artifact and a plain `npm run ingest` is the sweep.** Rewriting the 137 source files would
mean commits in 25 *other* repos for no privacy gain — the DB is the artifact that ships to the
devserver, the `.md` files never leave the laptop.

### The rule

Applied in this order: **emails → hosts → IPs**. The order matters: it is what keeps
`git@git.internal.ru.com` readable as an ssh remote while `kam@kamstar.net` becomes `[email]`.

**Private suffixes → pseudonym FQDN.** `.example` is RFC 2606 reserved, so URLs stay well-formed and
can never resolve. `subdomains: keep` preserves the leftmost labels (they are Kam's own machine and
product names); `first` keeps only the leftmost label, dropping site codes; `hash` replaces an asset
tag with a stable short digest so distinct hosts stay distinct.

| suffix | → | subdomains | example |
|---|---|---|---|
| `lat.internal.ru.com` | `internal.example` | keep | `wanda-gpu-2-a.internal.example` |
| `internal.ru.com` | `internal.example` | keep | `git.internal.example` |
| `robo.ru.com` | `client-c.example` | hash | `h7f3a.client-c.example` |
| `gsq.internal` | `internal.example` | keep | + exact alias `kampoc.` → `devserver.` |
| `pluto.internal` | `pluto.example` | keep | `rise.pluto.example` |
| *(catch-all)* `.internal` | `internal.example` | first | `dns-loadbalancer-1.internal.example` |
| `tail07d1e.ts.net` | `tailnet.example` | keep | `evo.tailnet.example` |
| `kamstar.net` | `personal.example` | keep | `transmeet.personal.example` |
| `kamstar1.workers.dev` | `personal.workers.example` | keep | |
| `pages.dev` | `pages.example` | keep | `rise-mini.pages.example` |
| `expertsplus.ai` | `client-a.example` | keep | `tm.client-a.example` |
| `corp-apps.com` | `client-b.example` | first | `docker-push.client-b.example` |
| `corp-it.net` | `client-d.example` | keep | `join.client-d.example` |
| `techcorpapps.com` | `client-e.example` | keep | |
| `devopstools.tech` | `client-f.example` | first | |
| `kapa.group` | `org-a.example` | keep | Kam's own orgs — both are `gitAuthors` |
| `vinu.group` | `org-b.example` | keep | |
| `tava.group` | `org-c.example` | keep | |
| `qtz.ltd` | `org-d.example` | keep | |
| `apipana.com` | `client-g.example` | keep | a third-party vendor org |
| `nexusos.local` | `nexusos.example` | keep | `admin@nexusos.example`; `nexusos` is a project slug, not a domain owner |

Distinct client letters are deliberate: several sessions are *about* the difference between two
domains ("Add `.techcorpapps.com` alongside `.corp-it.net`", "Swap DNS alias to `tm.expertsplus.ai`"
while `transmeet.kamstar.net` stays live), and one shared placeholder would erase the thing the
session is about.

**Vendor group → brand kept, real domain dropped.** Each entry names its own replacement, so a
prose-only domain can take a literal brand string and a domain that appears inside URLs takes a
host-shaped one:

```
github.com → github.example      gist.github.com → gist.github.example
docker.io  → dockerhub.example   ghcr.io → ghcr.example      nvcr.io → ngc.example
nvidia.com → nvidia.example      huggingface.co → huggingface.example
api.anthropic.com → api.anthropic.example   claude.ai → claude.example
api.openai.com → api.openai.example         ollama.com, tailscale.com, zoom.us, … (see §5 S1)
careers.openwebui.com → careers.openwebui.example    docs.boundaryless.io → docs.boundaryless.example
```

**Exempt — dotted names that only look like hosts.** `socket.io`, `kubernetes.io`,
`app.kubernetes.io`, `networking.k8s.io`, `k8s.io`, `cert-manager.io`, `monitoring.coreos.com`,
`harness.api.app`, `chainlit.server.app`, `asyncio.run`, `subprocess.run`, `anyio.run`,
`rules.fixedcapacity.run`, `console.info`, `db.info`, `a.click`, `input.click`,
`window.location.host`, `BeatAction.link` (a `SceneRef` field on a `BeatAction`, not a domain — the
one dotted name in the flagged set that turned out to be code), plus the fixture domains `example.com`, `test.com`, `acme-test.com`,
`beta-corp.com`, `yourgroup.com`, `company.com`, `company.internal`, and `host.docker.internal`
(a Docker special name, exempt from the `.internal` catch-all).

**Emails.** Any `local@domain` whose local part is **not** a generic service word
(`git`, `admin`, `root`, `user`, `noreply`, `bot`, `test`, `ci`) → `[email]`. Everything else falls
through to the host rules. `kam@kamstar.net`, `scott@kapa.group`, `linda@nexusos.local`,
`kstar@qtz.ltd` → `[email]`; `git@git.internal.ru.com` → `git@git.internal.example`;
`test@example.com` → kept. Dotless ssh targets (`ks@evo`, `admin@gx10`) reuse `USER_AT_HOST_RE`'s
negative lookaheads from `src/lib/kg/norm.ts:164` and are **off by default** — the report shows what
they would do, and Kam decides at the Session 1 gate.

**IPs.** IPv4 literal → `[ip]`, port preserved (`10.107.32.41:8000` → `[ip]:8000`). Exempt:
`127.0.0.1`, `0.0.0.0`, `1.1.1.1`, `8.8.8.8`, `255.255.255.255`, and anything preceded by `v` or a
digit (version strings).

**Anything in none of the three lists is untouched but *reported*** as `unclassified`, so a future
client domain surfaces for triage instead of slipping through silently. That report is what makes a
deny-list safe to live with.

## 3. Cross-cutting decisions & reconciliations

| Decision | Choice | Why |
|---|---|---|
| Rule instrument | **Explicit suffix lists**, not a shape heuristic | The last-label histogram shows only ~90 distinct real-TLD strings in the whole corpus; every one is reviewable. A shape rule would hit `llama.cpp` (123), `window.confirm` (62), `chrome.storage.sync` (26), `gx10-meet.service` (68) and corrupt technical prose — PROMPT.md's central concern. |
| Replacement style | **Pseudonym FQDN, left labels preserved** | Reconciles PROMPT.md decision 2, which offered "redact or rename". Neither: blanket `[redacted]` makes three DNS-cutover sessions unreadable, and a friendly prose name (`the devserver`) breaks every URL and collapses `tm.` / `evo.` / `pkr.` into one string. A reserved-TLD pseudonym keeps URLs valid, keeps hosts distinct, and keeps `wanda` / `kampoc` searchable. |
| Scope of match | **FQDNs only** — bare labels untouched | `kampoc` ×101, `wanda-gpu-2` ×154, `evo`, `gx10` appear with no domain. Rewriting them would fight the deliberate `seeds` in `config/kg-overrides.json` (`wanda-gpu-2`, `devserver`), rewrite the name used throughout `CLAUDE.md`, and invalidate eval q04 ("the 25 GbE link on **wanda-gpu-2**") and q34. Accepted cost, revisitable later with a named bare-label list. |
| Public vendor domains | **Neutralised as a separate named group**, brand kept | PROMPT.md called these "probably fine to keep" and asked. Kam chose to neutralise them. Kept as a *second explicit list* rather than flipping to an allow-list, so there are still zero false positives and no exemption list to maintain for k8s API groups and library names. |
| Emails | **In scope**, generic local parts excepted | PROMPT.md decision 4 asked; answered yes. 22 distinct in session text, two of them other people's first names. Same reasoning as "no Person entities". |
| IP literals | **In scope** — public *and* RFC1918/Tailscale | Not in PROMPT.md at all. The survey found 27 distinct, including two routable public addresses (`212.13.234.30`, `149.36.1.202`) that are as identifying as a hostname. |
| On-disk `.md` files | **Not rewritten**; the redactor lives in the ingest path | PROMPT.md decision 3, Kam's stated default, and the measurement supports it: 137 files across 26 repos, 25 of them unrelated projects. The DB is the artifact that ships. With the guard in the write path, re-ingest *is* the sweep. |
| Star's own `knowledge/**/*.md` | **Fixed at source** (7 files) *and* redacted at sync | They live in this repo, `/build-knowledge` regenerates them from the DB anyway, and 7 files is one commit. The sync-time pass is the guard for the next regeneration. |
| Boundary | DB + `knowledge/` only | PROMPT.md decision 5. `CLAUDE.md`, `README.md`, `docs/`, `.planning/` are not queryable and keep real hostnames. `config/portfolio.json`, `.env.local`, `push-db.sh`, `deploy.sh`, compose **must** keep them to function. |
| `eval/questions.jsonl` | **Never edited** | Its sha is stamped into five result files. q04 and q34 use the bare terms `wanda-gpu-2` / `wanda`, which the FQDN-only rule does not touch, so the yardstick survives; movement from the 225 changed chunks is *reported*, not designed away. |
| `kg_raw` | **Targeted re-extraction** of the ~120 changed sessions at the same `PROMPT_VERSION` | PROMPT.md decision 6 offered a `PROMPT_VERSION` bump (2¼ h, re-extracts 1,071 sessions that have no hostname) or an in-place JSON rewrite (breaks "the quote is verbatim from the source text"). Neither: re-extracting only what changed is ~15 min, keeps every stored quote a real quote of the real stored text, and leaves the other 1,008 rows comparable. |
| Rule location | `src/lib/redact.ts`, tables as typed exported consts | Must be importable from both `scripts/` and `src/lib/kg/norm.ts`. Not a JSON file in `config/`: `config/` is excluded from the Docker image (`.dockerignore`) and a security control must not be able to silently no-op because a file is missing. |
| `hasPersonalData` | Extended with a private-host check | PROMPT.md's seam 1. Defence in depth — with ingest clean it should never fire. Its sibling fix is the real leak: privacy drops are counted-only, but **quote** drops write the quote verbatim into `kg_raw.json.dropped[]` (`src/lib/kg/norm.ts:344`). |
| `ban: ["transmeet.kamstar.net"]` | **Retired** in Session 2 | PROMPT.md calls it a stopgap and asks whether it stays. The systematic rule supersedes it, and leaving it would silently drop a node the pseudonym makes legitimate. |
| Learning note | `docs/lab/10-redaction.md`, written in Session 2 | Repo convention: every roadmap session ships or extends a `docs/lab/` note, and `docs/lab/README.md` "The arc" is the cross-technique comparison. **Not asked for in PROMPT.md** — strike it if unwanted. |

No open decisions remain. A session that finds a genuinely new fork stops with ⛔ `Needs decision:`.

## 4. How the sessions work

Each session runs in a **fresh context window**. It (1) reads `PLAN.md`, `TRACKER.md` and its
`prompts/session-N.md`, confirming the prior session is ✅; (2) does its work inside its
Boundaries — never starting the next session's work early; (3) runs its **Verification gate** and
only proceeds on PASS; (4) writes the session summary to `.planning/sessions/` in the format the
`wrapup` skill defines (with `**Roadmap:** .planning/hostname-redaction`), updates `TRACKER.md`
(row → ✅, session-log entry, open items), commits in one commit, and surfaces the next kickoff
prompt. If a gate fails, mark the row ⛔ with the blocker and **stop**. If it needs a decision this
plan doesn't settle and cannot ask, mark the row ⛔ with `Needs decision: <question — options>` and
**stop**.

**Session 1 ends on a human gate.** Its deliverable is a dry-run report, not a data change. An
unattended run of Session 1 must stop after producing the report and writing the tracker row — it
must **not** proceed into Session 2, because the whole point of the gate is that Kam reads the
before/after prose and the unclassified list before 1,128 records are rewritten. This is the one
place in the roadmap where autopilot is expected to hand back.

> **Runtime profiles.** Each session carries a `Runtime:` line (model / effort) — advice for a human running it by hand (`/model`, `/effort`) and a contract for `/autopilot`, which applies it per session. When a run makes no tracker progress autopilot classifies it first — needs a human, environment failure, yielded early, or a genuine stall — and only a stall is escalated (same model at `max`, then the next model up). Each session's log entry records the `Runtime:` it actually ran at.

### The learning layer

`docs/lab/10-redaction.md` is written in Session 2 and extended in Session 3, following the six
section template the previous roadmap established (What & why · Predict · Try · Quiz · Read · Walk
me through it) and defined in `.planning/embeddings-graph-lora/PLAN.md` §4. The techniques worth the
note: pseudonymisation vs. redaction vs. suppression, deny-list vs. allow-list and who pays for each
mistake, why the last label of a dotted token is a better discriminator than the token's shape, and
the derived-data invalidation cascade (`text_hash` → vectors → UMAP → graph) that makes a text edit
cost a pipeline run. `docs/lab/README.md` gains the row and the glossary terms.

## 5. The 3 sessions

### Session 1 — The rule, the engine, the report

**Objective:** A reviewable redaction engine and a dry-run report Kam can approve. **No data is
written** — not the DB, not the source files.

**Do:**
1. **`src/lib/redact.ts`** — the three tables from §2 as typed exported consts (`PRIVATE_SUFFIXES`,
   `HOST_ALIASES`, `VENDOR_DOMAINS`, `EXEMPT_DOMAINS`, `GENERIC_LOCAL_PARTS`, `EXEMPT_IPS`), plus:
   - `redactText(s: string, opts?): string` — emails → hosts → IPs, in that order.
   - `findLeaks(s: string): Leak[]` — every deny-listed suffix, non-exempt email and non-exempt IP
     still present, with its offset and which rule should have caught it.
   - `classifyDomain(d: string): "private" | "vendor" | "exempt" | "unclassified"`.
   - Matching is case-insensitive, respects label boundaries (so `notkampoc.gsq.internal` is one
     match, not a suffix hit inside a longer label), leaves any path/port/query attached
     (`tm.expertsplus.ai/v1` → `tm.client-a.example/v1`), and works inside backticks, inside URLs and
     inside the JSON string that is `sessions.changes`.
2. **`scripts/redact.ts`** + `redact:report` / `redact:check` in `package.json`, four modes:
   - `--report` — dry run over every text column of every table (`sessions`, `projects`, `knowledge`,
     `chunks`, `kg_nodes`, `kg_aliases`, `kg_mentions`, `kg_raw`) *and* the 137 on-disk source files.
     Grouped by rule, with before/after prose samples, per-column row counts, and a final section
     listing every **unclassified** domain in context. This is the artifact Kam approves.
   - `--check` — exit non-zero if any leak survives anywhere in the DB. Prints nothing on success.
   - `--changed-sessions` — the session ids whose text the redactor would change, one per line, to
     feed Session 2's `graph:extract --sessions`.
   - `--stale-enriched` — the session and project ids whose *enrich-owned* columns
     (`headline`, `value_bullets`, `tagline`, `overview`, `category`) hold a leak. Read-only here.
3. **`scripts/lab/redact-check.ts`** → `npm run lab:redact`, following the `Case[]` + `✓/✗` +
   `process.exit(1)` shape of `scripts/lab/kg-norm-check.ts`. Must cover, at minimum: every false
   positive the survey found (`llama.cpp`, `window.confirm`, `chrome.storage.sync`,
   `audioContext.destination`, `gx10-meet.service`, `template.potx`, `env.production`,
   `wrangler.jsonc`, `schema.prisma`, `sqlite3.connect`, `document.execCommand`); every exempt
   dotted name (`networking.k8s.io`, `socket.io`, `harness.api.app`, `asyncio.run`,
   `host.docker.internal`); each private suffix with its subdomain mode; the email order cases
   (`git@` kept, `kam@` dropped, `test@example.com` kept); the IP cases including a version-string
   negative; and **idempotence** (`redactText(redactText(s)) === redactText(s)`).

**Boundaries:** No writes to `data/star.db`, no edits to any `.md` under `.planning/sessions/` or
`knowledge/`, no changes to `scripts/ingest.ts`, `scripts/knowledge-sync.ts`, `src/lib/kg/norm.ts`
or `scripts/sync-data.sh` — those are Session 2. Don't touch `eval/`. Don't run `npm run sync`.

**Verification gate:**
- `npm run lab:redact` — all cases pass, including idempotence and every survey false positive.
- `npm run redact:report` produces the report; its **unclassified** section is readable and short —
  the seven domains the survey first flagged were classified on 2026-09-20 (PLAN §2) and must **not**
  appear there. `pageassist.xyz` is the one deliberate hold-out awaiting Kam's call.
- `git status` shows **no** modification to `data/star.db`, `knowledge/`, or any file outside the
  three new files and `package.json`.
- `npx tsc --noEmit && npm run lint` clean.
- **Human gate: Kam reads the report and approves the rule.** Record the approval (and any table
  edits he asks for) in the tracker row before Session 2 starts. An unattended run stops here.

**Runtime:** fable / max — a missed suffix ships private data and an over-broad match silently corrupts 750+ records; the lab cases are the only automated guard and the report is read by eye.

### Session 2 — Wire the seams, run the backfill, set the guard

**Objective:** Make the redactor unavoidable on every write path, bring the existing corpus in line,
and make a leak unable to ship.

**Do:**
1. **Write-path seams**, all four:
   - `scripts/ingest.ts:242` — redact the `ParsedSession` between `parseSession` and `extractTech`,
     so tech extraction also sees redacted text. `src/lib/parse-session.ts` stays frozen.
   - `scripts/ingest.ts:167-179` — the `--git-sessions` path (commit subjects → `title`/`summary`,
     changed paths → `changes[].path`).
   - `scripts/ingest.ts:92-100` — after `describeFromMarkdown`'s existing credential/blob filter,
     not inside it: that filter only *skips lines* and only while `!inPara`.
   - `scripts/knowledge-sync.ts:64-72` — the `content:` and `title:` assignments.
2. **Graph seams:**
   - `src/lib/kg/norm.ts:174` — extend `hasPersonalData` with a private-host check importing
     `src/lib/redact.ts`. Add the cases to `scripts/lab/kg-norm-check.ts`.
   - **Close the `dropped[]` leak**: `validateExtraction` step 3 writes a failed quote verbatim into
     `kg_raw.json.dropped[]` (`src/lib/kg/norm.ts:344`), unlike privacy drops which are counted only.
     Redact the quote before it is stored.
   - `scripts/extract-graph.ts` — add `--sessions <id,id,…>` (today `--session` takes a single int,
     `:98`) so the targeted re-extraction is one command.
3. **Source and config:** fix the 7 affected `knowledge/projects/*.md` (`transmeet`, `ai-hub`,
   `rise-mini`, `ma-crm`, `poc-server`, `pokeriment`, `adjaicent`); in `config/kg-overrides.json`
   retire `ban: ["transmeet.kamstar.net"]` and re-point the `split` entry
   `"ExternalSystem:rise.pluto.internal"` at its pseudonym.
4. **The guard:** `npm run redact:check` in `scripts/sync-data.sh` as a **hard gate immediately
   before `push:db`** (non-zero → skip the push, report), plus a WARN-only `--report` summary right
   after ingest. Renumber the step labels; Bash 3.2 rules.
5. **The backfill**, in this order:
   ```
   # FIRST, before anything redacts them: --changed-sessions reports what the rule WOULD change,
   # so after the sweep it correctly returns nothing. (Corrected in Session 2; the original recipe
   # ran this line after the ingest, where it yields an empty list and re-extracts nothing.)
   IDS="$(npm run --silent redact -- --changed-sessions | paste -sd, -)"

   npm run ingest                                    # the sweep: ~166 session rows rewritten
   npm run redact -- --sweep --apply                 # the rows re-ingesting cannot reach (no source file)
   npm run redact -- --stale-enriched --apply        # NULL enriched_at on the affected rows only
   npm run enrich                                    # re-enriches only those rows (LM Studio)
   npm run knowledge:sync
   npm run embed -- --rebuild                        # folds in the owed vec0 chunk_size=256 rebuild
   npm run atlas
   npm run graph:extract -- --force --sessions "$IDS"
   rm -f data/kg-embed-cache.sqlite                  # stores embedded node names verbatim
   npm run graph:build
   npm run redact:check                              # must pass
   npm run push:db
   ```
6. **Docs:** `docs/lab/10-redaction.md` (six sections), `docs/lab/README.md` row + glossary,
   `CLAUDE.md` (the rule, the four seams, the guard, `redact:*` commands, the `.example` convention),
   `README.md`. Unpause the two ⏸ items in `.planning/embeddings-graph-lora/TRACKER.md`.

**Boundaries:** Don't change the rule tables without recording it — the Session 1 report is what Kam
approved. Don't rewrite any `.planning/sessions/*.md` in any repo. Don't edit `eval/questions.jsonl`.
Don't touch `skipEntries` or run the fusion measurement — that's Session 3. Don't change
`src/lib/parse-session.ts`, `scripts/enrich.ts`, `scripts/embed.ts`, `scripts/atlas.ts` or
`src/lib/kg/resolve.ts`.

**Verification gate:**
- `npm run redact:check` exits 0 against the rebuilt `data/star.db`.
- `npm run redact:report` after the backfill shows **zero** private matches in the DB.
- **Idempotence of the sweep:** a second `npm run ingest` changes no rows
  (`meta.last_ingest` moves, `sessions` content hashes don't), and a second
  `npm run embed -- --plan` prints `pending=0`.
- `npm run lab:redact && npm run lab:kg-norm` — all cases pass, including the existing 37.
- Graph: `SELECT COUNT(*) FROM kg_nodes WHERE name LIKE '%.internal%' OR name LIKE '%.ru.com%'` = 0;
  the same over `kg_mentions.quote` and `kg_raw.json` = 0; `kg_nodes`/`kg_edges` counts within ~2 %
  of 8,982 / 21,515.
- **Prose still reads:** `npm run dev`, open the sessions whose *titles* change (the
  `tm.expertsplus.ai`, `transmeet.kamstar.net` and `chat.corp-apps.com` cutover sessions) and confirm
  each is still coherent narrative; `npm run search -- "devserver"` and
  `npm run search -- "wanda-gpu-2"` still return their sessions.
- `npm run sync` on a no-change day passes the new guard and pushes; simulate a leak (a temp row with
  a private suffix) and confirm the guard **blocks** the push.
- `docs/lab/10-*.md` has all six template sections; `npx tsc --noEmit && npm run lint` clean.

**Runtime:** opus / max — the wiring is specified, but the backfill is a wide, expensive, pipeline-spanning run that ends by shipping to the devserver.

### Session 3 — Index Star itself, then measure

**Objective:** Spend the guard: bring Star's own logs into the corpus, and settle the two items the
redaction was blocking.

**Do:**
1. **Index Star** — remove `"star"` from `skipEntries` in `config/portfolio.json`, run the pipeline,
   and confirm Star's 27 session logs (8 of which hold internal hostnames) land **redacted**. Check
   `config/portfolio.json`'s own `copilot`/`embeddings` base URLs are *not* ingested (they're config,
   not a scanned doc) and that Star's `CLAUDE.md` — which is full of real hostnames and *is* read by
   `describeFromMarkdown` as a description fallback — comes through the seam clean.
2. **The fusion measurement** on the settled corpus: `npm run eval -- --rrf-k 10 --weights 1,3` and
   the `hybrid+graph` system, per the adoption rule already fixed at
   `.planning/embeddings-graph-lora/TRACKER.md:67-71`. Adopt only if the rule says so; record either
   way.
3. **Re-run and record the eval baseline.** `npm run eval -- --compare eval/results/2026-09-19-graph.json`.
   Report how q04 ("the 25 GbE link on wanda-gpu-2") and q34 ("the wanda GPU server") moved. **Do not
   edit `eval/questions.jsonl`** — if a question's expectation is now genuinely wrong, say so in the
   tracker and stop.
4. Extend `docs/lab/10-redaction.md` Try/Quiz with the measured before/after; update
   `docs/lab/README.md` "The arc". Deploy and push.

**Boundaries:** No changes to the rule tables or the seams — if Star's own logs surface a suffix the
rule misses, add it to `PRIVATE_SUFFIXES` and say so in the tracker, but don't redesign. Don't edit
`eval/questions.jsonl`. Don't start new UI work.

**Verification gate:**
- `SELECT COUNT(*) FROM projects WHERE slug='star'` = 1 and its sessions are present;
  `npm run redact:check` still exits 0 with Star indexed.
- `npm run search -- "hostname redaction"` returns Star's own sessions, and none of the hits contain
  a private suffix.
- `npm run eval` prints all systems; the `--rrf-k 10 --weights 1,3` and `hybrid+graph` numbers are
  recorded with their paired intervals, and the adoption decision cites the pre-fixed rule.
- q04 / q34 movement is reported in the tracker with numbers, not adjusted away.
- The box: `/search`, `/atlas`, `/graph` render; `docker logs star-web-1` has no sqlite-vec warning.
- `npx tsc --noEmit && npm run lint` clean.

**Runtime:** opus / high — the adoption rule is pre-fixed, but reading paired intervals and judging whether redaction moved the eval is judgement.

## 6. File map

**New**
- `src/lib/redact.ts`
- `scripts/redact.ts`, `scripts/lab/redact-check.ts`
- `docs/lab/10-redaction.md`

**Modified**
- `scripts/ingest.ts` (3 seams), `scripts/knowledge-sync.ts`, `scripts/extract-graph.ts`
  (`--sessions`), `scripts/redact.ts` (`--apply`, `--sweep`, the `leaks=`/`unclassified=` machine
  lines), `scripts/sync-data.sh` (the guard, steps renumbered /7)
- `src/lib/kg/norm.ts` (`hasPersonalData`, the `dropped[]` quote), `scripts/lab/kg-norm-check.ts`
- `config/kg-overrides.json` (retire `ban`, re-point the `split`), `config/portfolio.json`
  (`skipEntries`, Session 3 only), `package.json`
- **Session 3, adopting the fusion result:** `src/lib/search.ts` (`RRF_K` 60 → 10, new
  `DEFAULT_WEIGHTS` = bm25 1 : vec 3, applied in `search()`), `scripts/eval-retrieval.ts` (imports
  both for its defaults, so `npm run eval` measures what ships), and the docs that quoted k = 60:
  `CLAUDE.md`, `docs/lab/02-hybrid-search-and-rrf.md` and `docs/lab/05-eval-and-quantization.md`
  (dated callouts; note 02's worked arithmetic deliberately kept at k = 60), `docs/lab/README.md`
  ("The arc"), `docs/lab/10-redaction.md` (Try 6, Quiz 9). This was not in the plan's file map
  because "adopt" was never spelled out as an edit — it can only mean changing the shipped default.
- `knowledge/projects/{transmeet,ai-hub,rise-mini,ma-crm,poc-server,pokeriment,adjaicent,marvin-base}.md`
  (the 8th, `marvin-base`, holds only the vendor hit in `nvidia.com/gpu`)
- `CLAUDE.md`, `README.md`, `docs/lab/README.md`,
  `.planning/embeddings-graph-lora/TRACKER.md` (unpause the two ⏸ items)

**Unchanged (frozen)**
- `src/lib/parse-session.ts`, `eval/questions.jsonl`, `scripts/enrich.ts`, `scripts/embed.ts`,
  `scripts/atlas.ts`, `scripts/build-graph.ts`, `src/lib/kg/resolve.ts`, `scripts/push-db.sh`,
  `scripts/deploy.sh`, `.env.local`, `docker-compose.yml`, `next.config.ts`, and every
  `.planning/sessions/*.md` in every repo.

## 7. Verification

End to end, after Session 3:

1. `npx tsc --noEmit && npm run lint && npm run build` clean; the Docker build still passes the
   sqlite-vec smoke line.
2. `npm run redact:check` exits 0; `npm run redact:report` shows zero private matches in the DB and
   an `unclassified` list Kam has read.
3. **The guard actually guards.** Insert a row containing `kampoc.gsq.internal` into a scratch copy
   (`STAR_DB_PATH`), run `npm run redact:check` → non-zero; run `npm run sync` against it → the push
   is skipped with a clear message.
4. **The sweep is re-runnable.** `npm run ingest` twice in a row changes no session content;
   `npm run embed -- --plan` prints `pending=0`; `npm run sync` on a no-change day completes and
   pushes.
5. Zero private suffixes, emails or non-exempt IPs across `sessions`, `projects`, `knowledge`,
   `chunks`, `kg_nodes`, `kg_aliases`, `kg_mentions`, `kg_raw` — and in the shipped copy on the
   devserver, checked through the container.
6. The portfolio still reads: the three DNS-cutover sessions are coherent, `/atlas` and `/graph`
   render, the copilot answers "what is the devserver?" and "how is Star connected to Wanda?" using
   the pseudonyms without a crash, and `npm run search -- "wanda-gpu-2"` still finds its sessions.
7. `npm run eval` recorded against the settled corpus, with q04/q34 movement stated plainly.
8. `docs/lab/10-redaction.md` has all six template sections and is linked from `docs/lab/README.md`.
