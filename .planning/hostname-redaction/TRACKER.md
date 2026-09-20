# Hostname Redaction — Tracker

> The last action of every session is to (1) confirm its verification gate passed, (2) update the row below, and (3) surface the next session's kickoff prompt. If a gate fails, mark the row ⛔, record the blocker here, and **stop** — do not start the next session. If you need a decision the plan doesn't settle and cannot ask for it, mark the row ⛔ with `Needs decision: <question — options>` and **stop**.

Plan: `PLAN.md` (authoritative). Original brief: `PROMPT.md` (kept as the record of the ask; PLAN.md supersedes it — see PLAN §3). Prompts: `prompts/session-N.md`. Session logs go to the shared `.planning/sessions/` (with `**Roadmap:** .planning/hostname-redaction`).

## Status board

| # | Session | Status | Key artifacts | Verification | Notes |
|---|---|---|---|---|---|
| 1 | The rule, the engine, the report | 🟡 | `src/lib/redact.ts`, `scripts/redact.ts` (`--report`/`--check`/`--changed-sessions`/`--stale-enriched`), `scripts/lab/redact-check.ts`, `package.json` | ✅ `lab:redact` 125/125 incl. idempotence; `unclassified` = **1** entry; watchlist all ✓; `data/star.db` md5 unchanged; tsc+lint clean | **Report produced, awaiting approval.** Code done; row goes ✅ only once Kam has approved the rule. Table decisions taken here: `pageassist.xyz` → private; `gx10.local`/`domain.local`/`svc.cluster.local` → exempt; four additions the report surfaced (`ru.com`, `cfargotunnel.com`, `tekn.group` private; 7 vendor + 5 exempt). One question for the gate: `robo.ru.com` `hash` vs `first` — see the session log. |
| 2 | Wire the seams, backfill, set the guard | ⬜ | 3 seams in `ingest.ts`, `knowledge-sync.ts`, `norm.ts` (`hasPersonalData` + the `dropped[]` quote), `extract-graph.ts --sessions`, `sync-data.sh` guard, 7 `knowledge/projects/*.md`, `kg-overrides.json`, `docs/lab/10` | `redact:check` = 0; report shows zero private matches; re-ingest idempotent; `pending=0`; kg counts within ~2 %; a simulated leak **blocks** the push | The backfill is the expensive step: enrich (LM Studio) → `embed --rebuild` → atlas → ~120 targeted re-extractions on Wanda → `graph:build` → `push:db`. |
| 3 | Index Star itself, then measure | ⬜ | `config/portfolio.json` `skipEntries`, eval results, `docs/lab/10` Try/Quiz, `docs/lab/README.md` "The arc" | `star` project present and redacted; `redact:check` still 0; eval recorded with paired intervals; q04/q34 movement reported | Spends the guard. Unpauses the two ⏸ items from the previous roadmap. |

Legend: ⬜ Not started · 🟡 In progress · ✅ Done · ⛔ Blocked

## Open items / blockers

- [ ] **Kam approves the Session 1 dry-run report** (`npm run redact:report`, 729 lines). The gate
      between Sessions 1 and 2. Nothing is written to `data/star.db` or to `knowledge/` until this
      is ticked, and any edits he makes to the rule tables get recorded in the Session 1 row.
- [ ] **`robo.ru.com`: `hash` or `first`?** The one question the report raises. PLAN §2 says
      `hash`, but it-assets sessions #77 and #78 are *about* the hostnames it hashes ("the shared
      middle token `APPS01` inflated fuzzy scores"), so the prose keeps its grammar and loses its
      evidence. `first` would give `lsw-apps01-latr.client-c.example` — token story kept, asset tag
      kept. Kam's call at the gate; Session 2 records it.
- [x] **The flagged domains were classified, 2026-09-20.** Kam: keep `kapa.group`, `vinu.group`,
      `tava.group`, `qtz.ltd` and `apipana.com` out — all now in `PRIVATE_SUFFIXES` (PLAN §2), along
      with `nexusos.local`. Reading their contexts settled the other three: `BeatAction.link` is
      **code** (a `SceneRef` field), so it is **exempt**, not private — it would have been a real
      false positive; `careers.openwebui.com` and `docs.boundaryless.io` are public pages and joined
      the vendor group. Every `*.group` hit is a real routing domain, and the suffixes are exact
      registrable domains rather than the bare `.group` TLD, so the code property `node.group` is
      untouched.
- [x] **`pageassist.xyz` — settled 2026-09-20 (Session 1).** Kam: **private**, Adjaicent's former
      brand. `pageassist.xyz` → `legacy-brand.example`, subdomains `keep`. Session 1 also asked
      about `.local` beyond `nexusos.local` and Kam chose **exempt** for `gx10.local`,
      `domain.local` and `svc.cluster.local` — mDNS and cluster suffixes carry nothing past the
      bare label, which PLAN §3 already decided survives.
- [ ] **Session 2 needs LM Studio on :1235 and Wanda reachable** (VPN). Enrich re-runs a handful of
      rows; `embed --rebuild` re-embeds all 5,825 chunks; ~120 sessions re-extract. If Wanda is
      unreachable the backfill stops after `atlas` — `kg_raw` stays stale and the guard will
      correctly refuse the push, so don't force it.
- [ ] **`data/kg-embed-cache.sqlite` is deleted in Session 2** (it stores embedded node names
      verbatim). That costs one ~85 s rebuild and the merge set may differ slightly, so re-read
      `npm run graph:build -- --report-merges` afterwards and add `split` pairs if needed.
- [ ] **Carried from the previous roadmap** (`.planning/embeddings-graph-lora/TRACKER.md`) — these
      two were paused behind this work and land in Session 3: the fusion measurement (`--rrf-k 10`,
      `--weights 1,3`, `hybrid+graph`, adoption rule pre-fixed at `:67-71`) and indexing Star itself
      (`skipEntries` still lists `star`). Unpause them there when Session 3 closes.
- [ ] **Accepted, not forgotten:** bare host labels survive (`kampoc` ×101, `wanda-gpu-2` ×154,
      `evo`, `gx10`). This is PLAN §3's recorded decision, taken to protect the `kg-overrides.json`
      seeds and eval q04/q34. Revisitable later with a named bare-label list.
- [ ] **`docs/lab/10-redaction.md` is a repo-convention addition, not part of PROMPT.md.** Strike it
      from Session 2 if unwanted.

## Session log

- **Session 1 — the rule, the engine, the report** (2026-09-20, `fable / max`) →
  `.planning/sessions/2026-09-20-redaction-rule-engine-report.md`. Three new files plus four
  `package.json` script lines; **no data written** (`data/star.db` md5 unchanged, `knowledge/`
  untouched). `lab:redact` 125/125 including idempotence over every case input and all eleven
  survey false positives; `npm run redact:report` produces a 729-line report whose `unclassified`
  section is **one** entry (a build hash in `vllm 0.24.0+092c4842.dev`) and whose watchlist is all
  ✓. The rule as it stands changes 166 / 1,128 sessions, 312 / 5,825 chunks, 67 / 1,128 `kg_raw`
  rows, and `redact:check` reports 1,496 leaks against today's DB. Reading the report drove four
  table additions (`ru.com`, `cfargotunnel.com`, `tekn.group` private; 7 vendor, 5 exempt) and two
  narrowing engine fixes (a trailing `_` means code, not a host; a leading-zero octet is a serial).
  **Stopped at the human gate without emitting Session 2's prompt**, as PLAN §4 requires.
