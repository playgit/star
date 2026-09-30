/**
 * Embed pipeline (`npm run embed`). It chunks every session, project and knowledge doc
 * (src/lib/chunking.ts), reconciles the `chunks` table against those chunks by key and text
 * hash, and embeds whatever is pending into sqlite-vec's `vec_chunks` through the embeddings
 * endpoint (Wanda's qwen3-embedding-4b; see src/lib/llm/config.ts).
 *
 * Resumable like enrich: only chunks with embedded_at IS NULL are sent, a failed batch stays
 * pending for the next run, and a run with nothing pending makes no network call at all.
 * Vectors are never rebuilt wholesale: the reconcile is the rebuild. A changed chunk loses its
 * vector and becomes pending, and a vanished one is deleted.
 *
 * --local is the offline fallback: the same model served by LM Studio (`embeddings.local` in
 * config/portfolio.json), measured against Wanda in docs/lab/05. It only fills chunks that have no
 * vector at all, and tags each one `local:<key>` in chunks.embed_model while meta.embed_model keeps
 * the primary's name. The next primary run treats those tagged chunks as pending again (the heal),
 * so the index returns to one runtime once Wanda answers.
 *
 * Usage: npm run embed [-- --plan | --dry-run] [--limit N] [--kind K [--ref ID]] [--force] [--rebuild] [--local]
 *   --plan      reconcile, print the summary and the lines `endpoint=`, `unembedded=` (no vector),
 *               `local=` (a local vector awaiting the primary) and, last, `pending=<n>`. No network:
 *               scripts/sync-data.sh gates its Wanda step on those lines.
 *   --dry-run   write nothing; show what the reconcile would do and the first 20 pending chunks
 *   --limit N   embed at most N chunks this run
 *   --kind K    only session | project | knowledge chunks; --ref ID narrows that to one parent row
 *   --force     re-embed the chunks in scope even when their vectors are current
 *   --rebuild   recreate vec_chunks after an EMBED_MODEL / EMBED_DIMS / schema change
 *   --local     embed the chunks without a vector through embeddings.local instead of Wanda
 * Env: EMBED_URL EMBED_MODEL EMBED_API_KEY EMBED_DIMS EMBED_BATCH EMBED_CONCURRENCY EMBED_SECTIONS
 */
import { loadLocalEnv } from "./lib/env";
import { CHUNK_KINDS, loadChunkSpecs, type ChunkScope } from "./lib/chunk-source";
import { createVecTable, getDb, rebuildChunksFts, vecAvailable } from "../src/lib/db";
import {
  parseSectionFilter,
  textHash,
  tokenEstimate,
  type ChunkKind,
  type ChunkSpec,
  type SessionSection,
} from "../src/lib/chunking";
import { embedBatch, LlmHttpError, pool, tidyError, withRetry } from "../src/lib/llm/client";
import { getEmbedConfig, getLocalEmbedConfig } from "../src/lib/llm/config";
import { fromBlob, toBlob, truncateAndNormalise } from "../src/lib/llm/embed";

loadLocalEnv();

