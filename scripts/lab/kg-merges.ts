/**
 * Entity-resolution lab (`npm run lab:kg-merges`): read the last graph:build's decisions back.
 * Offline and read-only: it reads kg_aliases / kg_nodes / kg_edges from star.db and the pair
 * decisions from kg-resolution.json beside it (docs/lab/07-entity-resolution.md).
 *
 *   (default)        every embedding merge, by type and cosine: which unit joined which node
 *   --sample N       a seeded random sample of N merges from kg_aliases (how = 'embed:<cos>'): the
 *                    note's precision check. Judge each: is the alias the same thing as the node?
 *   --seed S         the sample's seed (default 7)
 *   --type T         one type only
 *   --outcome O      the pairs refused with O instead (lexical | numbers | cooccur | size | seeds | split | below)
 *   --node NAME      one node: its aliases, how each joined, and its SAME_AS links
 *
 * Usage: npm run lab:kg-merges [-- --sample 20 --seed 7] [--type Concept] [--outcome lexical] [--node "LM Studio"]
 */
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { DB_PATH } from "../../src/lib/db";
import type { PairDecision, UnitSummary } from "../../src/lib/kg/resolve";

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const sampleN = arg("--sample") ? Number(arg("--sample")) : undefined;
const seed = Number(arg("--seed") ?? 7);
const onlyType = arg("--type")?.toLowerCase();
const outcome = arg("--outcome");
const nodeName = arg("--node");

const REPORT = path.join(path.dirname(DB_PATH), "kg-resolution.json");
if (!fs.existsSync(DB_PATH)) throw new Error(`no database at ${DB_PATH}`);
const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
const report: { builtAt: string; params: Record<string, unknown>; report: { pairs: PairDecision[] } } | undefined = fs.existsSync(REPORT)
  ? JSON.parse(fs.readFileSync(REPORT, "utf8"))
  : undefined;
const pairs = report?.report.pairs ?? [];
const units = new Map<string, UnitSummary>();
for (const p of pairs) {
  units.set(p.a.key, p.a);
  units.set(p.b.key, p.b);
}

const clip = (s: string | null | undefined, n = 110) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t || "(no description)";
};

/** mulberry32: a small seeded generator, so a sample can be reproduced (and re-judged) exactly. */
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface AliasRow {
  alias_key: string;
  surface: string;
  how: string;
  n: number;
  type: string;
  name: string;
  description: string | null;
  mention_count: number;
  session_count: number;
  canonical_key: string;
}

const embedAliases = db
  .prepare(
    `SELECT a.alias_key, a.surface, a.how, a.n, k.type, k.name, k.description, k.mention_count, k.session_count, k.canonical_key
     FROM kg_aliases a JOIN kg_nodes k ON k.id = a.node_id
     WHERE a.how LIKE 'embed:%' ORDER BY a.alias_key`
  )
  .all() as AliasRow[];

/** One merge: the alias that joined, the node it joined, and the pair (with each unit's own, pre-merge description) that decided it. */
function showMerge(r: AliasRow, i?: number) {
  const cos = r.how.slice(6);
  const pair = pairs.find((p) => p.absorbed === r.alias_key);
  console.log(
    `${i !== undefined ? `${String(i + 1).padStart(2)}. ` : "  "}${r.type.padEnd(14)} ${cos}  "${r.surface}" (${r.n}×)  →  node "${r.name}" (${r.mention_count} mentions)`
  );
  if (!pair) {
    console.log(`      (no pair in ${path.basename(REPORT)}: rebuild the graph to refresh it)`);
    return;
  }
  const [x, y] = pair.b.key === r.alias_key ? [pair.b, pair.a] : [pair.a, pair.b]; // the alias's own unit first, when it is one side
  console.log(`      "${x.name}" (${x.occurrences}): ${clip(x.description, 100)}`);
  console.log(`      "${y.name}" (${y.occurrences}): ${clip(y.description, 100)}`);
}

if (nodeName) {
  const nodes = db
    .prepare(`SELECT id, type, name, description, canonical_key, mention_count, session_count, degree FROM kg_nodes WHERE name = ? COLLATE NOCASE`)
    .all(nodeName) as { id: number; type: string; name: string; description: string | null; canonical_key: string; mention_count: number; session_count: number; degree: number }[];
  if (!nodes.length) console.log(`No node is named "${nodeName}" (the name must match exactly; try kg_nodes_fts).`);
  for (const n of nodes) {
    console.log(`${n.type} "${n.name}"  ${n.canonical_key}  · ${n.mention_count} mentions · ${n.session_count} sessions · degree ${n.degree}`);
    console.log(`  ${clip(n.description, 160)}`);
    for (const a of db.prepare(`SELECT alias_key, surface, how, n FROM kg_aliases WHERE node_id = ? ORDER BY n DESC, alias_key`).all(n.id) as {
      alias_key: string;
      surface: string;
      how: string;
      n: number;
    }[]) {
      console.log(`    ${a.how.padEnd(12)} ${String(a.n).padStart(4)}×  "${a.surface}"  (${a.alias_key})`);
    }
    for (const e of db
      .prepare(
        `SELECT e.weight, CASE WHEN e.src = ? THEN d.name ELSE s.name END other
         FROM kg_edges e JOIN kg_nodes s ON s.id = e.src JOIN kg_nodes d ON d.id = e.dst
         WHERE e.rel = 'SAME_AS' AND (e.src = ? OR e.dst = ?) ORDER BY e.weight DESC`
      )
      .all(n.id, n.id, n.id) as { weight: number; other: string }[]) {
      console.log(`    SAME_AS ${e.weight.toFixed(3)}  "${e.other}"`);
    }
  }
} else if (outcome) {
  const list = pairs
    .filter((p) => p.outcome === outcome && (!onlyType || p.type.toLowerCase() === onlyType))
    .sort((a, b) => b.cos - a.cos);
  console.log(`${list.length} pairs refused as "${outcome}"${onlyType ? ` (${onlyType})` : ""}, highest cosine first`);
  for (const p of list.slice(0, 60)) {
    console.log(`  ${p.type.padEnd(14)} ${p.cos.toFixed(3)} (t ${p.threshold})  "${p.a.name}" (${p.a.occurrences}) ⇄ "${p.b.name}" (${p.b.occurrences})`);
    console.log(`      a: ${clip(p.a.description)}`);
    console.log(`      b: ${clip(p.b.description)}`);
  }
} else {
  const pool = embedAliases.filter((r) => !onlyType || r.type.toLowerCase() === onlyType);
  if (!pool.length) console.log("No embedding merges in kg_aliases (run npm run graph:build with the embedding step on).");
  if (sampleN) {
    const rand = mulberry32(seed);
    const order = pool.map((r) => ({ r, k: rand() })).sort((a, b) => a.k - b.k);
    const sample = order.slice(0, sampleN).map((x) => x.r);
    console.log(`A random ${sample.length} of the ${pool.length} embedding merges (seed ${seed}${onlyType ? `, ${onlyType}` : ""}), built ${report?.builtAt ?? "?"}\n`);
    sample.forEach((r, i) => showMerge(r, i));
  } else {
    console.log(`${pool.length} embedding merges${onlyType ? ` (${onlyType})` : ""}, built ${report?.builtAt ?? "?"}\n`);
    const byType = new Map<string, AliasRow[]>();
    for (const r of pool) byType.set(r.type, [...(byType.get(r.type) ?? []), r]);
    for (const [t, rows] of byType) {
      console.log(`${t} (${rows.length})`);
      for (const r of rows.sort((a, b) => a.how.localeCompare(b.how))) showMerge(r);
    }
  }
}
