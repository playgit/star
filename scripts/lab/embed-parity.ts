/**
 * Lab 05c: a second runtime for the same embedding model (`npm run lab:embed-parity`). Companion to
 * docs/lab/05-eval-and-quantization.md, "A second runtime". Wanda serves qwen3-embedding-4b; LM Studio
 * on the laptop can serve the same weights as a Q8_0 GGUF (`embeddings.local` in
 * config/portfolio.json), and `npm run sync` falls back to it when Wanda is out of reach. The box
 * embeds every query with Wanda all the same, so the question is whether a vector made here can stand
 * in for Wanda's. This measures it against the Wanda vectors already in data/star.db:
 *
 *   documents  cos(local, Wanda) for the same chunk text: the distribution, per section, the worst five
 *   queries    the eval's questions, instruct-prefixed as /search sends them, against their cached Wanda
 *              vectors, and how many of the Wanda index's 10 nearest chunks a local query still finds
 *   top 10     (--all) each question's Wanda vector against an index rebuilt from local vectors: how
 *              many of the Wanda index's 10 nearest chunks it also returns (lab 05a's "same top 10"),
 *              and semantic recall@10 / MRR either way
 *   speed      what LM Studio manages per second, and what the corpus or today's pending chunks would take
 *
 * Read-only against data/star.db. The only network calls go to LM Studio, and the model must already
 * be loaded (lms load <key>), so no request of ours triggers a load. --write P (with --all) also copies
 * the DB to P and swaps every stored vector for its local twin, so that
 * `STAR_DB_PATH=P npm run eval -- --compare …` measures retrieval on an index that is 100% local: the
 * worst case of the fallback, where a real offline sync makes a few percent, until the next sync that
 * reaches Wanda re-embeds them.
 *
 * Usage: npm run lab:embed-parity [-- --sample N | --all] [--model KEY] [--write PATH]
 */
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { DB_PATH, loadVec } from "../../src/lib/db";
import { embedBatch, pool, withRetry, type Endpoint } from "../../src/lib/llm/client";
import { getLocalEmbedConfig } from "../../src/lib/llm/config";
import { queryText, toBlob, truncateAndNormalise } from "../../src/lib/llm/embed";
import { loadQuestionSet, meanScores, questionVectors, scoreRanking, type Scores } from "../lib/eval-set";
import { loadLocalEnv } from "../lib/env";
import { buildScratchTable, fmtInt, loadChunkVectors, lpad, mean, pad, parentsOf, scratchKnn, type LabChunk } from "../lib/vec-lab";

loadLocalEnv();

const K = 10;
const DEPTH = 60; // chunks per query before grouping to parents, as search.ts's DEFAULT_DEPTH
const LONGEST = 20; // always in the sample: a context or batch-size limit shows up here, not mid-sync
const MAX_BATCH_TOKENS = 40_000; // as scripts/embed.ts
/** Gate A in docs/lab/05, fixed before the first run: below this it is a different function, not rounding. */
const GATE_A_MEDIAN = 0.99;

const USAGE = "Usage: npm run lab:embed-parity [-- --sample N | --all] [--model KEY] [--write PATH]";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const opts = { sample: 300, all: false, model: "", write: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--all") opts.all = true;
    else if (a === "--sample") {
      const n = Number(argv[++i]);
      if (!Number.isSafeInteger(n) || n < 1) fail(`--sample needs a positive integer\n${USAGE}`);
      opts.sample = n;
    } else if (a === "--model") opts.model = argv[++i] ?? fail(`--model needs an LM Studio model key\n${USAGE}`);
    else if (a === "--write") opts.write = argv[++i] ?? fail(`--write needs a path\n${USAGE}`);
    else if (a === "--help" || a === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else fail(`Unknown argument "${a}"\n${USAGE}`);
  }
  if (opts.write && !opts.all) fail("--write swaps every vector, so it needs --all.");
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const local =
  getLocalEmbedConfig() ??
  fail("No embeddings.local block in config/portfolio.json: it names the LM Studio model that stands in for Wanda (docs/lab/05).");
const ep: Endpoint = { ...local.endpoint, model: opts.model || local.endpoint.model, label: "LM Studio" };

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

const norm = (v: Float32Array) => Math.sqrt(v.reduce((s, x) => s + x * x, 0));
/** Nearest-rank quantile of an ascending list. */
const quantile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
const secs = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${s.toFixed(1)}s`);

/** LM Studio's own view: /v1/models lists everything downloaded, /api/v0/models what is loaded and what kind it is. */
async function lmStudioModel(): Promise<{ state: string; type: string } | null> {
  const origin = ep.baseUrl.replace(/\/v1\/?$/, "");
  const res = await fetch(`${origin}/api/v0/models`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${origin}/api/v0/models`);
  const j = (await res.json()) as { data?: { id: string; state: string; type: string }[] };
  const m = j.data?.find((x) => x.id === ep.model);
  return m ? { state: m.state, type: m.type } : null;
}