// --- arguments --------------------------------------------------------------------------------
const USAGE =
  "Usage: npm run embed [-- --plan | --dry-run] [--limit N] [--kind session|project|knowledge [--ref ID]] [--force] [--rebuild] [--local]";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const opts = { plan: false, dryRun: false, force: false, rebuild: false, local: false, limit: Infinity, scope: {} as ChunkScope };
  const int = (flag: string, v: string | undefined) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < 1) fail(`${flag} needs a positive integer, got "${v ?? ""}"\n${USAGE}`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--plan") opts.plan = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--force") opts.force = true;
    else if (a === "--rebuild") opts.rebuild = true;
    else if (a === "--local") opts.local = true;
    else if (a === "--limit") opts.limit = int(a, argv[++i]);
    else if (a === "--ref") opts.scope.ref = int(a, argv[++i]);
    else if (a === "--kind") {
      const k = argv[++i];
      if (!(CHUNK_KINDS as readonly string[]).includes(k)) fail(`--kind must be one of ${CHUNK_KINDS.join(", ")}`);
      opts.scope.kind = k as ChunkKind;
    } else if (a === "--help" || a === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else fail(`Unknown argument "${a}"\n${USAGE}`); // a typo like --dryrun must never start a real run
  }
  if (opts.scope.ref !== undefined && !opts.scope.kind) fail("--ref needs --kind: ids repeat across sessions, projects and knowledge.");
  if (opts.plan && opts.dryRun) fail("Pick one of --plan and --dry-run.");
  if (opts.rebuild && (opts.plan || opts.dryRun)) fail("--rebuild changes the vector table, so it can't be combined with --plan or --dry-run.");
  if (opts.local && (opts.rebuild || opts.force)) {
    fail("--local only fills chunks that have no vector, so it can't be combined with --rebuild or --force (docs/lab/05).");
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
let sections: Set<SessionSection>;
try {
  sections = parseSectionFilter(process.env.EMBED_SECTIONS);
} catch (e) {
  fail((e as Error).message);
}

const primary = getEmbedConfig();
const local = opts.local ? getLocalEmbedConfig() : null;
if (opts.local && !local) {
  fail("--local needs an embeddings.local block in config/portfolio.json: the LM Studio model that stands in for Wanda (docs/lab/05).");
}
if (local && local.standsInFor !== primary.endpoint.model) {
  fail(
    `embeddings.local stands in for "${local.standsInFor || "(unset)"}", but the embeddings model is ${primary.endpoint.model}. ` +
      "A local model may only fill gaps in the index of the model it was measured against (docs/lab/05)."
  );
}
const cfg = local ?? primary;
/** What the index is, as meta.embed_model names it. A local run fills gaps in the primary's index, so it is the primary's name either way. */
const indexModel = primary.endpoint.model;
/** Marks a vector the local model made (chunks.embed_model = "local:<key>"). A primary run re-embeds those: the heal. */
const LOCAL_TAG = "local:";
const IS_LOCAL = `embed_model LIKE '${LOCAL_TAG}%'`;
/** Which runtime made each vector, written per chunk. */
const provenance = local ? `${LOCAL_TAG}${local.endpoint.model}` : primary.endpoint.model;
const host = (() => {
  try {
    return new URL(cfg.endpoint.baseUrl).host;
  } catch {
    return cfg.endpoint.baseUrl || "(no URL)";
  }
})();
const ep = { ...cfg.endpoint, label: local ? "LM Studio" : host };
const db = getDb();
if (!vecAvailable()) {
  fail(
    "sqlite-vec did not load (see the [db] warning above), so there is nowhere to store vectors.\n" +
      `Check that node_modules/sqlite-vec-${process.platform}-${process.arch} exists (npm ci restores it).`
  );
}

const fmt = (n: number) => n.toLocaleString("en-GB");

// --- meta + the vector table's shape -------------------------------------------------------------
const getMeta = (key: string) =>
  (db.prepare(`SELECT value FROM meta WHERE key = ?`).get(key) as { value: string } | undefined)?.value ?? null;
const setMeta = (key: string, value: string) =>
  db.prepare(`INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);

/** The width vec_chunks was created with, read from its DDL (what initSchema made, whatever the config says now). */
function tableDims(): number | null {
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'vec_chunks'`).get() as { sql: string } | undefined;
  const m = row?.sql.match(/FLOAT\[(\d+)\]/i);
  return m ? Number(m[1]) : null;
}
const vecCount = () => (db.prepare(`SELECT COUNT(*) AS n FROM vec_chunks`).get() as { n: number }).n;
const embeddedCount = () =>
  (db.prepare(`SELECT COUNT(*) AS n FROM chunks WHERE embedded_at IS NOT NULL`).get() as { n: number }).n;

const insertVec = db.prepare(
  `INSERT INTO vec_chunks(chunk_id, embedding, kind, project_id, is_card, ref_id, section) VALUES (?, ?, ?, ?, ?, ?, ?)`
);
const deleteVec = db.prepare(`DELETE FROM vec_chunks WHERE chunk_id = ?`);

interface VecRow {
  id: number;
  kind: string;
  ref_id: number;
  project_id: number | null;
  is_card: number;
  section: string;
}

