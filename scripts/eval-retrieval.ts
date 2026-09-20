/**
 * Retrieval eval (`npm run eval`): every question in eval/questions.jsonl through four search
 * systems, each scored on the items the question expects. Companion to
 * docs/lab/05-eval-and-quantization.md.
 *
 *   keyword-doc    the old search: FTS5 over whole sessions (searchSessions), sessions only
 *   keyword-chunk  BM25 over chunks: search() in keyword mode
 *   semantic       nearest chunk vectors: search() in semantic mode
 *   hybrid         both, fused with RRF: search() in hybrid mode, what /search and the copilot run
 *   hybrid+graph   hybrid's ranked items, item-level RRF'd with a graph list: the entities mentioned
 *                  by hybrid's top sessions, 1-hop expanded, and the sessions that mention each
 *                  neighbour (docs/lab/08-graphrag.md documents the approach and the delta)
 *
 * Metrics over each system's top k parents: hit@5 and hit@k (is any expected item there?),
 * recall@5 and recall@k (what share of the expected items is?), MRR (the mean of 1 / the rank of
 * the first expected item, 0 when there is none). Two scopes:
 *   all       every kind, scored on every expected item. keyword-doc can only return sessions, so
 *             it can never score a project or knowledge doc here.
 *   sessions  every system searches sessions only, scored on the expected sessions: the fair
 *             comparison with keyword-doc.
 * A `similar` sub-eval asks whether each expected session's nearest neighbours (similarItems,
 * card or centroid strategy) include the question's other expected sessions.
 *
 * Question vectors are cached in eval/.cache/embeddings.json (gitignored), so only the first run
 * needs Wanda. Tuning fusion afterwards (--rrf-k, --weights, --depth) runs offline in seconds.
 * STAR_DB_PATH points the eval at a scratch copy of the DB, for example one re-embedded with
 * EMBED_SECTIONS or narrowed with EMBED_DIMS + `embed --rebuild` (the note shows how).
 *
 * Usage: npm run eval [-- --systems keyword-doc,keyword-chunk,semantic,hybrid] [--k 10] [--rrf-k 10]
 *                        [--weights 1,3] [--depth 60] [--strategy card|centroid] [--label name]
 *                        [--compare eval/results/<file>.json] [--questions file] [--only q01,q02]
 *                        [--no-save] [--verbose]
 * Writes eval/results/<date>[-label].json with every question's ranked lists and scores.
 */
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { loadLocalEnv } from "./lib/env";
import {
  itemKey,
  loadQuestionSet,
  meanScores,
  questionVectors,
  QUESTIONS_FILE,
  scoreRanking,
  vecTableDims,
  type EvalQuestion,
  type ItemKey,
  type Scores,
} from "./lib/eval-set";
import { getDb, hasVecIndex, vecAvailable } from "../src/lib/db";
import { searchSessions } from "../src/lib/queries";
import { DEFAULT_DEPTH, DEFAULT_WEIGHTS, RRF_K, search, similarItems, type SearchMode, type UnifiedHit } from "../src/lib/search";
import { SESSION_SECTIONS } from "../src/lib/chunking";
import { getEmbedConfig } from "../src/lib/llm/config";
import { truncateAndNormalise } from "../src/lib/llm/embed";
import { getEntitiesForSessions, getEntityTimeline, getNeighbours } from "../src/lib/kg/queries";
import type { GraphNode } from "../src/lib/kg/types";

loadLocalEnv();

const SYSTEMS = ["keyword-doc", "keyword-chunk", "semantic", "hybrid", "hybrid+graph"] as const;
type System = (typeof SYSTEMS)[number];
const SCOPES = ["all", "sessions"] as const;
type Scope = (typeof SCOPES)[number];
const STRATEGIES = ["card", "centroid"] as const;
type Strategy = (typeof STRATEGIES)[number];

const USAGE = `Usage: npm run eval [-- --systems ${SYSTEMS.join(",")}] [--k 10] [--rrf-k ${RRF_K}] [--weights ${DEFAULT_WEIGHTS.bm25},${DEFAULT_WEIGHTS.vec}]
                       [--depth 60] [--strategy card|centroid] [--label name] [--compare eval/results/<file>.json]
                       [--questions ${QUESTIONS_FILE}] [--only q01,q02] [--no-save] [--verbose]`;

