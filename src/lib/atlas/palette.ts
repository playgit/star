/**
 * Colour for the atlas: the CSS tokens the canvas (src/components/atlas/AtlasMap.tsx) and the
 * server-rendered legend both use, and the rules that decide which point wears which. Pure and
 * client-safe: no DB, no fs.
 *
 * The categorical tokens are the dataviz skill's eight dark-surface hues (`--series-1..8` in
 * globals.css), validated against the page (#0d0d0d). A scatter plot is the hard case for a
 * palette: any two colours can end up side by side, and only three of the eight stay apart
 * under every pair. The atlas has 8–16 clusters, though, and k-means on the map makes each one a
 * contiguous region with its label drawn on it. So the colours only need to separate regions
 * that touch, which is map colouring: build the graph of clusters that touch
 * (`clusterContacts`), then give touching clusters pairs of hues that pass the validator's gates
 * (`assignClusterSlots`). Identity comes from the label and the position, and colour marks the
 * borders.
 */

/** The eight categorical hues, in the skill's fixed order (blue, orange, aqua, yellow, magenta, green, violet, red). */
export const SERIES = ["--series-1", "--series-2", "--series-3", "--series-4", "--series-5", "--series-6", "--series-7", "--series-8"] as const;

/**
 * Slot pairs that must not touch, from the dataviz validator run pair by pair against #0d0d0d
 * (`validate_palette.js --mode dark --pairs all`): normal-vision ΔE < 15, or ΔE < 6 under
 * simulated protanopia or deuteranopia. Recompute this if a --series-N hex changes.
 */
const CLASH: readonly [number, number][] = [
  [0, 6], // blue / violet: CVD ΔE 1.9
  [1, 3], // orange / yellow: normal ΔE 10.6
  [1, 4], // orange / magenta: normal ΔE 11.6
  [1, 5], // orange / green: CVD ΔE 2.7
  [1, 7], // orange / red: normal ΔE 7.1
  [2, 4], // aqua / magenta: CVD ΔE 1.6
  [2, 5], // aqua / green: normal ΔE 11.9
  [3, 7], // yellow / red: normal ΔE 13.0
  [4, 7], // magenta / red: normal ΔE 7.8
];
/** Pairs in the CVD floor band (ΔE 6–8): legal only with secondary encoding, which the cluster labels are. */
const FLOOR: readonly [number, number][] = [
  [2, 7], // aqua / red: CVD ΔE 6.5
  [3, 5], // yellow / green: CVD ΔE 6.9
];

/** 2 = the pair passes every gate, 1 = CVD floor band, 0 = must not touch (or the same hue). */
function pairTier(a: number, b: number): number {
  if (a === b) return 0;
  const has = (list: readonly [number, number][]) => list.some(([p, q]) => (p === a && q === b) || (p === b && q === a));
  return has(CLASH) ? 0 : has(FLOOR) ? 1 : 2;
}

export interface MapPoint {
  x: number;
  y: number;
  cluster: number;
}

/**
 * How much each pair of clusters touches on the map: the number of point pairs, one from each,
 * closer than `radius` (map units; the map is 1 wide, so 0.015 is about 25 px on the page).
 * Nearness on screen is what makes two regions read as neighbours, whether or not their points
 * interleave. Returns a symmetric k × k matrix.
 */
export function clusterContacts(points: MapPoint[], k: number, radius = 0.015): number[][] {
  const contacts = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const r2 = radius * radius;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    for (let j = i + 1; j < points.length; j++) {
      const q = points[j];
      if (p.cluster === q.cluster || (q.x - p.x) ** 2 + (q.y - p.y) ** 2 > r2) continue;
      contacts[p.cluster][q.cluster]++;
      contacts[q.cluster][p.cluster]++;
    }
  }
  return contacts;
}

export interface SlotAssignment {
  slots: number[]; // cluster id → index into SERIES
  /** The weakest pair that touches: 2 = every touching pair passes the gates, 1 = some sit in the CVD floor band, 0 = some clash. */
  tier: number;
}

/**
 * Give each cluster one of the eight hues so that clusters that touch (at least `minContact`
 * contacts) get a pair that passes the validator's gates, or failing that its floor band.
 * Backtracking, most-connected cluster first. Each cluster tries the least-used hue first
 * (ties in the palette's order), so all eight are spent before any repeats and the result is
 * deterministic. If neither tier can be met (an `hd` clustering, whose clusters interleave on
 * the map), a greedy pass keeps the heaviest contacts apart.
 */