/**
 * vec0 wants BigInt for the primary key and INTEGER metadata (better-sqlite3 binds a JS number
 * as REAL), and it rejects NULL in a metadata column, so a knowledge doc about no one project
 * is stored with project_id 0. No project has id 0: SQLite rowids start at 1.
 */
function putVector(r: VecRow, v: Float32Array) {
  deleteVec.run(BigInt(r.id));
  insertVec.run(BigInt(r.id), toBlob(v), r.kind, BigInt(r.project_id ?? 0), BigInt(r.is_card), BigInt(r.ref_id), r.section);
}

/**
 * --rebuild: recreate vec_chunks at the configured width. Same model and a width at least as
 * wide as the new one → keep every vector (Matryoshka-truncated when narrowing). Otherwise the
 * old vectors are unusable, so they go and every chunk becomes pending.
 */
function rebuildVecTable(indexedModel: string | null, oldDims: number | null) {
  const sameModel = !indexedModel || indexedModel === indexModel;
  const keep = sameModel && oldDims !== null && oldDims >= cfg.dims;
  const kept = new Map<number, Float32Array>();
  if (keep) {
    for (const r of db.prepare(`SELECT chunk_id, embedding FROM vec_chunks`).iterate() as Iterable<{ chunk_id: number; embedding: Buffer }>) {
      kept.set(Number(r.chunk_id), fromBlob(r.embedding));
    }
  }
  let restored = 0;
  let reset = 0;
  db.transaction(() => {
    db.exec(`DROP TABLE IF EXISTS vec_chunks`);
    createVecTable(db, cfg.dims);
    const rows = db
      .prepare(`SELECT id, kind, ref_id, project_id, is_card, section FROM chunks WHERE embedded_at IS NOT NULL`)
      .all() as VecRow[];
    const unmark = db.prepare(`UPDATE chunks SET embedded_at = NULL, embed_model = NULL WHERE id = ?`);
    for (const r of rows) {
      const v = kept.get(r.id);
      if (v) {
        putVector(r, v.length > cfg.dims ? truncateAndNormalise(v, cfg.dims) : v);
        restored++;
      } else {
        unmark.run(r.id);
        reset++;
      }
    }
    setMeta("vec_dims", String(cfg.dims));
    setMeta("embed_model", indexModel); // the table is now this model's, whatever was kept
  })();
  const how = keep
    ? oldDims === cfg.dims
      ? "kept every vector"
      : `kept every vector, truncated ${oldDims} → ${cfg.dims} dims`
    : `old vectors unusable (${sameModel ? `${oldDims ?? "?"} → ${cfg.dims} dims can't be widened` : `model ${indexedModel} → ${indexModel}`})`;
  console.log(`Rebuilt vec_chunks at ${cfg.dims} dims: ${how}; ${fmt(restored)} restored, ${fmt(reset)} now pending.`);
}

// --- reconcile ---------------------------------------------------------------------------------------
interface ChunkRow extends VecRow {
  seq: number;
  text_hash: string;
  token_est: number;
  date: string | null;
  embedded_at: string | null;
  embed_model: string | null;
}

interface Reconcile {
  desired: number;
  inserts: (ChunkSpec & { hash: string })[];
  updates: { row: ChunkRow; spec: ChunkSpec & { hash: string } }[];
  redated: { row: ChunkRow; date: string | null }[]; // only the date moved: the vector still holds
  unchanged: ChunkRow[];
  removes: ChunkRow[];
}

const keyOf = (c: { kind: string; ref_id: number; section: string; seq: number }) => `${c.kind}:${c.ref_id}:${c.section}:${c.seq}`;

/** SQL conditions (and their parameters) that select the chunks a --kind/--ref run may touch. */
function scopeWhere(scope: ChunkScope, extra: string[] = []): { sql: string; params: (string | number)[] } {
  const conds = [...extra];
  const params: (string | number)[] = [];
  if (scope.kind) {
    conds.push("kind = ?");
    params.push(scope.kind);
  }
  if (scope.ref !== undefined) {
    conds.push("ref_id = ?");
    params.push(scope.ref);
  }
  return { sql: conds.length ? `WHERE ${conds.join(" AND ")}` : "", params };
}

