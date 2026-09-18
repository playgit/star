---
model: opus
effort: max
rationale: "first session of the subsystem; Docker/tracing/readonly plumbing needs debugging if the canary fails"
---
Paste everything below into a fresh Claude Code session in the `star` repo. It has a runtime profile in the frontmatter above — set it first with `/model opus` and `/effort max` (autopilot applies it automatically).

---

# Session 1 of 15 — Foundations + canary deploy

> Shortcut: run **`/session`** and it does everything below (context, work, gate, summary, tracker, commit, next prompt) automatically.

Roadmap: `.planning/embeddings-graph-lora/`. Read first, in this order:
1. `.planning/embeddings-graph-lora/PLAN.md` — §1–§4 fully, then §5 "Session 1".
2. `.planning/embeddings-graph-lora/TRACKER.md` — this is the first session; mark row 1 🟡.
3. `CLAUDE.md` (hard constraints) and the files you will change: `scripts/enrich.ts`, `src/lib/db.ts`, `src/lib/copilot/config.ts`, `src/lib/copilot/llm.ts` (`anySignal`), `src/lib/copilot/help.ts` (`splitSections`), `next.config.ts`, `Dockerfile`, `docker-compose.yml`, `config/portfolio.json`, `scripts/deploy.sh`.
4. Check Wanda is reachable: `curl -sk https://wanda-gpu-2.lat.internal.ru.com/v1/models -H "Authorization: Bearer $(sed -n 's/^COPILOT_API_KEY=//p' .env.local)"` (`.env.local` is gitignored; `tsx` does not load it — scripts must).

## Objective

Land the shared LLM client, the embeddings config, and sqlite-vec wired end to end (laptop *and* container) **before a single vector exists**, so every later session builds on proven plumbing.

## Do

