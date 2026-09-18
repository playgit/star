---
model: opus
effort: max
rationale: "hash-reconcile + vec0 write path must be right; idempotency and readonly-open checks catch most mistakes and the DB is regenerable"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort max` (autopilot applies it automatically).

---

# Session 2 of 15 — Embed pipeline

> Shortcut: run **`/session`** and it does everything below automatically.

Roadmap: `.planning/embeddings-graph-lora/`. Read first:
1. `PLAN.md` §1–§4, then §5 "Session 2"; `TRACKER.md` — confirm Session 1 is ✅, mark row 2 🟡.
2. `CLAUDE.md`; `src/lib/db.ts` (chunks/vec DDL from Session 1), `src/lib/llm/{client,config,embed}.ts`, `src/lib/md-sections.ts`, `scripts/enrich.ts` (CLI/progress conventions), `scripts/sync-data.sh` (the gate you are extending), `src/lib/queries.ts` (row types).
3. Wanda reachable? `curl -sk https://wanda-gpu-2.lat.internal.ru.com/v1/models -H "Authorization: Bearer $(sed -n 's/^COPILOT_API_KEY=//p' .env.local)"`.

## Objective

Chunk every session, project and knowledge doc; embed them through Wanda into `vec_chunks`; gate the step into `npm run sync`; ship the first vectors to the devserver.

## Do

1. **`src/lib/chunking.ts`** (pure): `ChunkSpec {kind, ref_id, project_id, section, seq, is_card, text, date}`, `MAX_CHUNK_CHARS = 3000`, `sessionChunks(s & {project_slug, project_name})`, `projectChunks(p)`, `knowledgeChunks(k & {id, project_id})`, `splitLong(text)` (split on `\n\n`, then `. `, then hard cut; header re-applied per part; `seq` 0..n), `textHash(text)` (sha256 hex), `stripHeader(text)`. Every chunk = one-line context header + blank line + body:
   | kind | section | header | body | card |
   |---|---|---|---|---|
   | session | `card` | `{project_name} ({slug}) · {title} · {date}` | headline + `- bullet` lines from value_bullets (fallback: first sentence of summary) | 1 |
   | session | `summary` / `decisions` | header + ` — Summary` / ` — Decisions` | the field | 0 |
   | session | `next` | ` — Remaining work & resumption` | remaining_work + `\n\n` + resumption | 0 |
   | session | `changes` | ` — Changes` | `- {description ‖ path}` for the first 40 entries | 0 |
   | project | `card` | `{name} ({slug}) · {category}` | tagline, `Tech: a, b`, overview, description (+ readme_excerpt if it differs) | 1 |
   | knowledge | `intro` / `<## heading>` | `{title} ({kind}, {project slug}) — {heading}` | section body via `splitSections()` | first section only |
   Skip empty sections; `date` = session.date / project.last_session / knowledge.sessions_through; `EMBED_SECTIONS` env allow-list (default all) filters session sections.
2. **`scripts/lab/chunk-stats.ts`** (`npm run lab:chunks`): dry distribution — counts per kind/section, char/token histogram, the 10 longest chunks, total `token_est`. Tune caps from the real numbers.
3. **`scripts/embed.ts`** (`npm run embed`; flags `--plan | --dry-run | --limit N | --kind session|project|knowledge | --ref ID | --force | --rebuild`; env `EMBED_URL EMBED_MODEL EMBED_API_KEY EMBED_DIMS EMBED_BATCH EMBED_CONCURRENCY EMBED_SECTIONS`):
   1. `loadLocalEnv()`; `getDb()`; exit 1 with a hint if `!vecAvailable()`. Read `meta.embed_model`/`vec_dims`; mismatch vs config and not `--rebuild` → exit 1 ("run `npm run embed -- --rebuild`"). `--rebuild`: if only dims/schema changed and old vectors are compatible, re-read `SELECT chunk_id, embedding FROM vec_chunks`, `DROP TABLE vec_chunks`, `createVecTable`, reinsert (truncated/normalised); else mark all `embedded_at = NULL`.
   2. **Reconcile** in one transaction: desired specs vs existing rows keyed `${kind}:${ref_id}:${section}:${seq}` — missing → INSERT (pending); hash differs → UPDATE text/hash/token_est/date/is_card, `embedded_at=NULL`, `DELETE FROM vec_chunks WHERE chunk_id=?`; identical → skip (or reset under `--force`); existing-but-undesired (within `--kind/--ref` scope) → DELETE from both tables. Print `Chunks: N total — a new, b changed, c unchanged, d removed`.
   3. `todo = chunks WHERE embedded_at IS NULL [scope] ORDER BY id LIMIT ?`. `--plan` prints the summary plus a final machine line `pending=<n>` and exits 0. `--dry-run` also lists the first 20 and total `token_est`. **Zero pending → print `Nothing to embed.` and exit 0 with no network call.**
   4. One serial `embedBatch(ep, ["ping"])` so a 401/404 fails fast; then batches of `batchSize` (32) capped at 40k `token_est` per request through `pool(batches, concurrency 2)`; per batch `withRetry(embedBatch)` (4 attempts; on timeout split the batch in two once); assert length = 2560; `truncateAndNormalise` when `dims < 2560`; warn if ‖v‖ deviates > 1e-3; one transaction per batch: `DELETE FROM vec_chunks WHERE chunk_id=?; INSERT INTO vec_chunks(chunk_id, embedding, kind, project_id, is_card, ref_id, section) VALUES (?,?,?,?,?,?,?)` with `toBlob(v)`, then `UPDATE chunks SET embedded_at=datetime('now'), embed_model=?`. Progress every batch: `  ...done/total chunks (failed, rate/s, eta)`.
   5. `rebuildChunksFts(db)`; `meta.embed_model`, `vec_dims`, `last_embed`; sanity `COUNT(vec_chunks) === COUNT(chunks WHERE embedded_at IS NOT NULL)` (loud warning if not). Exit 0 even with failures (rows stay pending like enrich) but print `Embedded: N, failed: M`.