function fail(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const opts = {
    systems: [...SYSTEMS] as System[],
    k: 10,
    rrfK: RRF_K,
    // the app's shipped defaults, so a plain `npm run eval` measures what /search and the copilot run
    weights: [DEFAULT_WEIGHTS.bm25, DEFAULT_WEIGHTS.vec] as [number, number],
    depth: DEFAULT_DEPTH,
    strategies: [...STRATEGIES] as Strategy[],
    label: "",
    compare: undefined as string | undefined,
    questions: QUESTIONS_FILE,
    only: undefined as string[] | undefined,
    save: true,
    verbose: false,
  };
  const int = (flag: string, v: string | undefined) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < 1) fail(`${flag} needs a positive integer, got "${v ?? ""}"`);
    return n;
  };
  const list = (v: string | undefined) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--systems") {
      const names = list(argv[++i]);
      const bad = names.filter((n) => !(SYSTEMS as readonly string[]).includes(n));
      if (!names.length || bad.length) fail(`--systems takes a comma list of ${SYSTEMS.join(", ")}${bad.length ? ` (not ${bad.join(", ")})` : ""}`);
      opts.systems = SYSTEMS.filter((s) => names.includes(s));
    } else if (a === "--k") opts.k = int(a, argv[++i]);
    else if (a === "--rrf-k") {
      const v = argv[++i];
      opts.rrfK = Number(v);
      if (v === undefined || v === "" || !Number.isFinite(opts.rrfK) || opts.rrfK < 0) fail(`--rrf-k needs a number ≥ 0, got "${v ?? ""}"`);
    } else if (a === "--weights") {
      const w = list(argv[++i]).map(Number);
      if (w.length !== 2 || w.some((x) => !Number.isFinite(x) || x < 0)) fail("--weights takes two numbers ≥ 0: bm25,vec (e.g. 2,1)");
      opts.weights = [w[0], w[1]];
    } else if (a === "--depth") opts.depth = int(a, argv[++i]);
    else if (a === "--strategy") {
      const s = argv[++i];
      if (!(STRATEGIES as readonly string[]).includes(s)) fail(`--strategy must be one of ${STRATEGIES.join(", ")}`);
      opts.strategies = [s as Strategy];
    } else if (a === "--label") {
      opts.label = (argv[++i] ?? "").trim();
      if (!/^[\w.-]+$/.test(opts.label)) fail("--label takes letters, digits, '.', '-' or '_'");
    } else if (a === "--compare") opts.compare = argv[++i] || fail("--compare needs a results file");
    else if (a === "--questions") opts.questions = argv[++i] || fail("--questions needs a file");
    else if (a === "--only") opts.only = list(argv[++i]);
    else if (a === "--no-save") opts.save = false;
    else if (a === "--verbose") opts.verbose = true;
    else if (a === "--help" || a === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else fail(`Unknown argument "${a}"`);
  }
  if (opts.k < 5) fail("--k must be at least 5 (the table reports @5 and @k)");
  return opts;
}

// --- results file shape ----------------------------------------------------------------------------

interface Ranked extends Scores {
  top: ItemKey[];
  ms: number;
}
interface Summary extends Scores {
  n: number;
  ms: number; // mean per query
}
interface SimilarSummary {
  pairs: number; // (question, expected session) pairs with at least one sibling
  sibling_recall: number; // share of the siblings found in the top k
  sibling_hit: number; // share of pairs that found at least one sibling
}
interface Interval {
  diff: number; // mean paired difference (hybrid − the other system)
  lo: number; // 95% bootstrap interval
  hi: number;
}
interface Paired {
  vs: System;
  recallK: Interval;
  rr: Interval;
  higher: number; // questions where hybrid ranks the first expected item higher
  lower: number;
  same: number;
}
interface Results {
  meta: {
    date: string;
    label: string;
    commit: string | null;
    questions: { file: string; sha: string; status: string; n: number };
    params: { k: number; rrf_k: number; weights: [number, number]; depth: number; systems: System[] };
    index: { db: string; chunks: number; vectors: number; model: string | null; dims: number | null; sections: string | null };
  };
  summary: Record<Scope, Partial<Record<System, Summary>>>;
  by_tag: Record<string, { n: number } & Partial<Record<System, Scores>>>;
  paired: Paired[];
  similar: Partial<Record<Strategy, SimilarSummary>>;
  questions: {
    id: string;
    q: string;
    tags: string[];
    expected: ItemKey[];
    runs: Record<Scope, Partial<Record<System, Ranked>>>;
  }[];
}