export function assignClusterSlots(contacts: number[][], minContact = 2): SlotAssignment {
  const k = contacts.length;
  const adj = contacts.map((row, a) => row.flatMap((w, b) => (b !== a && w >= minContact ? [b] : [])));
  const order = Array.from({ length: k }, (_, c) => c).sort((a, b) => adj[b].length - adj[a].length || a - b);
  const hues = Array.from({ length: SERIES.length }, (_, s) => s);

  for (const minTier of [2, 1]) {
    const slots = new Array<number>(k).fill(-1);
    const used = new Array<number>(SERIES.length).fill(0);
    let budget = 200_000; // search steps; k ≤ 16 needs a tiny fraction of this
    const place = (pos: number): boolean => {
      if (pos === k) return true;
      if (--budget < 0) return false;
      const c = order[pos];
      for (const s of [...hues].sort((a, b) => used[a] - used[b] || a - b)) {
        if (adj[c].every((o) => slots[o] < 0 || pairTier(s, slots[o]) >= minTier)) {
          slots[c] = s;
          used[s]++;
          if (place(pos + 1)) return true;
          used[s]--;
          slots[c] = -1;
        }
      }
      return false;
    };
    if (place(0)) return { slots, tier: minTier };
  }

  const slots = new Array<number>(k).fill(-1);
  const penalty = [10, 1, 0]; // by tier
  for (const c of order) {
    let best = 0;
    let bestCost = Infinity;
    for (let s = 0; s < SERIES.length; s++) {
      let cost = 0;
      for (let o = 0; o < k; o++) if (o !== c && slots[o] >= 0) cost += contacts[c][o] * penalty[pairTier(s, slots[o])];
      if (cost < bestCost) {
        bestCost = cost;
        best = s;
      }
    }
    slots[c] = best;
  }
  let tier = 2;
  for (let a = 0; a < k; a++) for (const b of adj[a]) tier = Math.min(tier, pairTier(slots[a], slots[b]));
  return { slots, tier };
}

// --- colour modes ---------------------------------------------------------------------------------

export const COLOR_MODES = ["cluster", "category", "month", "project"] as const;
export type ColorMode = (typeof COLOR_MODES)[number];

/** Focus modes (one project, one category): the rest recede to this. */
export const BACKGROUND = "--cell-0";
/** The focused project. */
export const FOCUS = "--accent";
/**
 * The ring round a search hit. Ink, not --accent: the accent is also --series-1's blue, so a
 * blue ring would vanish round every hit in a blue region.
 */
export const RING = "--ink";
/** Month mode: older recedes, newer glows, the sequential ramp of the contribution graph. */
export const MONTH_RAMP = ["--cell-1", "--cell-2", "--cell-3", "--cell-4"] as const;
/** The months the ramp spans, newest back. Anything older takes the first step. */
export const MONTH_SPAN = 12;

/**
 * How a point is painted, resolved on the client: a CSS token (read once at mount), a literal
 * colour, or a position `t` in [0, 1] along a ramp of tokens.
 */
export type Swatch = { token: string } | { color: string } | { ramp: readonly string[]; t: number };

const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const monthName = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;

/**
 * The months the ramp covers: from the oldest month with any work in the latest `MONTH_SPAN`
 * to the newest, every calendar month in between (time stays linear across an empty month).
 */
export function monthWindow(months: (string | null)[]): string[] {
  const idx = months.filter((m): m is string => !!m && /^\d{4}-\d{2}/.test(m)).map(monthIndex);
  if (!idx.length) return [];
  const last = Math.max(...idx);
  const first = Math.min(...idx.filter((i) => i > last - MONTH_SPAN));
  return Array.from({ length: last - first + 1 }, (_, i) => monthName(first + i));
}

/** Where `month` (YYYY-MM…) sits on the ramp, 0 = oldest; months before the window clamp to 0. */
export function monthPosition(month: string | null, window: string[]): number | null {
  if (!month || !window.length) return null;
  const i = monthIndex(month) - monthIndex(window[0]);
  if (window.length === 1) return 1;
  return Math.min(1, Math.max(0, i / (window.length - 1)));
}