/** Desired chunks vs what `chunks` holds, keyed kind:ref_id:section:seq. Pure: writes nothing. */
function planReconcile(scope: ChunkScope): Reconcile {
  const desired = loadChunkSpecs(db, scope, sections);
  const where = scopeWhere(scope);
  const existing = db
    .prepare(
      `SELECT id, kind, ref_id, project_id, section, seq, is_card, text_hash, token_est, date, embedded_at, embed_model
       FROM chunks ${where.sql}`
    )
    .all(...where.params) as ChunkRow[];
  const have = new Map(existing.map((r) => [keyOf(r), r]));
  const out: Reconcile = { desired: desired.length, inserts: [], updates: [], redated: [], unchanged: [], removes: [] };
  const seen = new Set<string>();
  for (const spec of desired) {
    const key = keyOf(spec);
    seen.add(key);
    const hashed = { ...spec, hash: textHash(spec.text) };
    const row = have.get(key);
    if (!row) out.inserts.push(hashed);
    // project_id and is_card ride along in vec_chunks as metadata, so they count as changes too
    else if (row.text_hash !== hashed.hash || row.is_card !== spec.is_card || row.project_id !== spec.project_id)
      out.updates.push({ row, spec: hashed });
    else if (row.date !== spec.date) out.redated.push({ row, date: spec.date });
    else out.unchanged.push(row);
  }
  out.removes = existing.filter((r) => !seen.has(keyOf(r)));
  return out;
}

function applyReconcile(rec: Reconcile) {
  const insert = db.prepare(
    `INSERT INTO chunks (kind, ref_id, project_id, section, seq, is_card, text, text_hash, token_est, date)
     VALUES (@kind, @ref_id, @project_id, @section, @seq, @is_card, @text, @hash, @token_est, @date)`
  );
  const update = db.prepare(
    `UPDATE chunks SET text = @text, text_hash = @hash, token_est = @token_est, date = @date, is_card = @is_card,
            project_id = @project_id, embedded_at = NULL, embed_model = NULL WHERE id = @id`
  );
  const redate = db.prepare(`UPDATE chunks SET date = ? WHERE id = ?`);
  const remove = db.prepare(`DELETE FROM chunks WHERE id = ?`);
  const changed = rec.inserts.length + rec.updates.length + rec.removes.length;
  db.transaction(() => {
    for (const s of rec.inserts) insert.run({ ...s, token_est: tokenEstimate(s.text) });
    for (const { row, spec } of rec.updates) {
      update.run({ ...spec, token_est: tokenEstimate(spec.text), id: row.id });
      deleteVec.run(BigInt(row.id)); // never keep a vector for text that is gone
    }
    for (const { row, date } of rec.redated) redate.run(date, row.id);
    for (const row of rec.removes) {
      remove.run(row.id);
      deleteVec.run(BigInt(row.id));
    }
    // chunks_fts is contentless and keyed by chunks.id, so any row change means a rebuild. The
    // count check also covers a DB whose chunks predate the FTS table.
    const ftsRows = (db.prepare(`SELECT COUNT(*) AS n FROM chunks_fts`).get() as { n: number }).n;
    const chunkRows = (db.prepare(`SELECT COUNT(*) AS n FROM chunks`).get() as { n: number }).n;
    if (changed > 0 || ftsRows !== chunkRows) rebuildChunksFts(db);
  })();
}

/**
 * Keep the invariant the rest of the system trusts: a chunk marked embedded has exactly one
 * vector, and every vector belongs to a chunk. The reconcile and the per-batch transactions
 * already maintain it. This catches anything else (a vector table recreated under the chunks,
 * a hand edit) and says so.
 */
