/**
 * The atlas (`npm run atlas`): a 2D map of the whole portfolio. Every session, project and
 * knowledge doc is one point, placed by the meaning of its card chunk (the vector Similar items
 * compares), grouped into clusters, and each cluster named by an LLM.
 *
 *   1. read the card vectors (2,560-d, unit length) out of vec_chunks;
 *   2. exact k-nearest neighbours by dot product (15 per point, the point itself first, as UMAP
 *      expects);
 *   3. UMAP to 2D (umap-js: nNeighbors 15, minDist 0.1, seeded), rotated so the long axis runs
 *      across and scaled into [0, 1] with 2 % padding;
 *   4. k-means++ on the 2D points (--cluster-space hd clusters the 2,560-d vectors instead);
 *   5. a label per cluster, written by an LLM from the 12 points nearest the cluster's centre;
 *   6. atlas_points and atlas_clusters rewritten in one transaction, plus meta.atlas_*.
 *
 * Seeded end to end: the same DB and --seed give the same map. A cluster whose members haven't
 * changed keeps its label, so a re-run makes no LLM call (--relabel asks again). It also prints
 * how much of each point's neighbourhood the 2D map kept. See docs/lab/03-atlas.md.
 *
 * Usage: npm run atlas [-- --level card|chunks] [--clusters N] [--cluster-space 2d|hd]
 *                          [--labels wanda|lmstudio|none] [--relabel] [--seed 42]
 *   --level chunks   one point per chunk (≈ 5.8k) instead of one per item (an experiment)
 *   --clusters N     k for k-means; default clamp(round(√(n/2) / 2), 8, 16)
 *   --cluster-space  2d (default): cluster the map itself; hd: cluster the full vectors
 *   --labels         wanda (default: the copilot's chat endpoint), lmstudio (config/portfolio.json
 *                    lmstudio block; the model must be loaded), none (keep the labels there are)
 *   --relabel        ask the LLM for every cluster, even one whose members are unchanged
 *   --seed N         the seed for UMAP and k-means (default 42)
 */
import fs from "fs";
import path from "path";
import { UMAP } from "umap-js";
import { loadLocalEnv } from "./lib/env";
import { peopleRuleOrExit, redact } from "./lib/redactor";
import { getDb, hasVecIndex, vecAvailable } from "../src/lib/db";
import { leadText, stripHeader, type ChunkKind } from "../src/lib/chunking";
import { stripMarkdown } from "../src/lib/md-sections";
import { chatOnce, parseJsonReply, pool, type Endpoint } from "../src/lib/llm/client";
import { getChatEndpoint } from "../src/lib/llm/config";
import { fromBlob } from "../src/lib/llm/embed";
import { kmeans, mulberry32 } from "../src/lib/atlas/kmeans";

loadLocalEnv();

// --- arguments --------------------------------------------------------------------------------
const USAGE =
  "Usage: npm run atlas [-- --level card|chunks] [--clusters N] [--cluster-space 2d|hd] [--labels wanda|lmstudio|none] [--relabel] [--seed 42]";

