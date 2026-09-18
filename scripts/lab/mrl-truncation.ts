/**
 * Lab 05b: Matryoshka truncation (`npm run lab:mrl`). Companion to
 * docs/lab/05-eval-and-quantization.md. Read-only, like lab:quant: scratch in-memory vec0 tables,
 * and no network call once the eval's question vectors are cached.
 *
 * qwen3-embedding-4b is trained so that the first w components of a vector are themselves an
 * embedding. For each width this keeps the first w of every chunk and question vector and rescales
 * them to unit length (truncateAndNormalise, which is what EMBED_DIMS does), then prints:
 *   same top 10   how many of the full-width 10 nearest chunks the narrower index also returns
 *   recall@10     the eval's semantic search at that width, on the expected items (MRR likewise)
 *   Δcos          how much a question's similarity to its full-width top 10 moves on average: scores
 *                 shift with width, so a similarity threshold tuned at one width doesn't carry over
 *   similar       for a sample of session cards, the share of their 6 nearest cards (the Similar
 *                 block on a session page) that stay the same, and the median similarity of the nearest
 *   index, DB     the measured size of a table like vec_chunks at that width, and the DB it implies
 *   ms/q          the KNN's time per query
 *
 * Try: add 64 to WIDTHS and see where it breaks, or run another question file:
 * `npm run lab:mrl -- eval/questions.example.jsonl`.
 */
import Database from "better-sqlite3";
import { DB_PATH, loadVec } from "../../src/lib/db";
import { toBlob, truncateAndNormalise } from "../../src/lib/llm/embed";
import { loadQuestionSet, meanScores, questionVectors, scoreRanking, type Scores } from "../lib/eval-set";
import { loadLocalEnv } from "../lib/env";
import {
  buildScratchTable,
  dot,
  fmtInt,
  loadChunkVectors,
  lpad,
  mb,
  mean,
  nonVectorBytes,
  pad,
  parentsOf,
  scratchKnn,
} from "../lib/vec-lab";

loadLocalEnv();

const WIDTHS = [2560, 1024, 512, 256, 128];
const K = 10;
const DEPTH = 60; // chunks per query before grouping to parents, as search.ts's DEFAULT_DEPTH
const SIMILAR = 6; // the Similar block's size
const SAMPLE = 200; // session cards sampled for the similar-items check

(async () => {
  const src = new Database(DB_PATH, { readonly: true, fileMustExist: true });
  if (!loadVec(src)) process.exit(1);
  const set = loadQuestionSet(src, process.argv[2]);
  const qvec = await questionVectors(set.questions);
  const chunks = loadChunkVectors(src);
  const full = chunks[0]?.vec.length ?? 0;
  const byId = new Map(chunks.map((c) => [c.id, c]));
  const rest = nonVectorBytes(src);
  src.close();
  const cards = chunks.filter((c) => c.kind === "session" && c.is_card);
  const step = Math.max(1, Math.floor(cards.length / SAMPLE));
  const sample = cards.filter((_, i) => i % step === 0).slice(0, SAMPLE); // every nth card: the same sample every run
  console.log(
    `\nLab 05b: ${fmtInt(chunks.length)} chunk vectors, native width ${full} (${DB_PATH}); ${set.questions.length} questions (${set.file}); ${sample.length} session cards for the similar check\n`
  );
  console.log(
    `  ${pad("width", 7)}${lpad("bytes/vec", 10)}${lpad("same top 10", 13)}${lpad("recall@10", 11)}${lpad("MRR", 7)}${lpad("Δcos", 8)}` +
      `${lpad("similar", 10)}${lpad("nn cos", 8)}${lpad("index", 10)}${lpad("DB", 10)}${lpad("ms/q", 7)}`
  );

  const refTop = new Map<string, number[]>(); // question → full-width top K chunk ids
  const refSimilar = new Map<number, Set<number>>(); // sampled card → its full-width nearest cards
  for (const w of WIDTHS.filter((x) => x <= full)) {
    const cut = (v: Float32Array) => (w === full ? v : truncateAndNormalise(v, w));
    const vecs = new Map(chunks.map((c) => [c.id, cut(c.vec)]));
    const table = buildScratchTable(
      { name: String(w), column: `float[${w}] distance_metric=cosine`, blob: toBlob, vecOf: (c) => vecs.get(c.id)! },
      chunks
    );

    const overlap: number[] = [];
    const scores: Scores[] = [];
    const drift: number[] = [];
    const ms: number[] = [];
    for (const q of set.questions) {
      const qFull = qvec.get(q.q)!;
      const qw = cut(qFull);
      const t0 = performance.now();
      const ids = scratchKnn(table, qw, DEPTH);
      ms.push(performance.now() - t0);
      if (w === full) refTop.set(q.id, ids.slice(0, K));
      const ref = refTop.get(q.id)!;
      overlap.push(ids.slice(0, K).filter((id) => ref.includes(id)).length / K);
      scores.push(scoreRanking(parentsOf(ids, byId, K), q.expected, K));
      for (const id of ref) drift.push(dot(qw, vecs.get(id)!) - dot(qFull, byId.get(id)!.vec));
    }

    const kept: number[] = [];
    const nearest: number[] = [];
    for (const c of sample) {
      const ids = scratchKnn(table, vecs.get(c.id)!, SIMILAR + 1, "AND kind = 'session' AND is_card = 1")
        .filter((id) => id !== c.id)
        .slice(0, SIMILAR);
      if (w === full) refSimilar.set(c.id, new Set(ids));
      const ref = refSimilar.get(c.id)!;
      kept.push(ids.filter((id) => ref.has(id)).length / SIMILAR);
      if (ids.length) nearest.push(dot(vecs.get(c.id)!, vecs.get(ids[0])!));
    }
    nearest.sort((a, b) => a - b);
    table.db.close();

    const e = meanScores(scores);
    const d = mean(drift);
    console.log(
      `  ${pad(String(w), 7)}${lpad(fmtInt(w * 4), 10)}${lpad(mean(overlap).toFixed(3), 13)}${lpad(e.recallK.toFixed(2), 11)}${lpad(e.rr.toFixed(2), 7)}` +
        `${lpad(`${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(3)}`, 8)}${lpad(mean(kept).toFixed(2), 10)}${lpad(nearest[Math.floor(nearest.length / 2)].toFixed(2), 8)}` +
        `${lpad(mb(table.bytes), 10)}${lpad(mb(rest + table.bytes), 10)}${lpad(mean(ms).toFixed(1), 7)}`
    );
  }
  console.log(`\n  same top 10  share of the full-width 10 nearest chunks the truncated index also returns`);
  console.log(`  Δcos         mean change in a question's similarity to its full-width top 10 (positive: scores inflate)`);
  console.log(`  similar      share of each sampled card's ${SIMILAR} nearest session cards that are still there; nn cos: median similarity of the nearest`);
  console.log(`  index, DB    measured vec0 table (kind partitions, 1,024-slot blocks); DB adds the ${mb(rest)} of everything else\n`);
})().catch((e) => {
  console.error(`lab:mrl failed: ${(e as Error).message}`);
  process.exit(1);
});