// --- formatting ----------------------------------------------------------------------------------------

const f2 = (n: number) => n.toFixed(2);
const signed = (d: number) => (Math.abs(d) < 0.005 ? "   ·" : `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(2)}`);
const bound = (d: number) => `${d < -0.005 ? "−" : "+"}${Math.abs(d).toFixed(2)}`;
const iv = (x: Interval) => `${signed(x.diff).trim()} [${bound(x.lo)}, ${bound(x.hi)}]`;
const pad = (s: string, w: number) => (s.length >= w ? s : s + " ".repeat(w - s.length));
const lpad = (s: string, w: number) => (s.length >= w ? s : " ".repeat(w - s.length) + s);
const COLS: [keyof Scores | "ms", string][] = [
  ["hit5", "hit@5"],
  ["hitK", "hit@k"],
  ["recall5", "recall@5"],
  ["recallK", "recall@k"],
  ["rr", "MRR"],
];

function summaryTable(rows: Partial<Record<System, Summary>>, k: number) {
  const head = COLS.map(([, h]) => lpad(h.replace("@k", `@${k}`), 10)).join("") + lpad("ms/q", 8);
  console.log(`  ${pad("system", 15)}${head}`);
  for (const s of SYSTEMS) {
    const r = rows[s];
    if (!r) continue;
    console.log(`  ${pad(s, 15)}${COLS.map(([m]) => lpad(f2(r[m as keyof Scores]), 10)).join("")}${lpad(r.ms.toFixed(1), 8)}`);
  }
}

/** mulberry32: a tiny seeded PRNG, so the bootstrap intervals come out the same on every run. */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The mean of per-question differences and a 95% bootstrap interval for it: resample the
 * questions with replacement, recompute the mean, and take the middle 95% of 2,000 such means.
 * An interval that straddles 0 means this question set can't tell the two systems apart.
 */
function bootstrap(diffs: number[], resamples = 2000, seed = 42): Interval {
  const rand = mulberry32(seed);
  const n = diffs.length;
  const means: number[] = [];
  for (let r = 0; r < resamples; r++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += diffs[Math.floor(rand() * n)];
    means.push(sum / n);
  }
  means.sort((a, b) => a - b);
  return { diff: diffs.reduce((a, b) => a + b, 0) / n, lo: means[Math.floor(0.025 * resamples)], hi: means[Math.ceil(0.975 * resamples) - 1] };
}

// --- hybrid+graph: hybrid's ranked items, item-level RRF'd with a graph-expanded candidate list ---

/** How many of hybrid's top session hits seed the entity expansion. */
const GRAPH_SEED_SESSIONS = 5;
/** How many of those sessions' most-mentioned entities to expand. */
const GRAPH_TOP_ENTITIES = 8;
/** Top edges per entity (matches buildGraphContext's budget). */
const GRAPH_NEIGHBOURS_PER_ENTITY = 3;
/** Sessions pulled in per neighbour entity, most recent first. */
const GRAPH_SESSIONS_PER_NEIGHBOUR = 5;

/**
 * From hybrid's top session hits: the entities they mention (ranked by how many of those
 * sessions mention them), each 1-hop expanded, then every session that mentions a neighbour —
 * a candidate list ranked by first encounter (entity mention count, then neighbour edge weight).
 * Same construction as src/lib/kg/graphrag.ts's buildGraphContext, but yielding session ids
 * instead of a context string. Returns [] when the sessions mention nothing in the graph.
 */
