/**
 * Lab 05a: vector precision (`npm run lab:quant`). Companion to
 * docs/lab/05-eval-and-quantization.md. Read-only: it copies every chunk vector out of
 * data/star.db into scratch vec0 tables in in-memory databases, never the shipped index, and
 * makes no network call once the eval's question vectors are cached (npm run eval caches them).
 *
 * Each eval question asks for its nearest chunks from:
 *   float32           float[2560]: the reference, what vec_chunks stores (4 bytes a dimension)
 *   int8              int8[2560], each vector scaled by 127 / its own largest |component|
 *   int8 (unit)       int8[2560] through vec_quantize_int8(v, 'unit'): one fixed [-1, 1] range
 *   binary            bit[2560] through vec_quantize_binary: one sign bit a dimension, Hamming distance
 *   chunk_size=256    float32 again, in 256-slot blocks instead of 1,024: only the storage changes
 *   binary → rescore  the binary index's top N candidates re-ranked by exact float32 (or int8) cosine
 * For each it prints: how many of float32's 10 nearest chunks it also returns (did the cheaper
 * index find the same chunks?), the eval's semantic recall@10 and MRR on the expected items (does
 * that matter for the questions?), bytes a vector, the measured size of a table like vec_chunks
 * built that way, and the time a query takes.
 *
 * Try: change RESCORE_DEPTHS, or run another question file: `npm run lab:quant -- eval/questions.example.jsonl`.
 */
import Database from "better-sqlite3";
import { DB_PATH, loadVec } from "../../src/lib/db";
import { toBlob } from "../../src/lib/llm/embed";
import { loadQuestionSet, meanScores, questionVectors, scoreRanking, type Scores } from "../lib/eval-set";
import { loadLocalEnv } from "../lib/env";
import {
  buildScratchTable,
  fmtInt,
  loadChunkVectors,
  lpad,
  mb,
  mean,
  nonVectorBytes,
  pad,
  parentsOf,
  scratchKnn,
  type LabChunk,
} from "../lib/vec-lab";

loadLocalEnv();

const K = 10; // every recall here is at 10
const DEPTH = 60; // chunks per query before grouping to parents, as search.ts's DEFAULT_DEPTH
const RESCORE_DEPTHS = [40, 100, 200]; // binary candidates handed to the exact rescore

/** Per-vector max-abs scaling: the largest component becomes ±127, so all 8 bits carry signal. */
function int8Scaled(v: Float32Array): Int8Array {
  let max = 0;
  for (const x of v) max = Math.max(max, Math.abs(x));
  const scale = max > 0 ? 127 / max : 0;
  return Int8Array.from(v, (x) => Math.round(x * scale));
}

function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let d = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    d += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return d / Math.sqrt(na * nb);
}

interface Row {
  name: string;
  bytesPerVec: number;
  indexBytes: number;
  overlap: number[]; // per question: share of float32's top K this returns
  scores: Scores[]; // per question, on the expected items
  ms: number[];
}

