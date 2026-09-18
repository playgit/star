/**
 * Lab 01: cosine similarity by hand (`npm run lab:cosine`). Companion to
 * docs/lab/01-embeddings-and-chunking.md.
 *
 * Embeds six short sentences through the configured embedding endpoint (Wanda's
 * qwen3-embedding-4b by default) and prints:
 *   1. each vector's width and length ‖v‖ (the model returns unit vectors);
 *   2. the 6×6 cosine-similarity matrix, computed by hand (a plain dot product, since the
 *      vectors are unit length) and again with sqlite-vec's vec_distance_cosine;
 *   3. one query embedded raw and with the instruct prefix, and how the ranking moves.
 * It exits non-zero if a check fails, so it doubles as the 10-second Wanda smoke test
 * (key, internal CA, model name).
 *
 * Try: edit SENTENCES or QUERY and re-run, or `EMBED_DIMS=256 npm run lab:cosine`
 * to watch a Matryoshka truncation keep (most of) the structure.
 */
import Database from "better-sqlite3";
import { loadLocalEnv } from "../lib/env";
import { loadVec } from "../../src/lib/db";
import { DEFAULT_EMBED_DIMS, getEmbedConfig } from "../../src/lib/llm/config";
import { embedDocuments, embedQuery, toBlob } from "../../src/lib/llm/embed";

loadLocalEnv();

const SENTENCES: [label: string, text: string][] = [
  ["A1", "Store the session summaries in SQLite with a full-text index."],
  ["A2", "Keep the session summaries in a SQLite database with full-text search."], // near-duplicate of A1
  ["B1", "Speaker diarization labels who spoke when in a meeting recording."],
  ["B2", "The transcription pipeline tags each voice in the call audio."], // same topic as B1, few shared words
  ["C1", "Proof the sourdough overnight in a cool kitchen."], // unrelated
  ["C2", "The cyclists climbed the final mountain pass in the rain."], // unrelated
];
const QUERY = "how did I work out which person was talking in a meeting?";
const RELEVANT = ["B1", "B2"]; // the sentences that answer QUERY (update both together)

const LABELS = SENTENCES.map(([label]) => label);
const n = SENTENCES.length;

const dot = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
const norm = (v: Float32Array) => Math.sqrt(dot(v, v));

function printMatrix(title: string, cell: (i: number, j: number) => number) {
  console.log(title);
  console.log("    " + LABELS.map((l) => l.padStart(7)).join(""));
  for (let i = 0; i < n; i++) {
    console.log(LABELS[i].padEnd(4) + LABELS.map((_, j) => cell(i, j).toFixed(3).padStart(7)).join(""));
  }
  console.log();
}

let failed = false;
function check(ok: boolean, message: string) {
  console.log(`${ok ? "✓" : "✗"} ${message}`);
  if (!ok) failed = true;
}