type Level = "card" | "chunks";
type ClusterSpace = "2d" | "hd";
type LabelSource = "wanda" | "lmstudio" | "none";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const opts = {
    level: "card" as Level,
    clusters: undefined as number | undefined,
    space: "2d" as ClusterSpace,
    labels: "wanda" as LabelSource,
    relabel: false,
    seed: 42,
  };
  const pick = <T extends string>(flag: string, v: string | undefined, allowed: readonly T[]): T => {
    if (!allowed.includes(v as T)) fail(`${flag} must be one of ${allowed.join(", ")}, got "${v ?? ""}"\n${USAGE}`);
    return v as T;
  };
  const int = (flag: string, v: string | undefined, min: number) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < min) fail(`${flag} needs an integer ≥ ${min}, got "${v ?? ""}"\n${USAGE}`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--level") opts.level = pick(a, argv[++i], ["card", "chunks"] as const);
    else if (a === "--clusters") opts.clusters = int(a, argv[++i], 2);
    else if (a === "--cluster-space") opts.space = pick(a, argv[++i], ["2d", "hd"] as const);
    else if (a === "--labels") opts.labels = pick(a, argv[++i], ["wanda", "lmstudio", "none"] as const);
    else if (a === "--relabel") opts.relabel = true;
    else if (a === "--seed") opts.seed = int(a, argv[++i], 0);
    else if (a === "--help" || a === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else fail(`Unknown argument "${a}"\n${USAGE}`);
  }
  if (opts.relabel && opts.labels === "none") fail("--relabel asks an LLM, so it can't be combined with --labels none.");
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const N_NEIGHBORS = 15; // UMAP's neighbourhood size, the point itself included
const MIN_DIST = 0.1; // how tightly UMAP may pack points (0 = on top of each other)
const RESTARTS = 10; // k-means++ runs; the lowest inertia wins
const LABEL_POINTS = 12; // points nearest the centre shown to the LLM
const KEEP_LABEL = 0.9; // a cluster keeps its old label when its members overlap this much (Jaccard)

const fmt = (n: number) => n.toLocaleString("en-GB");
const secs = (since: number) => `${((performance.now() - since) / 1000).toFixed(1)} s`;

peopleRuleOrExit(); // before the DB opens: a missing list must touch nothing
const db = getDb();
const getMeta = (key: string) =>
  (db.prepare(`SELECT value FROM meta WHERE key = ?`).get(key) as { value: string } | undefined)?.value ?? null;
const setMeta = (key: string, value: string) =>
  db.prepare(`INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);

// --- the points and their vectors ---------------------------------------------------------------
interface Point {
  chunkId: number;
  kind: ChunkKind;
  refId: number;
  projectId: number | null;
  text: string; // the chunk as embedded (context header + body)
}

function loadPoints(level: Level): { points: Point[]; vecs: Float32Array[] } {
  const rows = db
    .prepare(
      `SELECT id AS chunkId, kind, ref_id AS refId, project_id AS projectId, text FROM chunks
       WHERE embedded_at IS NOT NULL${level === "card" ? " AND is_card = 1" : ""}
       ORDER BY id`
    )
    .all() as Point[];
  const readVec = db.prepare(`SELECT embedding FROM vec_chunks WHERE chunk_id = ?`);
  const points: Point[] = [];
  const vecs: Float32Array[] = [];
  for (const p of rows) {
    const row = readVec.get(p.chunkId) as { embedding: Uint8Array } | undefined;
    if (!row) continue; // embedded_at set but no vector: embed's repair step will notice
    points.push(p);
    vecs.push(fromBlob(row.embedding));
  }
  return { points, vecs };
}

// --- nearest neighbours -------------------------------------------------------------------------
interface Neighbours {
  k: number;
  idx: Int32Array; // row i holds point i's k nearest others, most similar first
  sim: Float32Array; // their cosine similarities
}

/**
 * The `k` most similar other points of every point, by dot product (the vectors are unit length,
 * so that is cosine similarity). Exact: every pair is computed, once, and offered to both rows,
 * which keep their top k sorted.
 */
function exactNeighbours(v: Float32Array[], k: number): Neighbours {
  const count = v.length;
  const idx = new Int32Array(count * k).fill(-1);
  const sim = new Float32Array(count * k).fill(-Infinity);
  const offer = (row: number, j: number, s: number) => {
    const base = row * k;
    if (s <= sim[base + k - 1]) return;
    let pos = base + k - 1;
    while (pos > base && sim[pos - 1] < s) {
      sim[pos] = sim[pos - 1];
      idx[pos] = idx[pos - 1];
      pos--;
    }
    sim[pos] = s;
    idx[pos] = j;
  };
  const d = v[0].length;
  for (let i = 0; i < count; i++) {
    const a = v[i];
    for (let j = i + 1; j < count; j++) {
      const b = v[j];
      let s = 0;
      for (let t = 0; t < d; t++) s += a[t] * b[t];
      offer(i, j, s);
      offer(j, i, s);
    }
  }
  return { k, idx, sim };
}

/**
 * UMAP's input graph: the point itself at distance 0, then its nearest others. The Euclidean
 * distance between unit vectors is √(2 − 2·cos), so it ranks neighbours exactly as cosine does.
 */
function umapGraph(nb: Neighbours, nNeighbors: number): { indices: number[][]; distances: number[][] } {
  const indices: number[][] = [];
  const distances: number[][] = [];
  for (let i = 0; i < nb.idx.length / nb.k; i++) {
    const ids = [i];
    const ds = [0];
    for (let r = 0; r < nNeighbors - 1; r++) {
      ids.push(nb.idx[i * nb.k + r]);
      ds.push(Math.sqrt(Math.max(0, 2 - 2 * nb.sim[i * nb.k + r])));
    }
    indices.push(ids);
    distances.push(ds);
  }
  return { indices, distances };
}

/**
 * UMAP's axes mean nothing and its scale is arbitrary. Turn the layout so its long axis runs
 * across (the page is wider than it is tall), then scale both axes by the same factor into
 * [0, 1] with 2 % padding. One factor for both keeps distances comparable in every direction.
 */
function orient(xy: number[][]): [number, number][] {
  const mx = xy.reduce((s, p) => s + p[0], 0) / xy.length;
  const my = xy.reduce((s, p) => s + p[1], 0) / xy.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const [x, y] of xy) {
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
    sxy += (x - mx) * (y - my);
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy); // the direction of greatest spread
  const [c, s] = [Math.cos(theta), Math.sin(theta)];
  const turned = xy.map(([x, y]) => [c * (x - mx) + s * (y - my), -s * (x - mx) + c * (y - my)] as [number, number]);
  const xs = turned.map((p) => p[0]);
  const ys = turned.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = 0.96 / Math.max(x1 - x0, y1 - y0, 1e-9);
  const offX = 0.02 + (0.96 - (x1 - x0) * scale) / 2;
  const offY = 0.02 + (0.96 - (y1 - y0) * scale) / 2;
  return turned.map(([x, y]) => [offX + (x - x0) * scale, offY + (y - y0) * scale]);
}

/**
 * How much of each neighbourhood the map kept: the share of a point's k nearest in the full
 * space that are also among its k nearest on the map, averaged. A random layout keeps k/(n − 1).
 */
function neighbourhoodKept(nb: Neighbours, xy: [number, number][]): number {
  const n = xy.length;
  const d2 = new Float64Array(n);
  const ids = Array.from({ length: n }, (_, i) => i);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) d2[j] = (xy[i][0] - xy[j][0]) ** 2 + (xy[i][1] - xy[j][1]) ** 2;
    d2[i] = Infinity;
    const near = new Set(ids.slice().sort((a, b) => d2[a] - d2[b]).slice(0, nb.k));
    let shared = 0;
    for (let r = 0; r < nb.k; r++) if (near.has(nb.idx[i * nb.k + r])) shared++;
    sum += shared / nb.k;
  }
  return sum / n;
}

/**
 * How well the map keeps *far* distances: Spearman's rank correlation between cosine distance
 * and map distance over random pairs. UMAP optimises neighbourhoods, not this.
 */
function globalRankCorrelation(vecs: Float32Array[], xy: [number, number][], seed: number, pairs = 20_000): number {
  const n = xy.length;
  const rand = mulberry32(seed);
  const a: number[] = [];
  const b: number[] = [];
  for (let p = 0; p < pairs; p++) {
    const i = Math.floor(rand() * n);
    let j = Math.floor(rand() * (n - 1));
    if (j >= i) j++;
    let s = 0;
    for (let t = 0; t < vecs[i].length; t++) s += vecs[i][t] * vecs[j][t];
    a.push(1 - s);
    b.push(Math.hypot(xy[i][0] - xy[j][0], xy[i][1] - xy[j][1]));
  }
  const ranks = (v: number[]) => {
    const r = new Array<number>(v.length);
    v.map((x, i) => [x, i] as const)
      .sort((p, q) => p[0] - q[0])
      .forEach(([, i], rank) => (r[i] = rank));
    return r;
  };
  const [ra, rb] = [ranks(a), ranks(b)];
  const mean = (pairs - 1) / 2;
  let num = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < pairs; i++) {
    num += (ra[i] - mean) * (rb[i] - mean);
    va += (ra[i] - mean) ** 2;
    vb += (rb[i] - mean) ** 2;
  }
  return num / Math.sqrt(va * vb);
}

// --- labels -------------------------------------------------------------------------------------
interface Label {
  label: string;
  description: string | null;
  model: string;
}

interface ItemInfo {
  title: string;
  lead: string; // headline, tagline, or the card's opening
  project: string | null;
}

const sessionInfo = db.prepare(
  `SELECT COALESCE(s.title, s.slug, 'Untitled session') AS title, s.headline, p.name AS project
   FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?`
);
const projectInfo = db.prepare(`SELECT name AS title, tagline AS headline, name AS project FROM projects WHERE id = ?`);
const knowledgeInfo = db.prepare(
  `SELECT k.title, NULL AS headline, p.name AS project
   FROM knowledge k LEFT JOIN projects p ON p.slug = k.project_slug WHERE k.id = ?`
);
const infoCache = new Map<number, ItemInfo>();

function itemInfo(p: Point): ItemInfo {
  let info = infoCache.get(p.chunkId);
  if (!info) {
    const stmt = p.kind === "session" ? sessionInfo : p.kind === "project" ? projectInfo : knowledgeInfo;
    const row = stmt.get(p.refId) as { title: string; headline: string | null; project: string | null } | undefined;
    const opening = leadText(stripMarkdown(stripHeader(p.text)), 160);
    info = { title: row?.title ?? `${p.kind} ${p.refId}`, lead: row?.headline?.trim() || opening, project: row?.project ?? null };
    infoCache.set(p.chunkId, info);
  }
  return info;
}

const LABEL_SYSTEM = `You name the regions of a map of one developer's software portfolio. An embedding model placed every work session, project and knowledge-base document on the map by meaning, and k-means grouped nearby items into regions. For one region you get its size, the projects most represented in it, and the items nearest its centre.

Reply with JSON only: {"label": "...", "description": "..."}
- label: 1 to 4 words naming the kind of work the items share, specific enough to tell this region apart from the others on the same map (for example "Speech transcription", "Deploy pipelines", "Copilot UX"). Name a project only when it dominates the region.
- description: one sentence of at most 20 words on what the work in this region is about.
Never name people. No markdown.`;

const words = (s: string, max: number) => s.split(/\s+/).filter(Boolean).slice(0, max).join(" ");

function cleanLabel(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = words(raw.replace(/[*_`"“”]/g, "").replace(/[.:;,!]+$/, "").trim(), 4);
  return s.length >= 2 ? s : null;
}

function cleanDescription(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const all = raw.replace(/\s+/g, " ").trim().split(" ");
  return all.length <= 20 ? all.join(" ") : `${all.slice(0, 20).join(" ").replace(/[,;:]$/, "")}…`;
}

interface LabelSourceConfig {
  ep: Endpoint;
  maxTokens: number;
  concurrency: number;
  noThink: boolean;
}

function labelEndpoint(source: Exclude<LabelSource, "none">): LabelSourceConfig {
  if (source === "lmstudio") {
    const file = JSON.parse(fs.readFileSync(path.join(process.cwd(), "config", "portfolio.json"), "utf8")) as {
      lmstudio?: { baseUrl?: string; model?: string };
    };
    const baseUrl = file.lmstudio?.baseUrl;
    const model = file.lmstudio?.model;
    if (!baseUrl || !model) fail("--labels lmstudio needs lmstudio.baseUrl and lmstudio.model in config/portfolio.json.");
    // A thinking model spends tokens on reasoning before the JSON (see CLAUDE.md). One request at
    // a time, so a cold model's JIT load doesn't turn every request in flight into a 500.
    return { ep: { baseUrl, model, label: "LM Studio" }, maxTokens: 2500, concurrency: 1, noThink: false };
  }
  const ep = getChatEndpoint();
  if (!ep.baseUrl || !ep.model) fail("No chat endpoint: set the copilot block in config/portfolio.json or COPILOT_LLM_URL / COPILOT_MODEL.");
  return { ep: { ...ep, label: new URL(ep.baseUrl).host }, maxTokens: 400, concurrency: 4, noThink: true };
}

// --- the run ------------------------------------------------------------------------------------
async function main() {
  if (!vecAvailable()) fail("sqlite-vec did not load (see the [db] warning above), so there are no vectors to map.");
  if (!hasVecIndex()) fail("vec_chunks is empty: run `npm run embed` first.");
  const t0 = performance.now();

  // 1. points
  const { points, vecs } = loadPoints(opts.level);
  const n = points.length;
  if (n <= N_NEIGHBORS) fail(`Only ${n} embedded ${opts.level === "card" ? "cards" : "chunks"}: too few to map.`);
  const dims = vecs[0].length;
  const count = (k: ChunkKind) => points.filter((p) => p.kind === k).length;
  console.log(
    `Atlas: ${fmt(n)} points (${fmt(count("session"))} sessions, ${fmt(count("project"))} projects, ` +
      `${fmt(count("knowledge"))} knowledge) · ${dims} dims · level ${opts.level} · seed ${opts.seed}`
  );

  // 2. neighbours
  let t = performance.now();
  const nb = exactNeighbours(vecs, N_NEIGHBORS);
  console.log(`  nearest neighbours: exact, ${N_NEIGHBORS} per point (${secs(t)})`);

  // 3. UMAP
  t = performance.now();
  const graph = umapGraph(nb, N_NEIGHBORS);
  const umap = new UMAP({ nComponents: 2, nNeighbors: N_NEIGHBORS, minDist: MIN_DIST, random: mulberry32(opts.seed) });
  umap.setPrecomputedKNN(graph.indices, graph.distances);
  let epochs = 0;
  const raw = await umap.fitAsync(
    vecs.map((v) => Array.from(v)),
    (epoch) => {
      epochs = epoch;
      if (epoch % 100 === 0) console.log(`  UMAP epoch ${epoch}`);
    }
  );
  const xy = orient(raw);
  console.log(`  UMAP: ${epochs} epochs (${secs(t)})`);
  const kept = neighbourhoodKept(nb, xy);
  const rho = globalRankCorrelation(vecs, xy, opts.seed + 7);
  console.log(
    `  neighbourhoods kept: ${(kept * 100).toFixed(1)}% of each point's ${nb.k} nearest in ${dims}-d are among its ` +
      `${nb.k} nearest on the map (a random layout keeps ${((nb.k / (n - 1)) * 100).toFixed(1)}%)`
  );
  console.log(`  far distances: Spearman ρ ${rho.toFixed(2)} between cosine distance and map distance (20,000 random pairs)`);

  // 4. k-means++
  t = performance.now();
  const k = opts.clusters ?? Math.min(16, Math.max(8, Math.round(Math.sqrt(n / 2) / 2)));
  if (k >= n) fail(`--clusters ${k} needs more than ${n} points.`);
  const space: ArrayLike<number>[] = opts.space === "2d" ? xy : vecs;
  const km = kmeans(space, k, { restarts: RESTARTS, random: mulberry32(opts.seed + 1) });
  // Number the clusters by size, largest first, so an id says something and survives re-runs.
  const order = Array.from({ length: k }, (_, c) => c).sort((a, b) => km.sizes[b] - km.sizes[a] || a - b);
  const renumber = new Int32Array(k);
  order.forEach((c, i) => (renumber[c] = i));
  const assignment = Array.from(km.assignments, (c) => renumber[c]);
  const centres = order.map((c) => km.centroids[c]); // in the clustering space
  const members: number[][] = Array.from({ length: k }, () => []);
  assignment.forEach((c, i) => members[c].push(i));
  const centre2d = members.map((m) => [m.reduce((s, i) => s + xy[i][0], 0) / m.length, m.reduce((s, i) => s + xy[i][1], 0) / m.length]);
  console.log(
    `  k-means++ (${opts.space === "2d" ? "on the map" : `in ${dims}-d`}): k = ${k}, ${RESTARTS} restarts, ` +
      `inertia ${km.inertia.toPrecision(4)} (${secs(t)})`
  );

  // 5. labels
  const projectMix = (c: number): [string, number][] => {
    const tally = new Map<string, number>();
    for (const i of members[c]) {
      const name = itemInfo(points[i]).project;
      if (name) tally.set(name, (tally.get(name) ?? 0) + 1);
    }
    return [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  /** The cluster's members, nearest its centre (in the space it was clustered in) first. */
  const nearestToCentre = (c: number): number[] => {
    const centre = centres[c];
    const d = (i: number) => {
      let s = 0;
      for (let q = 0; q < centre.length; q++) s += (space[i][q] - centre[q]) ** 2;
      return s;
    };
    return members[c]
      .map((i) => [d(i), i] as const)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .map(([, i]) => i);
  };
  /** A label that needs no LLM: the projects the cluster is mostly made of. */
  const fallbackLabel = (c: number): Label => {
    const mix = projectMix(c);
    return {
      label: mix.length ? mix.slice(0, 2).map(([name]) => name).join(" · ") : `Cluster ${c}`,
      description: mix.length
        ? `${fmt(members[c].length)} items, mostly from ${mix
            .slice(0, 3)
            .map(([name, num]) => `${name} (${num})`)
            .join(", ")}.`
        : null,
      model: "fallback",
    };
  };
  const labelPrompt = (c: number, taken: string[]): string => {
    const kinds = (kind: ChunkKind) => members[c].filter((i) => points[i].kind === kind).length;
    const mix = projectMix(c)
      .slice(0, 6)
      .map(([name, num]) => `${name} (${num})`)
      .join(", ");
    const lines = [
      `Region with ${members[c].length} items: ${kinds("session")} sessions, ${kinds("project")} projects, ${kinds("knowledge")} knowledge docs.`,
      `Projects most represented: ${mix || "none"}.`,
      "Items nearest the centre:",
      ...nearestToCentre(c)
        .slice(0, LABEL_POINTS)
        .map((i) => {
          const info = itemInfo(points[i]);
          return `- ${points[i].kind}: ${info.title} — ${info.lead.replace(/\s+/g, " ")}`;
        }),
    ];
    if (taken.length) lines.push("", `Other regions on this map are already called: ${taken.join("; ")}. Pick a label that differs from all of them.`);
    return lines.join("\n");
  };
  const askLabel = async (c: number, taken: string[], src: LabelSourceConfig): Promise<Label | null> => {
    // The seam's first half (.planning/name-redaction PLAN §2): the titles and leads are already
    // clean in the DB, so this is defence in depth — LABEL_SYSTEM's "never name people" is a request.
    const user = redact(labelPrompt(c, taken));
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const reply = await chatOnce(src.ep, LABEL_SYSTEM, user, src.maxTokens, {
          temperature: 0.2,
          timeoutMs: 90_000,
          disableThinking: src.noThink,
        });
        const j = parseJsonReply<{ label?: unknown; description?: unknown }>(reply);
        const label = cleanLabel(j.label);
        if (label) return { label, description: cleanDescription(j.description), model: src.ep.model };
      } catch (e) {
        if (attempt === 2) console.warn(`  cluster ${c}: no label from ${src.ep.model} (${(e as Error).message.slice(0, 120)})`);
      }
    }
    return null;
  };

  // The previous run's labels, matched to the new clusters by shared members.
  const old = db.prepare(`SELECT id, label, description, model FROM atlas_clusters`).all() as {
    id: number;
    label: string;
    description: string | null;
    model: string | null;
  }[];
  const oldMembers = new Map<number, Set<number>>();
  if (getMeta("atlas_level") === opts.level) {
    for (const r of db.prepare(`SELECT chunk_id, cluster_id FROM atlas_points`).all() as { chunk_id: number; cluster_id: number }[]) {
      if (!oldMembers.has(r.cluster_id)) oldMembers.set(r.cluster_id, new Set());
      oldMembers.get(r.cluster_id)!.add(r.chunk_id);
    }
  }
  const previous = (c: number) => {
    const mine = members[c].map((i) => points[i].chunkId);
    let best: { label: Label; jaccard: number } | null = null;
    for (const o of old) {
      const theirs = oldMembers.get(o.id);
      if (!theirs) continue;
      const shared = mine.filter((id) => theirs.has(id)).length;
      const jaccard = shared / (mine.length + theirs.size - shared);
      if (!best || jaccard > best.jaccard) {
        best = { label: { label: o.label, description: o.description, model: o.model ?? "fallback" }, jaccard };
      }
    }
    return best;
  };

  t = performance.now();
  const labels: Label[] = new Array(k);
  const todo: number[] = [];
  let reused = 0;
  for (let c = 0; c < k; c++) {
    const prev = previous(c);
    if (opts.labels === "none") {
      labels[c] = prev && prev.jaccard >= 0.5 ? prev.label : fallbackLabel(c);
      if (labels[c] === prev?.label) reused++;
    } else if (!opts.relabel && prev && prev.jaccard >= KEEP_LABEL && prev.label.model !== "fallback") {
      labels[c] = prev.label;
      reused++;
    } else todo.push(c);
  }
  if (opts.labels !== "none" && todo.length) {
    const src = labelEndpoint(opts.labels);
    console.log(`  labelling ${todo.length} cluster(s) with ${src.ep.model} @ ${src.ep.label}${reused ? ` (${reused} kept from the last run)` : ""} ...`);
    await pool(todo, src.concurrency, async (c) => {
      labels[c] = (await askLabel(c, [], src)) ?? fallbackLabel(c);
    });
    // Two regions with one name tell the reader nothing. A new name that repeats a kept one, or an
    // earlier new one, is asked for again with the names already taken.
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const fresh = new Set(todo);
    for (const c of todo) {
      const repeats = labels.some((l, o) => o !== c && (o < c || !fresh.has(o)) && norm(l.label) === norm(labels[c].label));
      if (!repeats) continue;
      const retry = await askLabel(c, labels.filter((_, o) => o !== c).map((l) => l.label), src);
      labels[c] =
        retry && labels.every((l, o) => o === c || norm(l.label) !== norm(retry.label))
          ? retry
          : { ...labels[c], label: `${labels[c].label} (${c})` };
    }
    console.log(`  labels (${secs(t)}):`);
  } else {
    console.log(`  labels: ${reused} of ${k} kept from the last run, no LLM call${opts.labels === "none" ? "" : " (--relabel asks again)"}:`);
  }
  for (let c = 0; c < k; c++) {
    const mix = projectMix(c)
      .slice(0, 3)
      .map(([name, num]) => `${name} ${num}`)
      .join(", ");
    console.log(`   ${String(c).padStart(2)}  ${`"${labels[c].label}"`.padEnd(36)}${String(members[c].length).padStart(5)}  ${mix}`);
  }

  // 6. write
  const generatedAt = new Date().toISOString();
  const insPoint = db.prepare(
    `INSERT INTO atlas_points(chunk_id, kind, ref_id, project_id, x, y, cluster_id) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insCluster = db.prepare(
    `INSERT INTO atlas_clusters(id, label, description, cx, cy, size, model, generated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  db.transaction(() => {
    db.exec(`DELETE FROM atlas_points; DELETE FROM atlas_clusters;`);
    points.forEach((p, i) => insPoint.run(p.chunkId, p.kind, p.refId, p.projectId, round(xy[i][0]), round(xy[i][1]), assignment[i]));
    // The seam's second half: whatever the label came from — the model, a kept name from the last
    // map, or the project-mix fallback — it is redacted on its way in.
    labels.forEach((l, c) =>
      insCluster.run(
        c,
        redact(l.label),
        l.description == null ? null : redact(l.description),
        round(centre2d[c][0]),
        round(centre2d[c][1]),
        members[c].length,
        l.model,
        generatedAt
      )
    );
    setMeta("atlas_level", opts.level);
    setMeta("atlas_generated_at", generatedAt);
    setMeta("atlas_model", [...new Set(labels.map((l) => l.model))].join(", "));
    setMeta(
      "atlas_params",
      JSON.stringify({
        n,
        k,
        seed: opts.seed,
        level: opts.level,
        clusterSpace: opts.space,
        nNeighbors: N_NEIGHBORS,
        minDist: MIN_DIST,
        epochs,
        restarts: RESTARTS,
        inertia: km.inertia,
        neighbourhoodKept: Math.round(kept * 1000) / 1000,
        spearman: Math.round(rho * 1000) / 1000,
      })
    );
  })();
  console.log(`Wrote ${fmt(n)} points and ${k} clusters in ${secs(t0)}.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