function repairIndex() {
  const vecIds = new Set(
    (db.prepare(`SELECT chunk_id FROM vec_chunks`).all() as { chunk_id: number }[]).map((r) => Number(r.chunk_id))
  );
  const chunkIds = new Set((db.prepare(`SELECT id FROM chunks`).all() as { id: number }[]).map((r) => r.id));
  const marked = db.prepare(`SELECT id FROM chunks WHERE embedded_at IS NOT NULL`).all() as { id: number }[];
  const orphans = [...vecIds].filter((id) => !chunkIds.has(id));
  const hollow = marked.filter((r) => !vecIds.has(r.id)).map((r) => r.id);
  if (!orphans.length && !hollow.length) return;
  const unmark = db.prepare(`UPDATE chunks SET embedded_at = NULL, embed_model = NULL WHERE id = ?`);
  db.transaction(() => {
    for (const id of orphans) deleteVec.run(BigInt(id));
    for (const id of hollow) unmark.run(id);
  })();
  console.log(`Repaired the index: ${fmt(orphans.length)} orphan vector(s) removed, ${fmt(hollow.length)} chunk(s) without a vector re-queued.`);
}

function summaryLine(rec: Reconcile): string {
  const redated = rec.redated.length ? ` (${fmt(rec.redated.length)} re-dated)` : "";
  return (
    `Chunks: ${fmt(rec.desired)} total — ${fmt(rec.inserts.length)} new, ${fmt(rec.updates.length)} changed, ` +
    `${fmt(rec.unchanged.length + rec.redated.length)} unchanged${redated}, ${fmt(rec.removes.length)} removed`
  );
}

// --- the embedding run ---------------------------------------------------------------------------------
interface TodoRow extends VecRow {
  text: string;
  text_hash: string;
  token_est: number;
}

/** Up to `batchSize` chunks per request, and never more than ~40k estimated tokens in one. */
const MAX_BATCH_TOKENS = 40_000;