1. **`src/lib/llm/client.ts`** — factor out of `scripts/enrich.ts`: `Endpoint {baseUrl, model, apiKey?}`, `postJson(ep, "/chat/completions"|"/embeddings", body, {timeoutMs, signal})` (Bearer header when `apiKey`; `AbortSignal.timeout` + `anySignal()` — move `anySignal` here from `src/lib/copilot/llm.ts`, which then imports it), `LlmHttpError {status, fatal}` (fatal = 4xx except 408/429), `withRetry(fn, {attempts, baseMs, maxMs})` (enrich's loop: fatal → rethrow; else `min(2000·2^(n-1), 15000)`), `pool(items, concurrency, worker)`, `chatOnce(ep, system, user, maxTokens, {temperature, attempts, disableThinking})` (strips `<think>`), `parseJsonReply<T>`, `tidyError`, `sleep`, `embedBatch(ep, inputs, opts) → Float32Array[]` (POST `/embeddings` `{model, input}`, sort by `index`, assert equal lengths). Refactor `enrich.ts` to import these; keep `modelStates/pickModel/warmUp`, both prompts, `ENRICH_CONCURRENCY/RETRIES/WARMUP_MS` and the "retry once at 2× budget" behaviour **byte-identical** in effect (MODEL is mutable there — build the endpoint after `pickModel()`).
2. **`src/lib/llm/config.ts`** — `getEmbedConfig()` (cached; precedence `EMBED_URL → embeddings.baseUrl → COPILOT_LLM_URL → copilot.baseUrl`; `EMBED_MODEL → embeddings.model → "qwen3-embedding-4b"`; `EMBED_API_KEY → COPILOT_API_KEY → embeddings.apiKey`; `EMBED_DIMS → embeddings.dims → 2560`; `batchSize 32`, `concurrency 2`, `timeoutMs 180000`, `queryTimeoutMs = EMBED_QUERY_TIMEOUT_MS ?? 8000`; `queryInstruct = EMBED_QUERY_INSTRUCT ?? DEFAULT_QUERY_INSTRUCT`) and `getChatEndpoint()` (Wanda `copilot` block by default, env overrides). Read `config/portfolio.json` in try/catch exactly like `copilot/config.ts` (absent in the image). Add to `config/portfolio.json`: `"embeddings": {"baseUrl": "https://wanda-gpu-2.lat.internal.ru.com/v1", "model": "qwen3-embedding-4b", "dims": 2560, "batchSize": 32, "concurrency": 2, "timeoutMs": 180000}`.
3. **`src/lib/llm/embed.ts`** (runtime-safe, imported by scripts *and* the Next server): `DEFAULT_QUERY_INSTRUCT = "Given a question about a software portfolio, retrieve the work-session notes, project descriptions, or knowledge-base sections that answer it"` (a code constant so laptop and container agree), `embedEnabled()`, `embedDocuments(texts, {signal, onBatch})` (raw text, batched, `withRetry`), `embedQuery(q, {signal})` (`Instruct: ${queryInstruct}\nQuery: ${q}`, LRU 256 keyed `${model}|${dims}|${q.trim().toLowerCase()}`, `queryTimeoutMs`), `truncateAndNormalise(v, dims)` (slice then L2-normalise — MRL), `toBlob(v)` (`Buffer.from(v.buffer, v.byteOffset, v.byteLength)`), `fromBlob(b)` (**copy** via `Float32Array.from` over a `DataView` — never alias Node's Buffer pool), `EmbedUnavailableError`.
4. **`scripts/lib/env.ts`** — `loadLocalEnv()`: `if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local")` (real env wins). Never imported from `src/`.
5. **`src/lib/md-sections.ts`** — move `splitSections()` out of `src/lib/copilot/help.ts:58` (help.ts imports it; keep `HelpChunk` there).
6. **sqlite-vec** — `npm i sqlite-vec@^0.1.9`. `src/lib/db.ts`: `loadVec(db)` = `sqliteVec.load(db)` in try/catch on **every** connection, readonly included (warn `[db] sqlite-vec not loaded (…) — semantic search disabled` on failure); export `vecAvailable()`, `hasVecIndex(db)` (`sqlite_master` check, cached), `VEC_DIMS_DEFAULT = 2560`, `createVecTable(db, dims)`, `rebuildChunksFts(db)` (mirror `rebuildFts`: `'delete-all'` + reinsert). In `initSchema` (non-readonly only) add:
   ```sql
   CREATE TABLE IF NOT EXISTS chunks (
     id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, project_id INTEGER,
     section TEXT NOT NULL, seq INTEGER NOT NULL DEFAULT 0, is_card INTEGER NOT NULL DEFAULT 0,
     text TEXT NOT NULL, text_hash TEXT NOT NULL, token_est INTEGER NOT NULL, date TEXT,
     embedded_at TEXT, embed_model TEXT, UNIQUE(kind, ref_id, section, seq));
   CREATE INDEX IF NOT EXISTS idx_chunks_ref ON chunks(kind, ref_id);
   CREATE INDEX IF NOT EXISTS idx_chunks_project ON chunks(project_id);
   CREATE INDEX IF NOT EXISTS idx_chunks_pending ON chunks(embedded_at);
   CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, section, content='');
   -- only when vecLoaded, via createVecTable(db, dims):
   CREATE VIRTUAL TABLE IF NOT EXISTS vec_chunks USING vec0(
     chunk_id INTEGER PRIMARY KEY, embedding FLOAT[2560] distance_metric=cosine,
     kind TEXT PARTITION KEY, project_id INTEGER, is_card INTEGER, ref_id INTEGER, +section TEXT);
   ```
   In a scratch `:memory:` DB verify that a **text** partition key works (`INSERT` + `MATCH … AND kind='session' AND k=3`); if it doesn't, make `kind` a plain metadata column and note it in PLAN.md §3.
7. **Packaging** — `next.config.ts`: `serverExternalPackages: ["better-sqlite3", "sqlite-vec"]`; `outputFileTracingIncludes["/**/*"] = ["./node_modules/sqlite-vec-linux-x64/**", "./node_modules/sqlite-vec-linux-arm64/**"]` (with a comment explaining the computed `require` the tracer can't see). `Dockerfile` build stage, right after `RUN npm run build`: `RUN node -e "const D=require('better-sqlite3'),v=require('sqlite-vec');const db=new D(':memory:');v.load(db);console.log('sqlite-vec',db.prepare('select vec_version() v').get().v)" && test -f .next/standalone/node_modules/sqlite-vec-linux-$(node -p process.arch)/vec0.so`. `docker-compose.yml`: add `- EMBED_MODEL=qwen3-embedding-4b` under the copilot env lines with a comment. Check `grep -c '"node_modules/sqlite-vec-linux-x64"' package-lock.json` prints 1 (the mac-lockfile gotcha in CLAUDE.md).
8. **`scripts/lab/cosine-by-hand.ts`** (`npm run lab:cosine`): `loadLocalEnv()`; embed 6 short sentences (two near-duplicates, two related, two unrelated) via `embedDocuments`; print dims and ‖v‖; print the 6×6 cosine matrix computed by hand (dot product of unit vectors) and via `vec_distance_cosine(?, ?)` on a scratch connection; embed one query both raw and instruct-prefixed and show the ranking difference. This is also the 10-second Wanda smoke test.
9. **Docs** — `docs/lab/01-embeddings-and-chunking.md` (embeddings half now: what a vector is, cosine, asymmetric instruct prefix, why one model for docs and queries, MRL; chunking half stubbed "completed in Session 2"). `CLAUDE.md`: the shared client module, `EMBED_*` env, sqlite-vec gotchas (extension loads per connection incl. readonly; never `VACUUM`/`.dump` in `push-db.sh`; tracer include; `.env.local` not loaded by `tsx`). `README.md` command list.
10. **Canary** — `npm run deploy`. A DB without `vec_chunks` is fine (`hasVecIndex()` false; nothing queries it yet).

## Boundaries

No chunking logic, no `scripts/embed.ts`, no search code, no UI. Do not touch `scripts/push-db.sh`. Do not change enrich prompts or observable behaviour. Do not create vectors yet.

## Learning note (part of the gate)

Create `docs/lab/README.md` (index of notes, a glossary seeded with *embedding, cosine similarity, L2-normalised, asymmetric/instruct prefix, Matryoshka (MRL), vec0, KNN*, and "How to study" = the cadence + the six-section template from `PLAN.md` §4). Write `docs/lab/01-embeddings-and-chunking.md` in the template — **What & why** (embeddings half now; chunking half stubbed for Session 2) · **Predict** (e.g. "will 'LDAP login' or 'directory authentication' sit closer to the it-assets auth session?") · **Try** (run `lab:cosine`; swap one sentence; compare raw vs instruct-prefixed query ranking) · **Quiz** (5, folded answers) · **Read** (Qwen3-Embedding report; sqlite-vec docs) · **Walk me through it** (prompt naming `src/lib/llm/embed.ts`, `scripts/lab/cosine-by-hand.ts`, `src/lib/db.ts`).

## Verification gate

- `npx tsc --noEmit && npm run lint` clean.
- `docs/lab/README.md` exists; `docs/lab/01-*.md` has all six template sections and its walkthrough prompt names real files from this session.
- `npm run enrich` prints `Sessions to enrich: 0` / `Projects to enrich: 0` and exits cleanly (proves the refactor without loading LM Studio's model; if LM Studio isn't running, `pickModel` may fail on the model list — start `lms server start --port 1235` for this check).
- `node -e "const D=require('better-sqlite3'),v=require('sqlite-vec');const db=new D(':memory:');v.load(db);console.log(db.prepare('select vec_version() v').get().v)"` prints `v0.1.9`.
- `npm run build && ls .next/standalone/node_modules | grep sqlite-vec` lists `sqlite-vec` and the darwin platform package (proves the include key works).
- `npm run lab:cosine`: dims 2560, ‖v‖ ≈ 1, by-hand vs `vec_distance_cosine` agree within 1e-5, near-duplicates score highest.
- `npm run deploy` succeeds; `ssh devserver 'docker logs star-web-1 --tail 50'` shows **no** "sqlite-vec not loaded" warning and the site serves.

## Finish

1. Confirm every gate line above passed (paste the key outputs in the session summary).
2. Write the session summary to `.planning/sessions/$(date +%F)-<slug>.md` in the `wrapup` skill's format with `**Roadmap:** .planning/embeddings-graph-lora`; update `TRACKER.md` (row 1 → ✅, session-log entry, tick any open items); commit everything in one commit.
3. Output the next kickoff prompt from `prompts/session-2.md` (without its frontmatter, but mention `/model opus` `/effort max`).
