/**
 * The graph build's embedding cache: data/kg-embed-cache.sqlite, a plain SQLite file under the
 * gitignored data/, laptop-only (push-db.sh ships star.db alone, and the runtime never reads node
 * vectors). Entity resolution embeds ~8k short node strings once. After that a build is offline and
 * deterministic, because the same text always gets the same stored vector.
 *
 * Rows are keyed by (model, sha1 of the text), and the width is stored and checked, so a model or
 * EMBED_DIMS change re-embeds instead of mixing vectors. Batches of short texts go through the
 * shared client (`embedBatch` + `withRetry` + `pool`): KG_EMBED_BATCH (64) × KG_EMBED_CONCURRENCY (4).
 */
import crypto from "crypto";
import Database from "better-sqlite3";
import { embedBatch, pool, withRetry } from "../../src/lib/llm/client";
import { getEmbedConfig } from "../../src/lib/llm/config";
import { fromBlob, toBlob, truncateAndNormalise } from "../../src/lib/llm/embed";
import type { EmbedFn } from "../../src/lib/kg/resolve";

export interface EmbedCacheStats {
  hits: number;
  misses: number;
  requests: number;
  ms: number;
}

export interface CachedEmbedder {
  embed: EmbedFn;
  stats: EmbedCacheStats;
  model: string;
  dims: number;
  close(): void;
}

const sha1 = (s: string) => crypto.createHash("sha1").update(s).digest("hex");
const envInt = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

/**
 * An EmbedFn that answers from the cache and embeds only what's missing. With `cacheOnly` a miss
 * throws instead of calling the endpoint (a comparison run that must stay offline).
 */
export function cachedEmbedder(opts: { path: string; cacheOnly?: boolean; log?: (line: string) => void }): CachedEmbedder {
  const cfg = getEmbedConfig();
  const model = cfg.endpoint.model;
  const dims = cfg.dims;
  const batchSize = envInt("KG_EMBED_BATCH", 64);
  const concurrency = envInt("KG_EMBED_CONCURRENCY", 4);
  const db = new Database(opts.path);
  db.pragma("journal_mode = WAL");
  db.exec(`CREATE TABLE IF NOT EXISTS kg_embed (
    model TEXT NOT NULL,
    hash TEXT NOT NULL,            -- sha1 of the text
    dims INTEGER NOT NULL,
    text TEXT NOT NULL,            -- kept for inspection
    vec BLOB NOT NULL,             -- float32, little-endian, unit length
    created_at TEXT NOT NULL,
    PRIMARY KEY (model, hash)
  )`);
  const get = db.prepare(`SELECT dims, vec FROM kg_embed WHERE model = ? AND hash = ?`);
  const put = db.prepare(
    `INSERT INTO kg_embed(model, hash, dims, text, vec, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(model, hash) DO UPDATE SET dims = excluded.dims, text = excluded.text, vec = excluded.vec, created_at = excluded.created_at`
  );
  const stats: EmbedCacheStats = { hits: 0, misses: 0, requests: 0, ms: 0 };

  const embed: EmbedFn = async (texts) => {
    const out: Float32Array[] = new Array(texts.length);
    const missing = new Map<string, number[]>(); // text → positions
    texts.forEach((t, i) => {
      const row = get.get(model, sha1(t)) as { dims: number; vec: Buffer } | undefined;
      if (row && row.dims === dims) {
        out[i] = fromBlob(row.vec);
        stats.hits++;
      } else {
        missing.set(t, [...(missing.get(t) ?? []), i]);
      }
    });
    if (missing.size === 0) return out;
    if (opts.cacheOnly) throw new Error(`${missing.size} texts are not in the embedding cache (${opts.path})`);
    if (!cfg.endpoint.baseUrl) throw new Error("no embedding endpoint configured (EMBED_URL / COPILOT_LLM_URL)");

    const todo = [...missing.keys()];
    const batches: string[][] = [];
    for (let i = 0; i < todo.length; i += batchSize) batches.push(todo.slice(i, i + batchSize));
    const t0 = Date.now();
    let done = 0;
    opts.log?.(`[embed] ${todo.length} texts not cached → ${model} (${batches.length} requests × ≤${batchSize}, ${concurrency} at a time)`);
    await pool(batches, concurrency, async (batch) => {
      const vectors = await withRetry(() => embedBatch(cfg.endpoint, batch, { timeoutMs: cfg.timeoutMs }));
      stats.requests++;
      const now = new Date().toISOString();
      db.transaction(() => {
        batch.forEach((t, j) => {
          if (vectors[j].length < dims) throw new Error(`${model} returned ${vectors[j].length} dims, fewer than EMBED_DIMS ${dims}`);
          const v = truncateAndNormalise(vectors[j], dims);
          put.run(model, sha1(t), dims, t, toBlob(v), now);
          for (const i of missing.get(t)!) out[i] = v;
        });
      })();
      done += batch.length;
      stats.misses += batch.length;
      if (stats.requests % 20 === 0 || done === todo.length) {
        opts.log?.(`[embed] ${done}/${todo.length} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
      }
    });
    stats.ms += Date.now() - t0;
    return out;
  };

  return { embed, stats, model, dims, close: () => db.close() };
}