function makeBatches(rows: TodoRow[]): TodoRow[][] {
  const out: TodoRow[][] = [];
  let cur: TodoRow[] = [];
  let tokens = 0;
  for (const r of rows) {
    if (cur.length && (cur.length >= cfg.batchSize || tokens + r.token_est > MAX_BATCH_TOKENS)) {
      out.push(cur);
      cur = [];
      tokens = 0;
    }
    cur.push(r);
    tokens += r.token_est;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Thrown inside withRetry to stop it at once (fatal) when a timed-out batch should be halved instead. */
class SplitBatch extends Error {
  readonly fatal = true;
}

const fmtDuration = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`);

async function embedPending(todo: TodoRow[], nativeDims: number) {
  const markDone = db.prepare(
    `UPDATE chunks SET embedded_at = datetime('now'), embed_model = ? WHERE id = ? AND text_hash = ?`
  );
  // One transaction per batch. A chunk whose text changed since we read it (a concurrent
  // reconcile) is skipped, so a vector always matches the text beside it.
  const store = db.transaction((rows: TodoRow[], vectors: Float32Array[]) => {
    let n = 0;
    rows.forEach((r, i) => {
      if (markDone.run(provenance, r.id, r.text_hash).changes === 1) {
        putVector(r, vectors[i]);
        n++;
      }
    });
    return n;
  });

  let offNorm = 0;
  /** Validate one reply and bring it to the stored width. Throws (failing the batch) on a malformed vector. */
  function toStored(v: Float32Array): Float32Array {
    if (v.length !== nativeDims) throw new Error(`expected ${nativeDims} dims, got ${v.length}`);
    let sum = 0;
    for (const x of v) sum += x * x;
    const norm = Math.sqrt(sum);
    if (!Number.isFinite(norm) || norm === 0) throw new Error(`degenerate vector (‖v‖ = ${norm})`);
    if (v.length > cfg.dims) return truncateAndNormalise(v, cfg.dims);
    if (Math.abs(norm - 1) > 1e-3) {
      offNorm++;
      return truncateAndNormalise(v, v.length); // keep stored vectors unit-length, so dot product = cosine
    }
    return v;
  }

  const batches = makeBatches(todo);
  const started = Date.now();
  let done = 0;
  let failed = 0;
  let skipped = 0; // changed underneath us: left pending for the next run
  let aborted: string | null = null;
  let errorsShown = 0;

  const progress = () => {
    const secs = (Date.now() - started) / 1000;
    const rate = done / Math.max(secs, 0.001);
    const left = todo.length - done - failed - skipped;
    const eta = rate > 0 && left > 0 ? `, eta ${fmtDuration(left / rate)}` : "";
    console.log(`  ...${fmt(done)}/${fmt(todo.length)} chunks (${failed} failed, ${rate.toFixed(1)}/s${eta})`);
  };
  const report = (rows: TodoRow[], e: unknown) => {
    failed += rows.length;
    if (errorsShown++ < 5) {
      const first = rows[0];
      console.error(`  batch of ${rows.length} from ${first.kind}:${first.ref_id} ${first.section}: ${(e as Error).message.slice(0, 160)}`);
    }
  };

  async function processBatch(rows: TodoRow[], canSplit: boolean): Promise<void> {
    if (aborted) return;
    let vectors: Float32Array[];
    try {
      vectors = await withRetry(
        async () => {
          try {
            return await embedBatch(ep, rows.map((r) => r.text), { timeoutMs: cfg.timeoutMs });
          } catch (e) {
            if (canSplit && rows.length > 1 && e instanceof LlmHttpError && e.timedOut) throw new SplitBatch();
            throw e;
          }
        },
        { attempts: 4 }
      );
    } catch (e) {
      if (e instanceof SplitBatch) {
        const mid = Math.ceil(rows.length / 2);
        console.log(`  a batch of ${rows.length} timed out after ${cfg.timeoutMs / 1000}s: retrying it as ${mid} + ${rows.length - mid}`);
        await processBatch(rows.slice(0, mid), false);
        await processBatch(rows.slice(mid), false);
        return;
      }
      report(rows, e);
      if ((e as { fatal?: boolean }).fatal) aborted = (e as Error).message; // a 401/404 won't fix itself: stop sending
      progress();
      return;
    }
    try {
      const stored = store(rows, vectors.map(toStored));
      done += stored;
      skipped += rows.length - stored;
    } catch (e) {
      report(rows, e);
    }
    progress();
  }

  console.log(
    `Embedding ${fmt(todo.length)} chunks in ${batches.length} request(s) of ≤${cfg.batchSize}, ` +
      `${cfg.concurrency} at a time → ${ep.model} @ ${ep.label} (${cfg.dims} dims)`
  );
  await pool(batches, cfg.concurrency, (batch) => processBatch(batch, true));
  if (aborted) console.error(`Stopped early after a fatal error: ${aborted}`);
  if (offNorm) console.warn(`  ${offNorm} vector(s) were not unit length (|‖v‖ − 1| > 1e-3) and were re-normalised.`);
  if (skipped) console.warn(`  ${skipped} chunk(s) changed while this run was embedding them; they stay pending.`);
  const secs = (Date.now() - started) / 1000;
  console.log(`Embedded: ${fmt(done)}, failed: ${fmt(failed)} (${fmtDuration(secs)})`);
  return { done, failed };
}

/**
 * One serial request before the pool, so a bad key (401) or wrong model/URL (404) fails once
 * and clearly, not once per batch. It also tells us the model's native width.
 */
async function ping(): Promise<number> {
  if (!ep.baseUrl) fail("No embeddings endpoint configured (EMBED_URL, or embeddings.baseUrl in config/portfolio.json).");
  try {
    const [v] = await withRetry(() => embedBatch(ep, ["ping"], { timeoutMs: 15_000 }), { attempts: 3 });
    return v.length;
  } catch (e) {
    const msg = (e as Error).message;
    const status = e instanceof LlmHttpError ? e.status : 0;
    const hint = local
      ? status >= 400 && status < 500
        ? `LM Studio won't embed with "${ep.model}": check the key with lms ls. It must be a GGUF whose Domain Type is ` +
          "Text Embedding (My Models → ⚙); an MLX build can't be one, because LM Studio's MLX engine only runs chat models."
        : `Is LM Studio up with the model loaded? lms server start --port 1235, then: lms load ${ep.model} -c 8192 -y`
      : status === 401 || status === 403
        ? "Check COPILOT_API_KEY (or EMBED_API_KEY) in .env.local."
        : status === 404
          ? `Check the model name (${ep.model}) and URL (${ep.baseUrl}).`
          : "Is the VPN up? Wanda is only reachable on the internal network.";
    const { code, message } = (e as { cause?: { code?: string; message?: string } }).cause ?? {};
    const cause = code ?? message; // fetch hides the real reason (ENOTFOUND off the VPN) in `cause`
    fail(`Embedding endpoint check failed: ${tidyError(msg)}${cause ? ` (${cause})` : ""}\n${hint}`);
  }
}

