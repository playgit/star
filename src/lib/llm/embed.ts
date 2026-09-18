/**
 * Embeddings for the index (scripts) and for queries (the Next server at search time).
 * Runtime-safe: tsx scripts and the container import the same code.
 *
 * qwen3-embedding-4b (on Wanda) is asymmetric. Documents are embedded raw and queries inside
 * an instruction (DEFAULT_QUERY_INSTRUCT). It returns L2-normalised 2560-d vectors whose
 * prefixes are themselves usable embeddings (Matryoshka), which is what truncateAndNormalise
 * relies on when EMBED_DIMS is below the native width.
 */
import { embedBatch, pool, withRetry } from "./client";
import { DEFAULT_QUERY_INSTRUCT, getEmbedConfig } from "./config";

export { DEFAULT_QUERY_INSTRUCT };

/** Thrown when a query can't be embedded (no endpoint, timeout, network). Search degrades to keyword on it. */
export class EmbedUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "EmbedUnavailableError";
  }
}

export function embedEnabled(): boolean {
  const { endpoint } = getEmbedConfig();
  return endpoint.baseUrl.length > 0 && endpoint.model.length > 0;
}

/** Keep the first `dims` components and rescale to unit length (Matryoshka truncation). Always copies. */
export function truncateAndNormalise(v: Float32Array, dims: number): Float32Array {
  const out = v.slice(0, dims);
  let sum = 0;
  for (const x of out) sum += x * x;
  const norm = Math.sqrt(sum);
  if (norm > 0) for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

function toStoredWidth(v: Float32Array, dims: number): Float32Array {
  return v.length > dims ? truncateAndNormalise(v, dims) : v;
}

/**
 * Embed documents at index time: raw text (no instruction), batched and retried, returned in
 * input order at the configured storage width.
 */
export async function embedDocuments(
  texts: string[],
  opts: { signal?: AbortSignal; onBatch?: (done: number, total: number) => void } = {}
): Promise<Float32Array[]> {
  const cfg = getEmbedConfig();
  const out: Float32Array[] = new Array(texts.length);
  const starts: number[] = [];
  for (let i = 0; i < texts.length; i += cfg.batchSize) starts.push(i);
  let done = 0;
  await pool(starts, cfg.concurrency, async (start) => {
    const batch = texts.slice(start, start + cfg.batchSize);
    const vectors = await withRetry(() =>
      embedBatch(cfg.endpoint, batch, { timeoutMs: cfg.timeoutMs, signal: opts.signal })
    );
    vectors.forEach((v, j) => (out[start + j] = toStoredWidth(v, cfg.dims)));
    done += batch.length;
    opts.onBatch?.(done, texts.length);
  });
  return out;
}

/** What embedQuery sends for `q`: the query inside the instruction. The eval caches vectors of exactly this text. */
export function queryText(q: string, instruct = getEmbedConfig().queryInstruct): string {
  return `Instruct: ${instruct}\nQuery: ${q.trim()}`;
}

const QUERY_CACHE_MAX = 256;
const queryCache = new Map<string, Float32Array>(); // Map keeps insertion order, so the first key is the LRU

/**
 * Embed a search query: wrapped in the instruction, one attempt, short timeout, LRU-cached.
 * The returned vector is shared with the cache, so don't mutate it.
 */
export async function embedQuery(q: string, opts: { signal?: AbortSignal } = {}): Promise<Float32Array> {
  const cfg = getEmbedConfig();
  if (!embedEnabled()) throw new EmbedUnavailableError("no embedding endpoint configured");
  const key = `${cfg.endpoint.model}|${cfg.dims}|${q.trim().toLowerCase()}`;
  const hit = queryCache.get(key);
  if (hit) {
    queryCache.delete(key); // re-insert as most recently used
    queryCache.set(key, hit);
    return hit;
  }
  let vector: Float32Array;
  try {
    [vector] = await embedBatch(cfg.endpoint, [queryText(q, cfg.queryInstruct)], {
      timeoutMs: cfg.queryTimeoutMs,
      signal: opts.signal,
    });
  } catch (e) {
    throw new EmbedUnavailableError(`embedding service unreachable: ${(e as Error).message}`, { cause: e });
  }
  vector = toStoredWidth(vector, cfg.dims);
  queryCache.set(key, vector);
  if (queryCache.size > QUERY_CACHE_MAX) queryCache.delete(queryCache.keys().next().value!);
  return vector;
}

/** float32 vector → BLOB for vec0 (a view; SQLite copies it on bind). */
export function toBlob(v: Float32Array): Buffer {
  return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
}

/**
 * vec0 BLOB → float32 vector. Always copies, reading little-endian through a DataView: a
 * small Buffer from better-sqlite3 can sit inside Node's shared pool at an unaligned offset,
 * so a Float32Array view over it could fail or alias memory that gets reused.
 */
export function fromBlob(b: Uint8Array): Float32Array {
  if (b.byteLength % 4 !== 0) throw new Error(`a ${b.byteLength}-byte blob is not a float32 vector`);
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return Float32Array.from({ length: b.byteLength / 4 }, (_, i) => view.getFloat32(i * 4, true));
}
