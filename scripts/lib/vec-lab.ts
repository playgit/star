/**
 * Scratch vector tables for the storage labs (scripts/lab/quantization.ts,
 * scripts/lab/mrl-truncation.ts): read every chunk vector out of the index once, rebuild it in an
 * in-memory vec0 table at another precision or width, and query that. The shipped index is only
 * ever read. Scripts only.
 */
import Database from "better-sqlite3";
import { loadVec } from "../../src/lib/db";
import { fromBlob } from "../../src/lib/llm/embed";
import { itemKey, type ItemKey } from "./eval-set";

export interface LabChunk {
  id: number;
  kind: string;
  ref_id: number;
  is_card: number;
  vec: Float32Array;
}

/** Every embedded chunk with its vector, in chunk id order. */
export function loadChunkVectors(db: Database.Database): LabChunk[] {
  const meta = new Map(
    (db.prepare(`SELECT id, kind, ref_id, is_card FROM chunks`).all() as Omit<LabChunk, "vec">[]).map((r) => [r.id, r])
  );
  const out: LabChunk[] = [];
  for (const r of db.prepare(`SELECT chunk_id, embedding FROM vec_chunks ORDER BY chunk_id`).iterate() as Iterable<{
    chunk_id: number;
    embedding: Buffer;
  }>) {
    const m = meta.get(Number(r.chunk_id));
    if (m) out.push({ ...m, vec: fromBlob(r.embedding) });
  }
  return out;
}

/** Bytes of everything in the DB except the vector index, from SQLite's dbstat table. */
export function nonVectorBytes(db: Database.Database): number {
  return (db.prepare(`SELECT COALESCE(SUM(pgsize), 0) AS b FROM dbstat WHERE name NOT LIKE 'vec_chunks%'`).get() as { b: number }).b;
}

export interface ScratchTable {
  name: string;
  db: Database.Database;
  expr: string; // wraps the bound blob on insert and on query, e.g. "vec_int8(?)"
  blob: (v: Float32Array) => Buffer;
  bytes: number; // the in-memory database's size after the inserts
  buildMs: number;
}

export interface ScratchSpec {
  name: string;
  column: string; // the embedding column's type, e.g. "float[2560] distance_metric=cosine"
  expr?: string; // wraps the bound blob on insert and on query (default "?")
  blob: (v: Float32Array) => Buffer;
  vecOf?: (c: LabChunk) => Float32Array; // default: the chunk's stored vector
  options?: string; // extra vec0 table options, e.g. "chunk_size=256"
}

/**
 * A vec0 table shaped like vec_chunks (a `kind` partition key, so the same 1,024-slot blocks per
 * kind unless `options` sets another chunk_size) in its own in-memory database, which makes its
 * measured size the table's size.
 */
export function buildScratchTable(spec: ScratchSpec, chunks: LabChunk[]): ScratchTable {
  const { name, column, expr = "?", blob, vecOf = (c: LabChunk) => c.vec, options } = spec;
  const db = new Database(":memory:");
  if (!loadVec(db)) throw new Error("sqlite-vec did not load");
  const t0 = performance.now();
  db.exec(
    `CREATE VIRTUAL TABLE v USING vec0(chunk_id INTEGER PRIMARY KEY, embedding ${column}, kind TEXT PARTITION KEY, is_card INTEGER${
      options ? `, ${options}` : ""
    })`
  );
  const insert = db.prepare(`INSERT INTO v(chunk_id, embedding, kind, is_card) VALUES (?, ${expr}, ?, ?)`);
  db.transaction(() => {
    for (const c of chunks) insert.run(BigInt(c.id), blob(vecOf(c)), c.kind, BigInt(c.is_card));
  })();
  const bytes = (db.pragma("page_count", { simple: true }) as number) * (db.pragma("page_size", { simple: true }) as number);
  return { name, db, expr, blob, bytes, buildMs: performance.now() - t0 };
}

/** The k nearest chunk ids to `q`, nearest first. `where` adds filters such as "AND kind = 'session' AND is_card = 1". */
export function scratchKnn(t: ScratchTable, q: Float32Array, k: number, where = ""): number[] {
  const rows = t.db
    .prepare(`SELECT chunk_id FROM v WHERE embedding MATCH ${t.expr} AND k = ${k} ${where} ORDER BY distance`)
    .all(t.blob(q)) as { chunk_id: number }[];
  return rows.map((r) => Number(r.chunk_id));
}

/** Chunk ids → their parents, in order of each parent's best chunk (as search.ts groups them), first `limit`. */
export function parentsOf(ids: number[], byId: Map<number, LabChunk>, limit: number): ItemKey[] {
  const out: ItemKey[] = [];
  for (const id of ids) {
    const c = byId.get(id);
    if (!c) continue;
    const key = itemKey(c.kind, c.ref_id);
    if (!out.includes(key)) out.push(key);
    if (out.length >= limit) break;
  }
  return out;
}

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export const fmtInt = (n: number) => n.toLocaleString("en-GB");
export const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
export const pad = (s: string, w: number) => (s.length >= w ? s : s + " ".repeat(w - s.length));
export const lpad = (s: string, w: number) => (s.length >= w ? s : " ".repeat(w - s.length) + s);