(async () => {
  const cfg = getEmbedConfig();
  const host = new URL(cfg.endpoint.baseUrl).host;
  if (!cfg.endpoint.apiKey) console.warn("(no API key found: set COPILOT_API_KEY in .env.local)");

  const t0 = Date.now();
  const vectors = await embedDocuments(SENTENCES.map(([, text]) => text));
  console.log(`\nModel ${cfg.endpoint.model} @ ${host}: ${n} sentences in ${Date.now() - t0} ms\n`);
  SENTENCES.forEach(([label, text]) => console.log(`  ${label}  ${text}`));
  console.log();

  // 1. Shape: width and length.
  const dims = vectors[0].length;
  const norms = vectors.map(norm);
  const truncated = cfg.dims < DEFAULT_EMBED_DIMS ? ` (Matryoshka-truncated from ${DEFAULT_EMBED_DIMS})` : "";
  console.log(`Vectors: ${dims} dims${truncated}; ‖v‖ from ${Math.min(...norms).toFixed(6)} to ${Math.max(...norms).toFixed(6)}`);
  console.log(`  first 6 components of A1: [${[...vectors[0].slice(0, 6)].map((x) => x.toFixed(4)).join(", ")}, …]\n`);

  // 2. Cosine similarity two ways.
  const byHand = vectors.map((a) => vectors.map((b) => dot(a, b)));
  printMatrix("Cosine similarity by hand (dot product of unit vectors):", (i, j) => byHand[i][j]);

  const scratch = new Database(":memory:");
  if (!loadVec(scratch)) {
    console.error("sqlite-vec did not load, so the vec_distance_cosine half can't run");
    process.exit(1);
  }
  const distance = scratch.prepare("SELECT vec_distance_cosine(?, ?) AS d");
  const viaVec = vectors.map((a) => vectors.map((b) => (distance.get(toBlob(a), toBlob(b)) as { d: number }).d));
  printMatrix("Cosine similarity via sqlite-vec (1 − vec_distance_cosine):", (i, j) => 1 - viaVec[i][j]);

  let maxDiff = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) maxDiff = Math.max(maxDiff, Math.abs(1 - byHand[i][j] - viaVec[i][j]));

  // Which off-diagonal pair is closest?
  let best = { i: 0, j: 1, s: -Infinity };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (byHand[i][j] > best.s) best = { i, j, s: byHand[i][j] };

  // 3. One query, embedded two ways.
  const [rawQuery] = await embedDocuments([QUERY]); // as if it were a document
  const instructQuery = await embedQuery(QUERY); // `Instruct: …\nQuery: …`, the way search will do it
  const rank = (q: Float32Array) =>
    SENTENCES.map(([label], i) => ({ label, score: dot(q, vectors[i]) })).sort((a, b) => b.score - a.score);
  const raw = rank(rawQuery);
  const instruct = rank(instructQuery);
  console.log(`Query: "${QUERY}"`);
  console.log(`  rank   raw (embedded like a document)   with the instruct prefix`);
  for (let r = 0; r < n; r++) {
    const left = `${raw[r].label} ${raw[r].score.toFixed(3)}`;
    const right = `${instruct[r].label} ${instruct[r].score.toFixed(3)}`;
    console.log(`  ${String(r + 1).padEnd(6)} ${left.padEnd(32)} ${right}`);
  }
  // What retrieval cares about is separation: how far the weakest relevant hit clears the
  // strongest irrelevant one. A negative margin means an irrelevant sentence outranks a relevant one.
  const margin = (list: { label: string; score: number }[]) => {
    const worstRelevant = Math.min(...list.filter((h) => RELEVANT.includes(h.label)).map((h) => h.score));
    const bestIrrelevant = Math.max(...list.filter((h) => !RELEVANT.includes(h.label)).map((h) => h.score));
    return (worstRelevant - bestIrrelevant).toFixed(3);
  };
  console.log(`  margin (weakest relevant ${RELEVANT.join("/")} − strongest irrelevant): raw ${margin(raw)}, instruct ${margin(instruct)}`);
  console.log(`  raw query vs instruct query cosine: ${dot(rawQuery, instructQuery).toFixed(3)}\n`);

  check(dims === cfg.dims, `width ${dims} = configured ${cfg.dims}`);
  check(norms.every((x) => Math.abs(x - 1) < 1e-3), "every vector is unit length (‖v‖ ≈ 1)");
  check(maxDiff < 1e-5, `by hand vs vec_distance_cosine: max difference ${maxDiff.toExponential(1)} (< 1e-5)`);
  check(
    LABELS[best.i] === "A1" && LABELS[best.j] === "A2",
    `closest pair is ${LABELS[best.i]}–${LABELS[best.j]} (${best.s.toFixed(3)}), the near-duplicates`
  );
  if (failed) process.exitCode = 1;
})().catch((e) => {
  console.error(`lab:cosine failed: ${(e as Error).message}`);
  console.error("Is Wanda reachable (VPN) and COPILOT_API_KEY set in .env.local?");
  process.exit(1);
});
