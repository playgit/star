/**
 * k-means with k-means++ seeding, for the atlas (scripts/atlas.ts). It works in any dimension:
 * the atlas clusters the 2D map by default and the 2,560-d vectors with --cluster-space hd.
 *
 * k-means++ (Arthur & Vassilvitskii 2007) picks the first centre at random and each later one
 * with probability proportional to its squared distance from the nearest centre chosen so far,
 * so the starting centres are spread out. Lloyd's iterations then alternate two steps until
 * nothing moves: assign each point to its nearest centre, and move each centre to the mean of
 * its points. The result depends on the start, so `restarts` runs are made and the one with the
 * lowest inertia (the sum of squared distances to the assigned centres) wins.
 *
 * Deterministic: every random draw comes from `random`, so a seeded generator (mulberry32)
 * gives the same clusters on every run.
 */

export type Rng = () => number;

/** mulberry32: a tiny seeded PRNG returning floats in [0, 1). The same seed gives the same stream. */
export function mulberry32(seed: number): Rng {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface KMeansResult {
  assignments: Int32Array; // cluster index of each point
  centroids: Float64Array[]; // k centres, each `dims` long
  sizes: number[];
  inertia: number; // Σ squared distance from each point to its centre (lower is tighter)
  iterations: number; // Lloyd iterations of the winning run
}

export interface KMeansOptions {
  restarts?: number; // default 10
  maxIter?: number; // default 100
  random: Rng;
}

function dist2(p: ArrayLike<number>, c: Float64Array): number {
  let s = 0;
  for (let i = 0; i < c.length; i++) {
    const d = p[i] - c[i];
    s += d * d;
  }
  return s;
}

/** The k-means++ starting centres. */
function seedCentres(points: ArrayLike<number>[], k: number, random: Rng): Float64Array[] {
  const n = points.length;
  const centres = [Float64Array.from(points[Math.floor(random() * n)])];
  const nearest = points.map((p) => dist2(p, centres[0]));
  while (centres.length < k) {
    const total = nearest.reduce((a, b) => a + b, 0);
    let pick = n - 1; // every point already sits on a centre: any point will do
    if (total > 0) {
      let r = random() * total;
      for (let i = 0; i < n; i++) {
        r -= nearest[i];
        if (r <= 0) {
          pick = i;
          break;
        }
      }
    }
    const c = Float64Array.from(points[pick]);
    centres.push(c);
    for (let i = 0; i < n; i++) nearest[i] = Math.min(nearest[i], dist2(points[i], c));
  }
  return centres;
}

function lloyd(points: ArrayLike<number>[], centres: Float64Array[], maxIter: number): KMeansResult {
  const n = points.length;
  const k = centres.length;
  const dims = centres[0].length;
  const assignments = new Int32Array(n).fill(-1);
  const best = new Float64Array(n);
  let iterations = 0;
  for (; iterations < maxIter; iterations++) {
    let moved = 0;
    for (let i = 0; i < n; i++) {
      let bi = 0;
      let bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = dist2(points[i], centres[c]);
        if (d < bd) {
          bd = d;
          bi = c;
        }
      }
      best[i] = bd;
      if (assignments[i] !== bi) {
        assignments[i] = bi;
        moved++;
      }
    }
    if (moved === 0) break;
    const sums = Array.from({ length: k }, () => new Float64Array(dims));
    const counts = new Array<number>(k).fill(0);
    for (let i = 0; i < n; i++) {
      const s = sums[assignments[i]];
      const p = points[i];
      for (let d = 0; d < dims; d++) s[d] += p[d];
      counts[assignments[i]]++;
    }
    for (let c = 0; c < k; c++) {
      if (counts[c] > 0) {
        for (let d = 0; d < dims; d++) centres[c][d] = sums[c][d] / counts[c];
      } else {
        // An empty cluster restarts at the point that is worst served by its own centre.
        let far = 0;
        for (let i = 1; i < n; i++) if (best[i] > best[far]) far = i;
        centres[c] = Float64Array.from(points[far]);
        best[far] = 0;
      }
    }
  }
  const sizes = new Array<number>(k).fill(0);
  let inertia = 0;
  for (let i = 0; i < n; i++) {
    sizes[assignments[i]]++;
    inertia += dist2(points[i], centres[assignments[i]]);
  }
  return { assignments, centroids: centres, sizes, inertia, iterations };
}

/** Cluster `points` into `k` groups: `restarts` seeded k-means++ runs, keeping the lowest inertia. */
export function kmeans(points: ArrayLike<number>[], k: number, opts: KMeansOptions): KMeansResult {
  if (!Number.isInteger(k) || k < 1) throw new RangeError(`k must be a positive integer, got ${k}`);
  if (points.length < k) throw new RangeError(`need at least k = ${k} points, got ${points.length}`);
  const restarts = Math.max(1, opts.restarts ?? 10);
  let bestRun: KMeansResult | null = null;
  for (let r = 0; r < restarts; r++) {
    const run = lloyd(points, seedCentres(points, k, opts.random), opts.maxIter ?? 100);
    if (!bestRun || run.inertia < bestRun.inertia) bestRun = run;
  }
  return bestRun!;
}