4. **`scripts/sync-data.sh`** → **ingest → enrich → knowledge:sync → embed → push:db** (`[n/5]` labels, header comment updated). New step 4 after knowledge:sync:
   - `PENDING_EMBED="$(npm run --silent embed -- --plan 2>/dev/null | sed -n 's/^pending=//p' | tail -1)"; PENDING_EMBED="${PENDING_EMBED:-0}"`; `0` → `> [4/5] Nothing to embed - skipping Wanda.`
   - else resolve `EMBED_BASE` from `config/portfolio.json` (`node -p`), and the key the way embed.ts does (`node -e` using `util.parseEnv` on `.env.local`, real env wins; `EMBED_API_KEY` then `COPILOT_API_KEY`); missing key → exit 1 with a clear message; `curl -sf --max-time 8 -H "Authorization: Bearer $KEY" "$EMBED_BASE/models"` → `npm run --silent embed` and `EMBED_RAN=1`; unreachable → `WARN Wanda not reachable at … (VPN?) - N chunk(s) left unembedded; pushing anyway.` and `EMBED_STALE=1`, with a closing nudge to re-run on the VPN.
   - Bash 3.2 rules from the file header apply (ASCII markers, braces). Leave the LM Studio teardown logic untouched.
   `package.json`: `"embed": "tsx scripts/embed.ts"`, `"embed:plan": "tsx scripts/embed.ts --plan"`, `"lab:chunks"`, and `"knowledge:push": "npm run knowledge:sync && npm run embed && npm run push:db"`. `.gitignore`: nothing new (vectors live in the gitignored DB).
5. First full index (`npm run embed`; ≈ 175 requests, 2–4 min), then `npm run push:db`. Complete `docs/lab/01-embeddings-and-chunking.md` (chunking half: context headers, section chunks, the card chunk, why hash-reconcile instead of wholesale rebuild, size maths). `CLAUDE.md`: pipeline order, "ingest before embed", the `--plan`/`pending=` gate contract, `EMBED_SECTIONS`, `--rebuild` semantics, the `push:db` file-size change (~75 MB).

## Boundaries

No search code, no UI, no atlas/graph. Don't change `scripts/enrich.ts` again. Don't touch `push-db.sh`.

## Learning note (part of the gate)

Complete `docs/lab/01-embeddings-and-chunking.md` in the `PLAN.md` §4 template: **What & why** (context headers, section chunks, the card chunk, hash-reconcile vs wholesale rebuild, the size maths) · **Predict** ("how many chunks will the biggest session produce?", "what happens to a session's vectors when enrich rewrites its headline?") · **Try** (`npm run lab:chunks` with `EMBED_SECTIONS=card,summary`; edit a knowledge section and watch `embed --plan`; `--dry-run` on one `--ref`) · **Quiz** · **Read** (a contextual-chunking write-up; sqlite-vec `vec0` docs on metadata/partition/aux columns) · **Walk me through it** (`src/lib/chunking.ts`, `scripts/embed.ts`, `scripts/sync-data.sh`). Add *chunk, reconcile, partition key, auxiliary column* to the README glossary.

## Verification gate

- `docs/lab/01-*.md` complete with all six sections; glossary updated.
- `npm run lab:chunks`: max chars < 3000 after splitting; ≈ 5–6k chunks; numbers recorded in the note.
- `npm run embed -- --dry-run` → `--limit 50` → full → again: the last prints `Nothing to embed.`; `node -e` check: `SELECT COUNT(*) FROM vec_chunks` = `COUNT(chunks WHERE embedded_at IS NOT NULL)`; `SELECT kind, COUNT(*) FROM chunks GROUP BY kind` sane; `meta` has `embed_model`, `vec_dims`, `last_embed`.
- Edit one `knowledge/**/*.md` section → `npm run knowledge:sync && npm run embed -- --plan` → `pending=1` (revert the edit afterwards or keep it — your call, note it).
- Readonly check (what the container does): `sqlite3 data/star.db ".backup $SCRATCH/x.db" && sqlite3 $SCRATCH/x.db "PRAGMA journal_mode=DELETE"` then `STAR_READONLY=1 STAR_DB_PATH=$SCRATCH/x.db npx tsx -e "import {getDb,vecAvailable} from './src/lib/db'; const db=getDb(); console.log(vecAvailable(), db.prepare('select count(*) n from vec_chunks').get())"` prints `true { n: <count> }`.
- `npm run sync` on a no-change run prints `[4/5] Nothing to embed` and pushes; `ssh devserver 'docker logs star-web-1 --tail 30'` has no sqlite-vec warning; `/api/copilot/config` on the box still answers.
- `npx tsc --noEmit && npm run lint` clean.

## Finish

1. Confirm the gate passed (paste key outputs in the summary).
2. Session summary to `.planning/sessions/$(date +%F)-<slug>.md` (`wrapup` format, `**Roadmap:** .planning/embeddings-graph-lora`); `TRACKER.md` row 2 → ✅ + log entry; one commit.
3. Output `prompts/session-3.md` (without frontmatter; mention `/model opus` `/effort max`).