function graphExpand(hits: UnifiedHit[]): ItemKey[] {
  const seedIds = hits
    .filter((h) => h.kind === "session")
    .slice(0, GRAPH_SEED_SESSIONS)
    .map((h) => h.id);
  if (!seedIds.length) return [];

  const bySession = getEntitiesForSessions(seedIds);
  const mentionedBy = new Map<number, { node: GraphNode; n: number }>();
  for (const nodes of bySession.values()) {
    for (const node of nodes) {
      const cur = mentionedBy.get(node.id);
      if (cur) cur.n++;
      else mentionedBy.set(node.id, { node, n: 1 });
    }
  }
  const topEntities = [...mentionedBy.values()]
    .sort((a, b) => b.n - a.n || b.node.mentionCount - a.node.mentionCount)
    .slice(0, GRAPH_TOP_ENTITIES)
    .map((e) => e.node);

  const seen = new Set<ItemKey>();
  const ranked: ItemKey[] = [];
  for (const entity of topEntities) {
    for (const { node } of getNeighbours(entity.id, 1, { limit: GRAPH_NEIGHBOURS_PER_ENTITY })) {
      for (const t of getEntityTimeline(node.id, GRAPH_SESSIONS_PER_NEIGHBOUR)) {
        const key = itemKey("session", t.sessionId);
        if (seen.has(key)) continue;
        seen.add(key);
        ranked.push(key);
      }
    }
  }
  return ranked;
}

/** Item-level RRF (same formula as rrfFuse, over item keys instead of chunk ids). */
function fuseItemLists(lists: ItemKey[][], k: number, limit: number): ItemKey[] {
  const score = new Map<ItemKey, number>();
  for (const list of lists) {
    list.forEach((key, i) => score.set(key, (score.get(key) ?? 0) + 1 / (k + i + 1)));
  }
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key]) => key);
}

const shortName: Record<System, string> = {
  "keyword-doc": "kw-doc",
  "keyword-chunk": "kw-chunk",
  semantic: "semantic",
  hybrid: "hybrid",
  "hybrid+graph": "hyb+graph",
};

// --- main ----------------------------------------------------------------------------------------------