(async () => {
  const src = new Database(DB_PATH, { readonly: true, fileMustExist: true });
  if (!loadVec(src)) process.exit(1);
  const set = loadQuestionSet(src, process.argv[2]);
  const qvec = await questionVectors(set.questions);
  const chunks = loadChunkVectors(src);
  const dims = chunks[0]?.vec.length ?? 0;
  const byId = new Map(chunks.map((c) => [c.id, c]));
  const rest = nonVectorBytes(src);
  console.log(`\nLab 05a: ${fmtInt(chunks.length)} chunk vectors × ${dims} dims (${DB_PATH}); ${set.questions.length} questions (${set.file})\n`);

  const float = buildScratchTable({ name: "float32", column: `float[${dims}] distance_metric=cosine`, blob: toBlob }, chunks);
  const int8 = buildScratchTable(
    {
      name: "int8",
      column: `int8[${dims}] distance_metric=cosine`,
      expr: "vec_int8(?)",
      blob: (v) => {
        const q = int8Scaled(v);
        return Buffer.from(q.buffer, q.byteOffset, q.byteLength);
      },
    },
    chunks
  );
  const unit = buildScratchTable(
    { name: "int8 (unit)", column: `int8[${dims}] distance_metric=cosine`, expr: "vec_quantize_int8(?, 'unit')", blob: toBlob },
    chunks
  );
  const binary = buildScratchTable({ name: "binary", column: `bit[${dims}]`, expr: "vec_quantize_binary(?)", blob: toBlob }, chunks);
  // Not a precision: vec0 preallocates 1,024 slots a block per partition. Smaller blocks waste less.
  const small = buildScratchTable(
    { name: "float32, chunk_size=256", column: `float[${dims}] distance_metric=cosine`, blob: toBlob, options: "chunk_size=256" },
    chunks
  );
  const tables: [typeof float, number][] = [
    [float, dims * 4],
    [int8, dims],
    [unit, dims],
    [binary, dims / 8],
    [small, dims * 4],
  ];

  const reference = new Map<string, Set<number>>(); // question → float32's top K chunk ids
  const measure = (name: string, bytes: number, index: number, run: (v: Float32Array) => number[]): Row => {
    const row: Row = { name, bytesPerVec: bytes, indexBytes: index, overlap: [], scores: [], ms: [] };
    for (const q of set.questions) {
      const t0 = performance.now();
      const ids = run(qvec.get(q.q)!);
      row.ms.push(performance.now() - t0);
      if (!reference.has(q.id)) reference.set(q.id, new Set(ids.slice(0, K))); // float32 runs first
      const ref = reference.get(q.id)!;
      row.overlap.push(ids.slice(0, K).filter((id) => ref.has(id)).length / K);
      row.scores.push(scoreRanking(parentsOf(ids, byId, K), q.expected, K));
    }
    return row;
  };

  const rows = tables.map(([t, bytes]) => measure(t.name, bytes, t.bytes, (v) => scratchKnn(t, v, DEPTH)));

  // Coarse binary, exact rescore: binary's speed without most of its losses. The rescore reads
  // stored vectors (float32, or int8 copies), so they are kept beside the binary index.
  const int8Of = new Map(chunks.map((c) => [c.id, int8Scaled(c.vec)]));
  const rescore = (n: number, score: (c: LabChunk, v: Float32Array, q8: Int8Array) => number) => (v: Float32Array) => {
    const q8 = int8Scaled(v);
    return scratchKnn(binary, v, n)
      .map((id) => ({ id, s: score(byId.get(id)!, v, q8) }))
      .sort((a, b) => b.s - a.s)
      .map((x) => x.id)
      .slice(0, DEPTH);
  };
  for (const n of RESCORE_DEPTHS) {
    rows.push(measure(`binary → float32 (${n})`, dims / 8 + dims * 4, binary.bytes + float.bytes, rescore(n, (c, v) => cosine(c.vec, v))));
  }
  rows.push(measure("binary → int8 (100)", dims / 8 + dims, binary.bytes + int8.bytes, rescore(100, (c, _v, q8) => cosine(int8Of.get(c.id)!, q8))));

  console.log(
    `  ${pad("precision", 24)}${lpad("bytes/vec", 10)}${lpad("same top 10", 13)}${lpad("recall@10", 11)}${lpad("MRR", 7)}${lpad("index", 10)}${lpad("DB", 10)}${lpad("ms/q", 7)}`
  );
  for (const r of rows) {
    const e = meanScores(r.scores);
    console.log(
      `  ${pad(r.name, 24)}${lpad(fmtInt(r.bytesPerVec), 10)}${lpad(mean(r.overlap).toFixed(3), 13)}${lpad(e.recallK.toFixed(2), 11)}` +
        `${lpad(e.rr.toFixed(2), 7)}${lpad(mb(r.indexBytes), 10)}${lpad(mb(rest + r.indexBytes), 10)}${lpad(mean(r.ms).toFixed(1), 7)}`
    );
  }
  console.log(`\n  same top 10  share of float32's 10 nearest chunks this precision also returns (1.000 = the same ten)`);
  console.log(`  recall@10    the eval's semantic search at this precision, on the expected items; MRR likewise`);
  console.log(`  index        measured size of a vec0 table like vec_chunks: kind partitions, 1,024-slot blocks (unless chunk_size says otherwise)`);
  console.log(`  DB           the index plus the ${mb(rest)} of everything else in star.db`);

  // Why "unit" int8 loses: how little of the int8 range these vectors use.
  const maxAbs = chunks.map((c) => c.vec.reduce((m, x) => Math.max(m, Math.abs(x)), 0)).sort((a, b) => a - b);
  const median = maxAbs[Math.floor(maxAbs.length / 2)];
  console.log(
    `\n  Range: a vector's largest |component| runs ${maxAbs[0].toFixed(3)}–${maxAbs[maxAbs.length - 1].toFixed(3)} (median ${median.toFixed(3)}).` +
      ` A fixed [-1, 1] scale\n  maps the median vector onto ±${(median * 127).toFixed(0)} of int8's ±127, about ${Math.log2(2 * median * 127 + 1).toFixed(1)} bits;` +
      ` scaling each vector to its own maximum uses all 8.`
  );
  console.log(`  Built ${tables.length} scratch tables in ${(tables.reduce((s, [t]) => s + t.buildMs, 0) / 1000).toFixed(1)} s.\n`);
  src.close();
})().catch((e) => {
  console.error(`lab:quant failed: ${(e as Error).message}`);
  process.exit(1);
});