interface ChunkInfo {
  id: number;
  section: string;
  text: string;
  token_est: number;
  project_id: number | null;
}

(async () => {
  let model: { state: string; type: string } | null;
  try {
    model = await lmStudioModel();
  } catch (e) {
    fail(`LM Studio isn't answering at ${ep.baseUrl} (${(e as Error).message}). Start it: lms server start --port 1235`);
  }
  if (!model) {
    fail(`LM Studio has no model "${ep.model}" (lms ls lists the keys). The stand-in is Qwen/Qwen3-Embedding-4B-GGUF, Q8_0.`);
  }
  if (model.type !== "embeddings") {
    fail(
      `LM Studio lists ${ep.model} as "${model.type}", not as an embedding model. A GGUF can be switched in My Models → ⚙ → ` +
        "Domain Type → Text Embedding; an MLX build can't, because LM Studio's MLX engine only runs chat models."
    );
  }
  if (model.state !== "loaded") fail(`${ep.model} is downloaded but not loaded. Load it first, so no request of ours triggers the load:\n  lms load ${ep.model} -c 8192 -y`);

  const src = new Database(DB_PATH, { readonly: true, fileMustExist: true });
  if (!loadVec(src)) process.exit(1);
  // Only vectors Wanda made are a reference. After an offline sync some stored vectors are local ones.
  const fromWanda = new Set(
    (src.prepare(`SELECT id FROM chunks WHERE embedded_at IS NOT NULL AND embed_model = ?`).all(local.standsInFor) as { id: number }[]).map(
      (r) => r.id
    )
  );
  const stored = loadChunkVectors(src).filter((c) => fromWanda.has(c.id));
  if (!stored.length) fail(`No chunk in ${DB_PATH} has a ${local.standsInFor} vector to compare with.`);
  const dims = stored[0].vec.length;
  const byId = new Map(stored.map((c) => [c.id, c]));
  const info = new Map(
    (src.prepare(`SELECT id, section, text, token_est, project_id FROM chunks WHERE embedded_at IS NOT NULL`).all() as ChunkInfo[]).map((r) => [
      r.id,
      r,
    ])
  );
  const tokens = (c: LabChunk) => info.get(c.id)!.token_est;
  const stratum = (c: LabChunk) => (c.kind === "session" ? `session ${info.get(c.id)!.section}` : `${c.kind} ${c.is_card ? "card" : "body"}`);

  // --- which chunks -----------------------------------------------------------------------------------
  // Evenly spaced by id within each stratum (deterministic: no seed to remember), plus the longest.
  const longest = [...stored].sort((a, b) => tokens(b) - tokens(a)).slice(0, LONGEST);
  let chosen = stored;
  let how = "all";
  if (!opts.all && opts.sample < stored.length) {
    const groups = new Map<string, LabChunk[]>();
    for (const c of stored) {
      const g = groups.get(stratum(c)) ?? [];
      g.push(c);
      groups.set(stratum(c), g);
    }
    const per = Math.ceil(opts.sample / groups.size);
    const picked = new Set<number>(longest.map((c) => c.id));
    for (const g of groups.values()) {
      const n = Math.min(per, g.length);
      for (let i = 0; i < n; i++) picked.add(g[Math.floor((i * g.length) / n)].id);
    }
    chosen = stored.filter((c) => picked.has(c.id));
    how = `sample: up to ${per} from each of ${groups.size} sections, plus the ${LONGEST} longest`;
  }
  const chosenTokens = chosen.reduce((s, c) => s + tokens(c), 0);
  console.log(
    `\nLab 05c: ${ep.model} @ LM Studio vs the ${local.standsInFor} vectors in ${DB_PATH}\n` +
      `  ${fmtInt(chosen.length)} of ${fmtInt(stored.length)} chunks (${how}), ~${fmtInt(chosenTokens)} est. tokens\n`
  );

  // --- embed them -------------------------------------------------------------------------------------
  const batches: LabChunk[][] = [];
  let cur: LabChunk[] = [];
  let tok = 0;
  for (const c of chosen) {
    if (cur.length && (cur.length >= local.batchSize || tok + tokens(c) > MAX_BATCH_TOKENS)) {
      batches.push(cur);
      cur = [];
      tok = 0;
    }
    cur.push(c);
    tok += tokens(c);
  }
  if (cur.length) batches.push(cur);

  const localVecs = new Map<number, Float32Array>();
  const errors = new Map<number, string>();
  const rawNorms: number[] = [];
  const keep = (id: number, v: Float32Array) => {
    if (v.length < dims) throw new Error(`${ep.model} returns ${v.length}-d vectors; the index holds ${dims}-d ones`);
    rawNorms.push(norm(v));
    localVecs.set(id, truncateAndNormalise(v, dims)); // unit length, as embed.ts stores them
  };
  const text = (c: LabChunk) => info.get(c.id)!.text;
  const started = performance.now();
  let lastLog = started;
  let done = 0;
  await pool(batches, local.concurrency, async (batch) => {
    try {
      const vs = await withRetry(() => embedBatch(ep, batch.map(text), { timeoutMs: local.timeoutMs }), { attempts: 3 });
      vs.forEach((v, i) => keep(batch[i].id, v));
    } catch {
      // One at a time, so a chunk LM Studio refuses (too long for its context?) names itself.
      for (const c of batch) {
        try {
          const [v] = await embedBatch(ep, [text(c)], { timeoutMs: local.timeoutMs });
          keep(c.id, v);
        } catch (e) {
          errors.set(c.id, (e as Error).message.slice(0, 200));
        }
      }
    }
    done += batch.length;
    if (performance.now() - lastLog > 10_000) {
      lastLog = performance.now();
      const rate = done / ((lastLog - started) / 1000);
      console.log(`  ...${fmtInt(done)}/${fmtInt(chosen.length)} chunks, ${rate.toFixed(1)}/s, eta ${secs((chosen.length - done) / rate)}`);
    }
  });
  const took = (performance.now() - started) / 1000;

  // --- documents --------------------------------------------------------------------------------------
  const cos = new Map<number, number>();
  for (const [id, v] of localVecs) cos.set(id, cosine(v, byId.get(id)!.vec));
  const all = [...cos.values()].sort((a, b) => a - b);
  const median = quantile(all, 0.5);
  console.log(`Documents: cos(local, Wanda) over ${fmtInt(all.length)} chunks`);
  console.log(
    `  min ${all[0].toFixed(4)}   p1 ${quantile(all, 0.01).toFixed(4)}   p5 ${quantile(all, 0.05).toFixed(4)}   ` +
      `median ${median.toFixed(4)}   mean ${mean(all).toFixed(4)}`
  );
  const sortedNorms = [...rawNorms].sort((a, b) => a - b);
  console.log(
    `  LM Studio's vectors arrive with ‖v‖ ${sortedNorms[0].toFixed(4)}–${sortedNorms[sortedNorms.length - 1].toFixed(4)} ` +
      `(Wanda's are unit length; both are normalised before storing)\n`
  );
  const strata = new Map<string, number[]>();
  for (const [id, c] of cos) {
    const s = strata.get(stratum(byId.get(id)!)) ?? [];
    s.push(c);
    strata.set(stratum(byId.get(id)!), s);
  }
  console.log(`  ${pad("section", 20)}${lpad("chunks", 8)}${lpad("median", 9)}${lpad("min", 9)}`);
  for (const [name, xs] of [...strata].sort(([a], [b]) => a.localeCompare(b))) {
    xs.sort((a, b) => a - b);
    console.log(`  ${pad(name, 20)}${lpad(fmtInt(xs.length), 8)}${lpad(quantile(xs, 0.5).toFixed(4), 9)}${lpad(xs[0].toFixed(4), 9)}`);
  }
  console.log(`\n  worst five:`);
  for (const [id, c] of [...cos].sort((a, b) => a[1] - b[1]).slice(0, 5)) {
    const ch = byId.get(id)!;
    console.log(`    chunk ${lpad(String(id), 6)}  ${pad(`${ch.kind}:${ch.ref_id}`, 14)} ${pad(info.get(id)!.section, 12)} ${lpad(String(tokens(ch)), 4)} tok   cos ${c.toFixed(4)}`);
  }
  if (errors.size) {
    console.log(`\n  ${errors.size} chunk(s) LM Studio would not embed:`);
    for (const [id, msg] of [...errors].slice(0, 5)) console.log(`    chunk ${id} (${tokens(byId.get(id)!)} tok): ${msg}`);
  }

  // --- speed ------------------------------------------------------------------------------------------
  const embeddedTokens = [...localVecs.keys()].reduce((s, id) => s + tokens(byId.get(id)!), 0);
  const tokRate = embeddedTokens / took;
  const corpus = src.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(token_est), 0) AS t FROM chunks`).get() as { n: number; t: number };
  const pending = src.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(token_est), 0) AS t FROM chunks WHERE embedded_at IS NULL`).get() as {
    n: number;
    t: number;
  };
  console.log(
    `\nSpeed: ${fmtInt(localVecs.size)} chunks (~${fmtInt(embeddedTokens)} est. tokens) in ${secs(took)}: ` +
      `${(localVecs.size / took).toFixed(1)} chunks/s, ~${fmtInt(Math.round(tokRate))} tokens/s ` +
      `(requests of ≤${local.batchSize}, ${local.concurrency} at a time)`
  );
  console.log(
    `  at that rate: the whole corpus (${fmtInt(corpus.n)} chunks, ~${fmtInt(corpus.t)} tokens) ≈ ${secs(corpus.t / tokRate)}; ` +
      `what is pending now (${fmtInt(pending.n)}, ~${fmtInt(pending.t)} tokens) ≈ ${secs(pending.t / tokRate)}`
  );

  // --- queries ----------------------------------------------------------------------------------------
  const set = loadQuestionSet(src);
  const wandaQ = await questionVectors(set.questions); // cached, so no Wanda call
  const qs = set.questions;
  const localQ = await withRetry(() => embedBatch(ep, qs.map((q) => queryText(q.q, local.queryInstruct)), { timeoutMs: local.timeoutMs }), {
    attempts: 3,
  });
  const qcos = qs.map((q, i) => cosine(localQ[i].subarray(0, dims), wandaQ.get(q.q)!.subarray(0, dims))).sort((a, b) => a - b);
  const wandaIndex = buildScratchTable({ name: "wanda", column: `float[${dims}] distance_metric=cosine`, blob: toBlob }, stored);
  const overlap = (a: number[], b: number[]) => a.slice(0, K).filter((id) => b.slice(0, K).includes(id)).length / K;
  const qOverlap: number[] = [];
  const wandaScores: Scores[] = [];
  const localQScores: Scores[] = [];
  const wandaTop = new Map<string, number[]>();
  qs.forEach((q, i) => {
    const w = scratchKnn(wandaIndex, wandaQ.get(q.q)!.subarray(0, dims), DEPTH);
    const l = scratchKnn(wandaIndex, truncateAndNormalise(localQ[i], dims), DEPTH);
    wandaTop.set(q.id, w);
    qOverlap.push(overlap(w, l));
    wandaScores.push(scoreRanking(parentsOf(w, byId, K), q.expected, K));
    localQScores.push(scoreRanking(parentsOf(l, byId, K), q.expected, K));
  });
  const ws = meanScores(wandaScores);
  const lqs = meanScores(localQScores);
  console.log(`\nQueries: the ${qs.length} eval questions, "Instruct: …\\nQuery: …" as /search sends them`);
  console.log(`  cos(local, Wanda): min ${qcos[0].toFixed(4)}   median ${quantile(qcos, 0.5).toFixed(4)}`);
  console.log(`  ${pad("against the Wanda index", 34)}${lpad("same top 10", 13)}${lpad("recall@10", 11)}${lpad("MRR", 7)}`);
  console.log(`  ${pad("  Wanda query (what ships)", 34)}${lpad("1.000", 13)}${lpad(ws.recallK.toFixed(2), 11)}${lpad(ws.rr.toFixed(2), 7)}`);
  console.log(`  ${pad("  local query", 34)}${lpad(mean(qOverlap).toFixed(3), 13)}${lpad(lqs.recallK.toFixed(2), 11)}${lpad(lqs.rr.toFixed(2), 7)}`);

  // --- the all-local index (--all) --------------------------------------------------------------------
  if (opts.all) {
    const both = stored.filter((c) => localVecs.has(c.id));
    const wandaSame = both.length === stored.length ? wandaIndex : buildScratchTable({ name: "wanda", column: `float[${dims}] distance_metric=cosine`, blob: toBlob }, both);
    const localIndex = buildScratchTable(
      { name: "local", column: `float[${dims}] distance_metric=cosine`, blob: toBlob, vecOf: (c) => localVecs.get(c.id)! },
      both
    );
    const dOverlap: number[] = [];
    const localDScores: Scores[] = [];
    const sameScores: Scores[] = [];
    for (const q of qs) {
      const v = wandaQ.get(q.q)!.subarray(0, dims);
      const w = wandaSame === wandaIndex ? wandaTop.get(q.id)! : scratchKnn(wandaSame, v, DEPTH);
      const l = scratchKnn(localIndex, v, DEPTH);
      dOverlap.push(overlap(w, l));
      sameScores.push(scoreRanking(parentsOf(w, byId, K), q.expected, K));
      localDScores.push(scoreRanking(parentsOf(l, byId, K), q.expected, K));
    }
    const ss = meanScores(sameScores);
    const lds = meanScores(localDScores);
    console.log(`\nThe all-local index: every stored vector swapped for its local twin, queried with Wanda's question vectors (the box's case)`);
    console.log(`  ${pad("", 34)}${lpad("same top 10", 13)}${lpad("recall@10", 11)}${lpad("MRR", 7)}`);
    console.log(`  ${pad("  Wanda index", 34)}${lpad("1.000", 13)}${lpad(ss.recallK.toFixed(2), 11)}${lpad(ss.rr.toFixed(2), 7)}`);
    console.log(`  ${pad("  local index", 34)}${lpad(mean(dOverlap).toFixed(3), 13)}${lpad(lds.recallK.toFixed(2), 11)}${lpad(lds.rr.toFixed(2), 7)}`);
    console.log(`  (semantic only; the gate is the eval's paired intervals on this index: --write, then npm run eval -- --compare)`);
  }

  // --- gate A -----------------------------------------------------------------------------------------
  const longFailed = longest.filter((c) => errors.has(c.id));
  const passA = median >= GATE_A_MEDIAN && longFailed.length === 0;
  console.log(
    `\nGate A (docs/lab/05): ${passA ? "PASS" : "FAIL"} - median cos ${median.toFixed(4)} ${median >= GATE_A_MEDIAN ? "≥" : "<"} ${GATE_A_MEDIAN}; ` +
      `${longFailed.length ? `${longFailed.length} of the ${LONGEST} longest chunks failed` : `the ${LONGEST} longest (up to ${tokens(longest[0])} est. tokens) all embedded`}`
  );

  // --- the swap (--write) -----------------------------------------------------------------------------
  if (opts.write) {
    const dest = path.resolve(opts.write);
    if (dest === path.resolve(DB_PATH)) fail("--write must not be the DB it reads: pick a scratch path.");
    if (fs.existsSync(dest)) fail(`${dest} exists: delete it or pick another path.`);
    await src.backup(dest);
    const out = new Database(dest);
    if (!loadVec(out)) fail("sqlite-vec did not load for the copy.");
    const del = out.prepare(`DELETE FROM vec_chunks WHERE chunk_id = ?`);
    const ins = out.prepare(
      `INSERT INTO vec_chunks(chunk_id, embedding, kind, project_id, is_card, ref_id, section) VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const tag = out.prepare(`UPDATE chunks SET embed_model = ? WHERE id = ?`);
    const provenance = `local:${ep.model}`;
    out.transaction(() => {
      for (const [id, v] of localVecs) {
        const c = byId.get(id)!;
        const i = info.get(id)!;
        // vec0 wants BigInt integers and no NULL metadata (project_id 0 = no project), as embed.ts's putVector
        del.run(BigInt(id));
        ins.run(BigInt(id), toBlob(v), c.kind, BigInt(i.project_id ?? 0), BigInt(c.is_card), BigInt(c.ref_id), i.section);
        tag.run(provenance, id);
      }
      out
        .prepare(`INSERT INTO meta(key, value) VALUES ('embed_model', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
        .run(`${provenance} (swap)`);
    })();
    out.close();
    console.log(
      `\nWrote ${dest}: ${fmtInt(localVecs.size)} of ${fmtInt(stored.length)} vectors swapped for local ones. Measure it with:\n` +
        `  STAR_DB_PATH=${dest} npm run eval -- --label local-embed-swap --compare eval/results/<the Wanda run>.json`
    );
  }
  console.log();
  src.close();
})().catch((e) => {
  console.error(`lab:embed-parity failed: ${(e as Error).message}`);
  process.exit(1);
});