(async () => {
  const opts = parseArgs(process.argv.slice(2));
  const db = getDb();
  const set = loadQuestionSet(db, opts.questions);
  for (const w of set.warnings) console.warn(`  ! ${w}`);
  let questions = set.questions;
  if (opts.only) {
    const unknown = opts.only.filter((id) => !questions.some((q) => q.id === id));
    if (unknown.length) fail(`--only: no question ${unknown.join(", ")}`);
    questions = questions.filter((q) => opts.only!.includes(q.id));
  }
  if (!questions.length) fail(`No usable questions in ${opts.questions}.`);

  // Query vectors: cached at the model's native width, cut to the width of the index being searched.
  const needsVectors =
    opts.systems.includes("semantic") || opts.systems.includes("hybrid") || opts.systems.includes("hybrid+graph");
  const dims = vecTableDims(db);
  const vectors = new Map<string, Float32Array>();
  if (needsVectors) {
    if (!vecAvailable() || !hasVecIndex() || dims === null) {
      fail("This DB has no vector index (or sqlite-vec didn't load). Run npm run embed, or keep to --systems keyword-doc,keyword-chunk.");
    }
    let native: Map<string, Float32Array>;
    try {
      native = await questionVectors(questions);
    } catch (e) {
      fail((e as Error).message);
    }
    for (const [q, v] of native) vectors.set(q, v.length > dims ? truncateAndNormalise(v, dims) : v);
    const cfgDims = getEmbedConfig().dims;
    if (cfgDims !== dims) console.warn(`  ! vec_chunks is ${dims}-d but EMBED_DIMS/config says ${cfgDims}: questions are cut to ${dims} to match the index.`);
  }

  const meta = (key: string) => (db.prepare(`SELECT value FROM meta WHERE key = ?`).get(key) as { value: string } | undefined)?.value ?? null;
  const count = (sql: string) => {
    try {
      return (db.prepare(sql).get() as { n: number }).n;
    } catch {
      return 0;
    }
  };
  // What the index really holds, rather than what a setting says it should.
  const indexedSections = () => {
    const present = new Set(
      (db.prepare(`SELECT DISTINCT section FROM chunks WHERE kind = 'session'`).all() as { section: string }[]).map((r) => r.section)
    );
    return SESSION_SECTIONS.filter((x) => present.has(x)).join(",") || null;
  };
  const index = {
    db: process.env.STAR_DB_PATH ?? "data/star.db",
    chunks: count(`SELECT COUNT(*) AS n FROM chunks`),
    vectors: count(`SELECT COUNT(*) AS n FROM vec_chunks`),
    model: meta("embed_model"),
    dims,
    sections: indexedSections(),
  };
  const fmtInt = (n: number) => n.toLocaleString("en-GB");
  const w = opts.weights;
  console.log(
    `\nEval · ${questions.length} questions (${opts.questions}, ${set.status}, sha ${set.sha}) · k = ${opts.k} · rrf-k ${opts.rrfK} · weights ${w[0]},${w[1]} · depth ${opts.depth}`
  );
  console.log(
    `Index: ${index.db} · ${fmtInt(index.chunks)} chunks, ${fmtInt(index.vectors)} vectors · ${index.model ?? "no model"} · ${index.dims ?? "—"} dims · sections ${index.sections ?? "(all)"}\n`
  );

  // 1. Every question × scope × system → top k.
  async function run(system: System, q: EvalQuestion, scope: Scope): Promise<{ top: ItemKey[]; ms: number }> {
    const t0 = performance.now();
    if (system === "keyword-doc") {
      const top = searchSessions(q.q, { limit: opts.k }).map((s) => itemKey("session", s.id));
      return { top, ms: performance.now() - t0 };
    }
    if (system === "hybrid+graph") {
      const r = await search(q.q, "hybrid", {
        kinds: scope === "sessions" ? ["session"] : undefined,
        limit: opts.k,
        depth: opts.depth,
        rrfK: opts.rrfK,
        weights: { bm25: w[0], vec: w[1] },
        queryVector: vectors.get(q.q),
      });
      if (r.effectiveMode !== "hybrid") throw new Error(`${system} ran as ${r.effectiveMode} on ${q.id}: ${r.notice ?? "no reason given"}`);
      const top = fuseItemLists([r.hits.map((h) => itemKey(h.kind, h.id)), graphExpand(r.hits)], opts.rrfK, opts.k);
      return { top, ms: performance.now() - t0 };
    }
    const mode: SearchMode = system === "keyword-chunk" ? "keyword" : system;
    const r = await search(q.q, mode, {
      kinds: scope === "sessions" ? ["session"] : undefined,
      limit: opts.k,
      depth: opts.depth,
      rrfK: opts.rrfK,
      weights: { bm25: w[0], vec: w[1] },
      queryVector: mode === "keyword" ? undefined : vectors.get(q.q),
    });
    // A degraded search would score the wrong system, so it stops the eval instead.
    if (r.effectiveMode !== mode) throw new Error(`${system} ran as ${r.effectiveMode} on ${q.id}: ${r.notice ?? "no reason given"}`);
    return { top: r.hits.map((h) => itemKey(h.kind, h.id)), ms: performance.now() - t0 };
  }

  const rows: Results["questions"] = [];
  for (const q of questions) {
    const runs: Results["questions"][number]["runs"] = { all: {}, sessions: {} };
    const sessionsExpected = q.expected.filter((key) => key.startsWith("session:"));
    for (const system of opts.systems) {
      for (const scope of SCOPES) {
        const expected = scope === "all" ? q.expected : sessionsExpected;
        if (!expected.length) continue;
        // keyword-doc searches sessions only, so its two scopes share one ranking
        const r = system === "keyword-doc" && scope === "sessions" && runs.all[system] ? runs.all[system]! : await run(system, q, scope);
        runs[scope][system] = { ...scoreRanking(r.top, expected, opts.k), top: r.top, ms: Math.round(r.ms * 10) / 10 };
      }
    }
    rows.push({ id: q.id, q: q.q, tags: q.tags, expected: q.expected, runs });
  }

  // 2. Summaries per scope and per tag.
  const summary: Results["summary"] = { all: {}, sessions: {} };
  for (const scope of SCOPES) {
    for (const system of opts.systems) {
      const runs = rows.map((r) => r.runs[scope][system]).filter((x): x is Ranked => !!x);
      if (!runs.length) continue;
      summary[scope][system] = { ...meanScores(runs), n: runs.length, ms: runs.reduce((s, r) => s + r.ms, 0) / runs.length };
    }
  }
  const kindsOf = (r: (typeof rows)[number]) => [...new Set(r.expected.map((key) => key.split(":")[0]))].map((k) => `expects:${k}`);
  const tagNames = [...new Set(rows.flatMap((r) => [...r.tags, ...kindsOf(r)]))];
  const byTag: Results["by_tag"] = {};
  for (const tag of tagNames) {
    const tagged = rows.filter((r) => r.tags.includes(tag) || kindsOf(r).includes(tag));
    byTag[tag] = { n: tagged.length };
    for (const system of opts.systems) {
      byTag[tag][system] = meanScores(tagged.map((r) => r.runs.all[system]).filter((x): x is Ranked => !!x));
    }
  }

  // Paired: hybrid against each other system, question by question.
  const paired: Paired[] = [];
  if (opts.systems.includes("hybrid")) {
    for (const vs of opts.systems.filter((s) => s !== "hybrid")) {
      const both = rows.filter((r) => r.runs.all.hybrid && r.runs.all[vs]);
      const d = (m: keyof Scores) => both.map((r) => r.runs.all.hybrid![m] - r.runs.all[vs]![m]);
      const rr = d("rr");
      paired.push({
        vs,
        recallK: bootstrap(d("recallK")),
        rr: bootstrap(rr),
        higher: rr.filter((x) => x > 1e-9).length,
        lower: rr.filter((x) => x < -1e-9).length,
        same: rr.filter((x) => Math.abs(x) <= 1e-9).length,
      });
    }
  }

  // 3. Similar items: do an expected session's neighbours include the question's other expected sessions?
  const similar: Results["similar"] = {};
  if (vecAvailable() && hasVecIndex()) {
    for (const strategy of opts.strategies) {
      let pairs = 0;
      let recall = 0;
      let hits = 0;
      for (const q of questions) {
        const sessions = q.expected.filter((key) => key.startsWith("session:")).map((key) => Number(key.split(":")[1]));
        if (sessions.length < 2) continue;
        for (const id of sessions) {
          const found = new Set(similarItems("session", id, { limit: opts.k, strategy }).map((h) => h.id));
          const siblings = sessions.filter((s) => s !== id);
          const n = siblings.filter((s) => found.has(s)).length;
          pairs++;
          recall += n / siblings.length;
          hits += n > 0 ? 1 : 0;
        }
      }
      similar[strategy] = { pairs, sibling_recall: pairs ? recall / pairs : 0, sibling_hit: pairs ? hits / pairs : 0 };
    }
  }

  // 4. Report.
  const nAll = rows.length;
  const expectedAll = rows.reduce((s, r) => s + r.expected.length, 0);
  const expectedSessions = rows.reduce((s, r) => s + r.expected.filter((k) => k.startsWith("session:")).length, 0);
  const withSessions = rows.filter((r) => r.expected.some((k) => k.startsWith("session:"))).length;
  console.log(`All kinds: ${nAll} questions, ${expectedAll} expected items (${expectedSessions} sessions)`);
  summaryTable(summary.all, opts.k);
  if (opts.systems.includes("keyword-doc")) {
    console.log(`  keyword-doc returns sessions only: ${nAll - withSessions} question(s) expect no session, so it scores 0 on them here.`);
  }
  console.log(`\nSessions only: ${withSessions} questions, ${expectedSessions} expected sessions; every system searches sessions only`);
  summaryTable(summary.sessions, opts.k);

  if (paired.length) {
    console.log(`\nHybrid minus each system, question by question (all kinds; mean difference [95% bootstrap interval]):`);
    for (const p of paired) {
      console.log(
        `  vs ${pad(p.vs, 14)} recall@${opts.k} ${pad(iv(p.recallK), 22)} MRR ${pad(iv(p.rr), 22)} ranks higher on ${p.higher}, lower on ${p.lower}, same on ${p.same}`
      );
    }
  }

  const tagTable = (title: string, tags: string[]) => {
    const present = tags.filter((t) => byTag[t]);
    if (!present.length) return;
    console.log(`\n${title} (all kinds; recall@${opts.k} / MRR)`);
    console.log(`  ${pad("", 18)}${lpad("n", 3)}  ${opts.systems.map((s) => pad(shortName[s], 13)).join("")}`);
    for (const t of present) {
      const cells = opts.systems.map((s) => pad(`${f2(byTag[t][s]!.recallK)} / ${f2(byTag[t][s]!.rr)}`, 13)).join("");
      console.log(`  ${pad(t, 18)}${lpad(String(byTag[t].n), 3)}  ${cells}`);
    }
  };
  tagTable("By wording", ["exact", "paraphrase", "keywords"]);
  tagTable("By what is expected", ["expects:session", "expects:project", "expects:knowledge"]);
  tagTable("By question form", ["how", "why", "when", "which", "what"]);
  if (opts.verbose) {
    const shown = new Set(["exact", "paraphrase", "keywords", "how", "why", "when", "which", "what", "expects:session", "expects:project", "expects:knowledge"]);
    tagTable("By topic", tagNames.filter((t) => !shown.has(t)).sort());
  }

  if (Object.keys(similar).length) {
    console.log(`\nSimilar items: does an expected session's top ${opts.k} include the question's other expected sessions?`);
    for (const [strategy, s] of Object.entries(similar)) {
      console.log(`  ${pad(strategy, 9)} ${s.pairs} sessions · sibling recall@${opts.k} ${f2(s.sibling_recall)} · found ≥ 1 sibling ${f2(s.sibling_hit)}`);
    }
  }

  // Where the systems disagree: the questions worth reading.
  const rrOf = (r: (typeof rows)[number], s: System) => r.runs.all[s]?.rr ?? 0;
  if (opts.systems.includes("hybrid")) {
    const misses = rows.filter((r) => r.runs.all.hybrid && r.runs.all.hybrid.hitK === 0);
    const beaten = rows.filter((r) => opts.systems.some((s) => s !== "hybrid" && rrOf(r, s) > rrOf(r, "hybrid") + 1e-9));
    console.log(`\nHybrid finds nothing expected in its top ${opts.k}: ${misses.length ? misses.map((r) => r.id).join(", ") : "none"}`);
    console.log(`Another system ranks the first expected item higher than hybrid: ${beaten.length ? beaten.map((r) => r.id).join(", ") : "none"}`);
  }
  if (opts.verbose) {
    console.log(`\nPer question (reciprocal rank, all kinds): ${opts.systems.map((s) => shortName[s]).join(" · ")}`);
    for (const r of rows) {
      const cells = opts.systems.map((s) => lpad(r.runs.all[s] ? f2(r.runs.all[s]!.rr) : "—", 9)).join("");
      console.log(`  ${pad(r.id, 5)}${cells}   ${r.q.length > 70 ? `${r.q.slice(0, 69)}…` : r.q}`);
    }
  }

  // 5. Save, then compare.
  let commit: string | null = null;
  try {
    commit = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    if (execSync("git status --porcelain", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()) commit += "+dirty";
  } catch {
    /* not a git checkout */
  }
  const results: Results = {
    meta: {
      date: new Date().toLocaleDateString("sv-SE"), // YYYY-MM-DD, local time
      label: opts.label,
      commit,
      questions: { file: opts.questions, sha: set.sha, status: set.status, n: nAll },
      params: { k: opts.k, rrf_k: opts.rrfK, weights: opts.weights, depth: opts.depth, systems: opts.systems },
      index,
    },
    summary,
    by_tag: byTag,
    paired,
    similar,
    questions: rows,
  };
  if (opts.save) {
    const file = path.join("eval", "results", `${results.meta.date}${opts.label ? `-${opts.label}` : ""}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const existed = fs.existsSync(file);
    // One question per line: small, and a diff between two runs reads question by question.
    const { questions: qs, ...head } = results;
    const body = Object.entries(head).map(([key, v]) => `${JSON.stringify(key)}: ${JSON.stringify(v)}`);
    const lines = qs.map((q) => JSON.stringify(q)).join(",\n");
    fs.writeFileSync(file, `{\n${body.join(",\n")},\n"questions": [\n${lines}\n]}\n`);
    console.log(`\n${existed ? "Overwrote" : "Wrote"} ${file}`);
  }
  if (opts.compare) compare(opts.compare, results);
  console.log();
})().catch((e) => {
  console.error(`eval failed: ${(e as Error).message}`);
  process.exit(1);
});

/** Print this run's scores next to an earlier run's, with the change, and the questions whose hybrid rank moved. */
function compare(file: string, cur: Results) {
  let prev: Results;
  try {
    prev = JSON.parse(fs.readFileSync(file, "utf8")) as Results;
  } catch (e) {
    console.error(`--compare: can't read ${file} (${(e as Error).message})`);
    process.exitCode = 1;
    return;
  }
  console.log(`\nCompared with ${file} (${prev.meta.label || prev.meta.date}, ${prev.meta.commit ?? "no commit"}):`);
  const diffs: string[] = [];
  const pp = prev.meta.params;
  const cp = cur.meta.params;
  if (pp.k !== cp.k) diffs.push(`k ${pp.k} → ${cp.k}`);
  if (pp.rrf_k !== cp.rrf_k) diffs.push(`rrf-k ${pp.rrf_k} → ${cp.rrf_k}`);
  if (pp.weights.join(",") !== cp.weights.join(",")) diffs.push(`weights ${pp.weights.join(",")} → ${cp.weights.join(",")}`);
  if (pp.depth !== cp.depth) diffs.push(`depth ${pp.depth} → ${cp.depth}`);
  const pi = prev.meta.index;
  const ci = cur.meta.index;
  if (pi.dims !== ci.dims) diffs.push(`dims ${pi.dims} → ${ci.dims}`);
  if (pi.sections !== ci.sections) diffs.push(`sections ${pi.sections} → ${ci.sections}`);
  if (pi.chunks !== ci.chunks) diffs.push(`chunks ${pi.chunks} → ${ci.chunks}`);
  if (pi.db !== ci.db) diffs.push(`db ${pi.db} → ${ci.db}`);
  console.log(`  What changed: ${diffs.length ? diffs.join(" · ") : "nothing in the parameters or the index"}`);
  if (prev.meta.questions.sha !== cur.meta.questions.sha) {
    console.log(`  ! The question sets differ (sha ${prev.meta.questions.sha} → ${cur.meta.questions.sha}): the deltas mix two sets.`);
  }
  for (const scope of SCOPES) {
    console.log(`  ${scope === "all" ? "All kinds" : "Sessions only"}${" ".repeat(scope === "all" ? 8 : 4)}${COLS.map(([, h]) => lpad(h.replace("@k", `@${cur.meta.params.k}`), 14)).join("")}`);
    for (const s of SYSTEMS) {
      const c = cur.summary[scope][s];
      const p = prev.summary[scope]?.[s];
      if (!c || !p) continue;
      const cells = COLS.map(([m]) => lpad(`${f2(c[m as keyof Scores])} ${signed(c[m as keyof Scores] - p[m as keyof Scores])}`, 14)).join("");
      console.log(`    ${pad(s, 17)}${cells}`);
    }
  }
  const before = new Map(prev.questions.map((q) => [q.id, q]));
  // Paired over the questions both runs share: is the change bigger than this set's noise?
  console.log(`  Change on the same questions (all kinds; mean difference [95% bootstrap interval]):`);
  for (const s of SYSTEMS) {
    const pairs = cur.questions
      .map((q) => ({ c: q.runs.all[s], p: before.get(q.id)?.runs.all[s] }))
      .filter((x): x is { c: Ranked; p: Ranked } => !!x.c && !!x.p);
    // a system whose every question scored the same has nothing to report
    if (!pairs.length || pairs.every(({ c, p }) => c.top.join() === p.top.join())) continue;
    const d = (m: keyof Scores) => bootstrap(pairs.map(({ c, p }) => c[m] - p[m]));
    console.log(`    ${pad(s, 15)} recall@5 ${pad(iv(d("recall5")), 22)} recall@${cur.meta.params.k} ${pad(iv(d("recallK")), 22)} MRR ${iv(d("rr"))}`);
  }
  const moved = cur.questions
    .map((q) => ({ q, p: before.get(q.id)?.runs.all.hybrid, c: q.runs.all.hybrid }))
    .filter((x) => x.p && x.c && (Math.abs(x.p.rr - x.c.rr) > 1e-9 || Math.abs(x.p.recallK - x.c.recallK) > 1e-9));
  if (moved.length) {
    console.log(`  Hybrid, per question (reciprocal rank · recall@${cur.meta.params.k}):`);
    for (const { q, p, c } of moved) {
      console.log(`    ${pad(q.id, 5)} ${f2(p!.rr)} → ${f2(c!.rr)} · ${f2(p!.recallK)} → ${f2(c!.recallK)}   ${q.q.length > 60 ? `${q.q.slice(0, 59)}…` : q.q}`);
    }
  } else console.log("  Hybrid, per question: no question moved.");
}