// --- main ------------------------------------------------------------------------------------------------
async function main() {
  // 1. Is the stored index compatible with the configured model and width?
  const indexedModel = getMeta("embed_model");
  let dims = tableDims();
  if (dims !== null && dims !== cfg.dims && vecCount() === 0) {
    // nothing to keep, so an empty table at the wrong width is simply recreated
    if (opts.dryRun) console.log(`vec_chunks is empty at ${dims} dims; a real run recreates it at ${cfg.dims}.`);
    else {
      db.transaction(() => {
        db.exec(`DROP TABLE vec_chunks`);
        createVecTable(db, cfg.dims);
      })();
      console.log(`vec_chunks was empty; recreated it at ${cfg.dims} dims (was ${dims}).`);
    }
    dims = cfg.dims;
  }
  const mismatch = [
    indexedModel && indexedModel !== indexModel ? `the vectors are from ${indexedModel}, but the config says ${indexModel}` : "",
    dims !== null && dims !== cfg.dims ? `vec_chunks holds ${dims}-d vectors, but EMBED_DIMS/config says ${cfg.dims}` : "",
  ].filter(Boolean);
  if (opts.rebuild) rebuildVecTable(indexedModel, dims);
  else if (mismatch.length) {
    fail(
      `The vector index doesn't match the embedding config: ${mismatch.join("; ")}.\n` +
        "Run `npm run embed -- --rebuild` to recreate it (it keeps vectors when it can), or restore the old settings."
    );
  }

  // 2. Reconcile the chunks table against the source rows.
  const rec = planReconcile(opts.scope);
  const scopeNote = opts.scope.kind ? ` [${opts.scope.kind}${opts.scope.ref !== undefined ? ` ${opts.scope.ref}` : ""}]` : "";

  if (opts.dryRun) {
    console.log("Dry run: nothing is written.");
    console.log(summaryLine(rec) + scopeNote);
    const isLocal = (r: ChunkRow) => !!r.embed_model?.startsWith(LOCAL_TAG);
    const queued = [...rec.unchanged, ...rec.redated.map((r) => r.row)].filter(
      (r) => opts.force || r.embedded_at === null || (!local && isLocal(r))
    );
    const firstLine = db.prepare(`SELECT substr(text, 1, instr(text, char(10)) - 1) AS header FROM chunks WHERE id = ?`);
    const pending = [
      ...rec.inserts.map((s) => ({ label: "new", c: s, header: () => s.text.split("\n")[0], tokens: tokenEstimate(s.text) })),
      ...rec.updates.map(({ spec }) => ({ label: "changed", c: spec, header: () => spec.text.split("\n")[0], tokens: tokenEstimate(spec.text) })),
      ...queued.map((r) => ({
        label: opts.force ? "forced" : r.embedded_at === null ? "pending" : "heal",
        c: r,
        header: () => (firstLine.get(r.id) as { header: string }).header,
        tokens: r.token_est,
      })),
    ];
    const shown = Math.min(pending.length, opts.limit);
    const tokens = pending.slice(0, shown).reduce((s, p) => s + p.tokens, 0);
    console.log(`Would embed ${fmt(shown)} of ${fmt(pending.length)} pending chunk(s), ~${fmt(tokens)} tokens:`);
    for (const p of pending.slice(0, Math.min(20, shown))) {
      const where = `${p.c.kind}:${p.c.ref_id}`.padEnd(14);
      const section = `${p.c.section}${p.c.seq ? `#${p.c.seq}` : ""}`.slice(0, 30).padEnd(30);
      console.log(`  ${p.label.padEnd(7)} ${where} ${section} ${p.header().slice(0, 70)}`);
    }
    if (shown > 20) console.log(`  … and ${fmt(shown - 20)} more`);
    return;
  }

  applyReconcile(rec);
  repairIndex();
  // The reconcile has just made every session's chunks match EMBED_SECTIONS, even when nothing is
  // left to embed (a run that only drops a section), so record the sections here.
  if (opts.scope.ref === undefined && (!opts.scope.kind || opts.scope.kind === "session")) {
    setMeta("embed_sections", [...sections].join(","));
  }
  console.log(summaryLine(rec) + scopeNote);

  // 3. What is left to embed? A local run only fills chunks with no vector. A primary run also
  // takes back the ones the local model made, so the index returns to one runtime (the heal).
  const pendingWhere = scopeWhere(opts.scope, opts.force ? [] : [local ? "embedded_at IS NULL" : `(embedded_at IS NULL OR ${IS_LOCAL})`]);
  const pendingSql = pendingWhere.sql;
  const totals = db
    .prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(token_est), 0) AS tokens FROM chunks ${pendingSql}`)
    .get(...pendingWhere.params) as { n: number; tokens: number };
  const countWhere = (cond: string) => {
    const w = scopeWhere(opts.scope, [cond]);
    return (db.prepare(`SELECT COUNT(*) AS n FROM chunks ${w.sql}`).get(...w.params) as { n: number }).n;
  };
  const localCount = countWhere(IS_LOCAL);

  if (opts.plan) {
    const healing = !local && !opts.force && localCount ? ` (${fmt(localCount)} of them made locally, back to ${indexModel})` : "";
    console.log(`Pending: ${fmt(totals.n)} chunk(s), ~${fmt(totals.tokens)} tokens → ${ep.model} @ ${ep.label}${healing}`);
    console.log(`endpoint=${ep.baseUrl}`);
    console.log(`unembedded=${countWhere("embedded_at IS NULL")}`);
    console.log(`local=${localCount}`);
    console.log(`pending=${totals.n}`);
    return;
  }
  if (totals.n === 0) {
    console.log("Nothing to embed.");
    return;
  }

  const todo = db
    .prepare(
      `SELECT id, kind, ref_id, project_id, is_card, section, text, text_hash, token_est FROM chunks ${pendingSql}
       ORDER BY id ${Number.isFinite(opts.limit) ? `LIMIT ${opts.limit}` : ""}`
    )
    .all(...pendingWhere.params) as TodoRow[];
  const healNote = !local && !opts.force && localCount ? `, ${fmt(localCount)} of them made locally` : "";
  console.log(`To embed: ${fmt(todo.length)} (of ${fmt(totals.n)} pending${opts.force ? ", --force" : ""}${healNote})`);

  // 4. Embed.
  const nativeDims = await ping();
  if (nativeDims < cfg.dims) fail(`${ep.model} returns ${nativeDims}-d vectors, fewer than EMBED_DIMS=${cfg.dims}.`);
  const { done } = await embedPending(todo, nativeDims);

  // 5. Record what the index is, and check it adds up.
  setMeta("embed_model", indexModel);
  setMeta("vec_dims", String(tableDims() ?? cfg.dims));
  if (done > 0) setMeta("last_embed", new Date().toISOString().replace("T", " ").slice(0, 19));
  const vectors = vecCount();
  const embedded = embeddedCount();
  const left = (db.prepare(`SELECT COUNT(*) AS n FROM chunks WHERE embedded_at IS NULL`).get() as { n: number }).n;
  const madeLocally = (db.prepare(`SELECT COUNT(*) AS n FROM chunks WHERE ${IS_LOCAL}`).get() as { n: number }).n;
  const localNote = madeLocally ? ` (${fmt(madeLocally)} made locally; the next run that reaches ${indexModel} re-embeds them)` : "";
  if (vectors === embedded) console.log(`Index: ${fmt(vectors)} vectors = ${fmt(embedded)} embedded chunks${localNote}; ${fmt(left)} pending.`);
  else console.error(`!! Index out of step: ${fmt(vectors)} vectors vs ${fmt(embedded)} chunks marked embedded. Re-run npm run embed -- --rebuild.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
