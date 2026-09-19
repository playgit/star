/**
 * The knowledge graph's build step (`npm run graph:build`): the deterministic layer (Session 7) and
 * the LLM layer resolved from kg_raw (Session 9), written in one wipe-and-rebuild transaction.
 *
 *   deterministic  nodes  Project (one per projects row), Technology (one per tech label in use),
 *                         Knowledge (one per doc), Session (one per session)
 *                  edges  tech   Project → Technology  USES        weight 1 + the project's sessions carrying the label
 *                         group  Project ↔ Project     SIBLING_OF  both directions, per config/portfolio.json group
 *                         fork   Project → Project     FORK_OF     config/kg-overrides.json forkOf (fork → upstream)
 *                         link   Knowledge → Project   MENTIONS    weight = [Name](/projects/slug) links in the doc
 *                         fk     Session → Project     IN_PROJECT
 *   llm            src/lib/kg/resolve.ts turns kg_raw's entities and quoted relations into nodes, aliases,
 *                  edges and kg_mentions: seeds → types → exact keys → embedding merge (Wanda, cached in
 *                  data/kg-embed-cache.sqlite) → edges. Its edges: llm (one per (src, rel, dst), weight =
 *                  evidence = distinct sessions, every quote a kg_mentions row), llm Session → node
 *                  MENTIONS, tech RELATES_TO (a category label's member → the label), embed SAME_AS
 *                  (--link-not-merge only). A relation that repeats a tech edge adds its quotes to it.
 *
 * A node the deterministic layer built keeps its session_count and dates; the LLM layer adds
 * mention_count and, where there was none, a description. A node the LLM layer adds counts the
 * sessions whose extraction names it. degree = distinct neighbours over edges between entity nodes.
 *
 * It never deletes kg_raw. Same DB and same cache in, same graph out. It checks its own counts and
 * exits 1 on a mismatch. The full resolution report goes to kg-resolution.json beside the DB
 * (`npm run lab:kg-merges` reads it). See docs/lab/06-knowledge-graphs.md and 07-entity-resolution.md.
 *
 * Usage: npm run graph:build [-- knobs]
 *   --threshold-<type> X   the embedding-merge cosine for technology | externalsystem | component |
 *                          concept | problem | decision (env KG_THRESHOLD_<TYPE>)
 *   --report-merges        the 40 merges nearest the threshold, the 40 nearest refusals below it, and
 *                          the refusals above it (lexical guard, numbers, co-occurrence, cluster size, two seeds)
 *   --report-type T        the merge report for one type only
 *   --no-lexical-guard     merge without the lexical guard (shared words, containment, agreeing numbers)
 *   --no-cooccur-guard     allow a merge of two things one session names both of
 *   --embed-recipe R       what is embedded per unit: name | name+type | full (default)
 *   --no-project-scope     Component / Decision / Problem keyed and merged across projects
 *   --no-tech-map          a Technology name reaches a label only by the label's own spellings
 *   --tech-map-members     a category label's members fold into it (Playwright → Testing)
 *   --link-not-merge       keep embedding candidates apart, joined by SAME_AS edges
 *   --no-embed-merge       no embedding step (offline)
 *   --no-llm               the deterministic layer only
 * A run with any knob off its default also resolves with the defaults and prints both side by side.
 */
import fs from "fs";
import path from "path";
import { loadLocalEnv } from "./lib/env";
import { cachedEmbedder, type CachedEmbedder } from "./lib/embed-cache";
import { DB_PATH, getDb } from "../src/lib/db";
import { rebuildKgFts } from "../src/lib/kg/schema";
import { canonicalKey } from "../src/lib/kg/norm";
import {
  cleanDisplayName,
  DEFAULT_PARAMS,
  DEFAULT_THRESHOLDS,
  EMBED_RECIPES,
  MERGE_TYPES,
  pickAliases,
  projectAliasCandidates,
  regexSurfaces,
  resolveGraph,
  techAliasCandidates,
  TIER,
  type AliasCandidate,
  type EdgeMention,
  type EmbedRecipe,
  type MergeType,
  type PairDecision,
  type Resolution,
  type ResolveOverrides,
  type ResolveParams,
  type SeedNode,
  type SessionExtraction,
} from "../src/lib/kg/resolve";
import { ENTITY_TYPES, type EdgeSource, type EntityType, type NodeType, type Rel, type StoredExtraction } from "../src/lib/kg/types";
import { KEYWORD_TECH, TECH_LABELS } from "../src/lib/tech";
import { PROJECT_LINK_RE } from "../src/lib/copilot/shared";

loadLocalEnv(); // COPILOT_API_KEY for the embedding endpoint: tsx doesn't read .env.local

const OVERRIDES_PATH = path.join(process.cwd(), "config", "kg-overrides.json");
const CACHE_PATH = path.join(process.cwd(), "data", "kg-embed-cache.sqlite");
const REPORT_PATH = path.join(path.dirname(DB_PATH), "kg-resolution.json");

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// --- arguments --------------------------------------------------------------------------------

const USAGE =
  "Usage: npm run graph:build [-- --threshold-<type> X] [--report-merges] [--report-type T] [--no-lexical-guard] [--no-cooccur-guard] " +
  "[--embed-recipe name|name+type|full] [--no-project-scope] [--no-tech-map] [--tech-map-members] [--link-not-merge] " +
  "[--no-embed-merge] [--no-llm]";

interface Opts {
  params: ResolveParams;
  /** The knobs this run turned, as typed (empty: the defaults). */
  changed: string[];
  reportMerges: boolean;
  reportType?: MergeType;
  noLlm: boolean;
}

function mergeType(s: string | undefined, what: string): MergeType {
  const t = MERGE_TYPES.find((x) => x.toLowerCase() === (s ?? "").replace(/[-_\s]/g, "").toLowerCase());
  return t ?? fail(`${what}: "${s}" is not one of ${MERGE_TYPES.join(", ")}\n${USAGE}`);
}

function threshold(s: string | undefined, what: string): number {
  const x = Number(s);
  return Number.isFinite(x) && x > 0 && x <= 1 ? x : fail(`${what}: "${s}" is not a cosine in (0, 1]`);
}

function parseArgs(argv: string[]): Opts {
  const params: ResolveParams = { ...DEFAULT_PARAMS, thresholds: { ...DEFAULT_THRESHOLDS } };
  const changed: string[] = [];
  for (const t of MERGE_TYPES) {
    const name = `KG_THRESHOLD_${t.toUpperCase()}`;
    const v = process.env[name];
    if (v) {
      params.thresholds[t] = threshold(v, name);
      changed.push(`${name}=${v}`);
    }
  }
  const opts: Opts = { params, changed, reportMerges: false, noLlm: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const th = a.match(/^--threshold-(.+)$/);
    if (th) {
      const t = mergeType(th[1], a);
      params.thresholds[t] = threshold(argv[++i], a);
      changed.push(`${a} ${argv[i]}`);
      continue;
    }
    switch (a) {
      case "--report-merges":
        opts.reportMerges = true;
        break;
      case "--report-type":
        opts.reportType = mergeType(argv[++i], a);
        opts.reportMerges = true;
        break;
      case "--no-lexical-guard":
        params.lexicalGuard = false;
        changed.push(a);
        break;
      case "--no-cooccur-guard":
        params.cooccurGuard = false;
        changed.push(a);
        break;
      case "--embed-recipe": {
        const r = argv[++i] as EmbedRecipe;
        if (!EMBED_RECIPES.includes(r)) fail(`${a}: "${r}" is not one of ${EMBED_RECIPES.join(", ")}`);
        params.embedRecipe = r;
        if (r !== DEFAULT_PARAMS.embedRecipe) changed.push(`${a} ${r}`);
        break;
      }
      case "--no-project-scope":
        params.projectScope = false;
        changed.push(a);
        break;
      case "--no-tech-map":
        params.techMap = false;
        changed.push(a);
        break;
      case "--tech-map-members":
        params.techMapMembers = true;
        changed.push(a);
        break;
      case "--link-not-merge":
        params.linkNotMerge = true;
        changed.push(a);
        break;
      case "--no-embed-merge":
        params.embedMerge = false;
        changed.push(a);
        break;
      case "--no-llm":
        opts.noLlm = true;
        break;
      case "-h":
      case "--help":
        console.log(USAGE);
        process.exit(0);
      default:
        fail(`Unknown argument: ${a}\n${USAGE}`);
    }
  }
  return opts;
}

// --- overrides --------------------------------------------------------------------------------

interface Overrides extends ResolveOverrides {
  forkOf: Record<string, string>;
  seeds: Partial<Record<NodeType, string[]>>;
}

function loadOverrides(): Overrides {
  const o = JSON.parse(fs.readFileSync(OVERRIDES_PATH, "utf8")) as Partial<Overrides>;
  const out: Overrides = {
    merge: o.merge ?? [],
    split: o.split ?? [],
    retype: o.retype ?? {},
    ban: o.ban ?? [],
    forkOf: o.forkOf ?? {},
    seeds: o.seeds ?? {},
  };
  for (const pair of out.merge) {
    if (!Array.isArray(pair) || pair.length !== 2 || pair.some((x) => typeof x !== "string")) {
      fail(`config/kg-overrides.json merge: each entry is ["Type:name", "Type:name"], not ${JSON.stringify(pair)}`);
    }
  }
  for (const [ref, type] of Object.entries(out.retype)) {
    if (!(ENTITY_TYPES as readonly string[]).includes(type)) fail(`config/kg-overrides.json retype: "${ref}" → "${type}" is not an entity type`);
  }
  for (const type of Object.keys(out.seeds)) {
    if (!["Technology", "ExternalSystem", "Concept"].includes(type)) {
      fail(`config/kg-overrides.json seeds: "${type}" seeds aren't supported (Technology, ExternalSystem, Concept)`);
    }
  }
  return out;
}

// --- in-memory graph --------------------------------------------------------------------------

/** det: built from DB rows / config. seed: a seed identity only an LLM name materialised. llm: a new entity. */
type Origin = "det" | "seed" | "llm";

interface NodeRow {
  key: string;
  type: NodeType;
  name: string;
  description: string | null;
  projectId: number | null;
  refId: number | null;
  firstSeen: string | null;
  lastSeen: string | null;
  sessionCount: number;
  mentionCount: number;
  origin: Origin;
}

interface EdgeRow {
  src: string; // node keys
  dst: string;
  rel: Rel;
  source: EdgeSource;
  weight: number;
  evidence: number;
  firstSeen: string | null;
  lastSeen: string | null;
  /** The sessions behind a tech edge (so an LLM relation that repeats it can add its own). */
  sessionIds?: Set<number>;
  mentions: EdgeMention[];
}

const parseList = (json: string | null): string[] => {
  try {
    const v = JSON.parse(json ?? "[]");
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

const minMax = (dates: (string | null)[]) => {
  const ds = dates.filter((d): d is string => !!d).sort();
  return { first: ds[0] ?? null, last: ds[ds.length - 1] ?? null };
};

const fmt = (n: number) => n.toLocaleString("en-US");
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "–");
const clip = (s: string | null | undefined, n: number) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const isDoc = (key: string) => key.startsWith("Session:") || key.startsWith("Knowledge:");

// --- summaries (the knob comparison) ------------------------------------------------------------

/** The numbers a knob moves, from one resolution plus the deterministic edges. */
function summarise(r: Resolution, detEdges: EdgeRow[]): [string, number][] {
  const rows: [string, number][] = [];
  const entityNodes = r.nodes.length;
  rows.push(["LLM-layer nodes", entityNodes]);
  for (const t of ENTITY_TYPES) rows.push([`  ${t}`, r.nodes.filter((n) => n.type === t).length]);
  const how = new Map<string, number>();
  for (const a of r.aliases) {
    const k = a.how.startsWith("embed:") ? "embed:*" : a.how;
    how.set(k, (how.get(k) ?? 0) + 1);
  }
  for (const k of ["seed", "exact", "compact", "tech-map", "retype", "plural", "override", "embed:*"]) rows.push([`aliases ${k}`, how.get(k) ?? 0]);
  rows.push(["embedding merges", r.report.pairs.filter((p) => p.outcome === "merged").length]);
  rows.push(["SAME_AS links", r.report.edges.sameAs]);
  rows.push(["LLM relation edges", r.report.edges.llm]);
  rows.push(["relations → self-loop (embed)", r.report.relationsDropped.selfLoopEmbed]);
  rows.push(["tech member links", r.report.edges.techLinks]);
  // isolated: LLM-created nodes with no neighbour over entity–entity edges
  const nbrs = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (isDoc(a) || isDoc(b)) return;
    nbrs.set(a, (nbrs.get(a) ?? new Set()).add(b));
    nbrs.set(b, (nbrs.get(b) ?? new Set()).add(a));
  };
  for (const e of detEdges) link(e.src, e.dst);
  for (const e of r.edges) link(e.src, e.dst);
  const llm = r.nodes.filter((n) => !n.seed);
  const isolated = llm.filter((n) => !nbrs.get(n.key)?.size).length;
  rows.push(["isolated LLM nodes (‰)", Math.round((1000 * isolated) / Math.max(1, llm.length))]);
  return rows;
}

function printComparison(label: string, base: Resolution, run: Resolution, detEdges: EdgeRow[]) {
  const a = summarise(base, detEdges);
  const b = new Map(summarise(run, detEdges));
  console.log(`\nKnobs vs the defaults (${label})`);
  console.log(`  ${"".padEnd(32)} ${"default".padStart(9)} ${"this run".padStart(9)} ${"Δ".padStart(8)}`);
  for (const [k, v] of a) {
    const w = b.get(k) ?? 0;
    const d = w - v;
    console.log(`  ${k.padEnd(32)} ${fmt(v).padStart(9)} ${fmt(w).padStart(9)} ${(d === 0 ? "·" : `${d > 0 ? "+" : "−"}${fmt(Math.abs(d))}`).padStart(8)}`);
  }
}

// --- the resolution report ----------------------------------------------------------------------

function list<T>(xs: T[], n: number, f: (x: T) => string): string {
  const shown = xs.slice(0, n).map(f).join(", ");
  return xs.length > n ? `${shown}, … (+${xs.length - n})` : shown || "none";
}

function printResolution(r: Resolution, cache: CachedEmbedder | undefined, versions: string) {
  const x = r.report;
  console.log(
    `\nResolution — ${versions} · ${fmt(x.sessions)} sessions · ${fmt(x.occurrences)} entities · ${fmt(x.relations)} relations` +
      (x.banned ? ` · ${x.banned} banned` : "")
  );
  const n = (xs: { n: number }[]) => xs.reduce((s, y) => s + y.n, 0);
  console.log(`  types   Project names off the catalog → ExternalSystem: ${x.unknownProjects.length} (${n(x.unknownProjects)} mentions): ${list(x.unknownProjects, 8, (u) => `${u.name} ×${u.n}`)}`);
  console.log(`          other types → a catalog project: ${x.toProject.length} (${n(x.toProject)}): ${list(x.toProject, 8, (u) => `${u.name} (${u.from}) ×${u.n}`)}`);
  console.log(`          one type per name: ${x.consensus.length} names (${n(x.consensus)} mentions) moved: ${list(x.consensus, 8, (u) => `${u.name} ${u.from}→${u.to} ×${u.n}`)}`);
  if (x.retypeOverrides) console.log(`          retype overrides: ${x.retypeOverrides} mentions`);
  console.log(`  keys    tech-map variants: ${x.techVariants.length} (${n(x.techVariants)}): ${list(x.techVariants, 8, (u) => `${u.name} → ${u.label} ×${u.n}`)}`);
  console.log(`          category members kept apart: ${x.techMembers.length} (${n(x.techMembers)}): ${list(x.techMembers, 10, (u) => `${u.name} ∈ ${u.labels.join("+")} ×${u.n}`)}`);
  if (x.techLists.length) console.log(`          lists dropped: ${list(x.techLists, 8, (u) => `${u.name} ×${u.n}`)}`);
  console.log(`          compact folds: ${x.compactFolds.length} (${n(x.compactFolds)}): ${list(x.compactFolds, 6, (u) => `${u.name} → ${u.into}`)}`);
  console.log(`          plural folds: ${x.pluralFolds.length} (${n(x.pluralFolds)}): ${list(x.pluralFolds, 6, (u) => `${u.name} → ${u.into}`)}`);
  console.log(`          merge overrides: ${x.overrides.applied} applied${x.overrides.missing.length ? `, not applied: ${x.overrides.missing.join("; ")}` : ""}`);
  console.log(`  units   ${Object.entries(x.units).map(([t, c]) => `${t} ${fmt(c)}`).join(" · ")}`);
  if (Object.keys(x.embed.byType).length) {
    const c = cache?.stats;
    console.log(
      `  embed   ${fmt(x.embed.texts)} texts` +
        (c ? ` (cache: ${fmt(c.hits)} hits, ${fmt(c.misses)} embedded in ${c.requests} requests, ${(c.ms / 1000).toFixed(1)} s)` : "")
    );
    console.log(`          ${"type".padEnd(15)} ${"units".padStart(6)} ${"pairs".padStart(7)} ${"merged".padStart(7)}  refused at/above the threshold`);
    for (const t of MERGE_TYPES) {
      const s = x.embed.byType[t];
      if (!s) continue;
      const o = s.outcomes;
      const refused = (["lexical", "numbers", "cooccur", "size", "seeds", "split"] as const)
        .filter((k) => o[k])
        .map((k) => `${k} ${o[k]}`)
        .join(", ");
      console.log(
        `          ${t.padEnd(15)} ${fmt(s.units).padStart(6)} ${fmt(s.pairs).padStart(7)} ${fmt((o.merged ?? 0) + (o.linked ?? 0)).padStart(7)}  ${refused || "–"}`
      );
    }
  }
  const d = x.relationsDropped;
  console.log(
    `  edges   ${fmt(x.edges.relationsKept)} relations → ${fmt(x.edges.llm)} edges (${fmt(x.edges.mentions)} quotes); dropped: ${d.endpoint} endpoint, ` +
      `${d.selfLoopExact} self-loops from exact keys, ${d.selfLoopEmbed} from embedding merges; ${fmt(x.edges.sessionMentions)} Session MENTIONS; ` +
      `${x.edges.techLinks} member links${x.edges.sameAs ? `; ${x.edges.sameAs} SAME_AS` : ""}`
  );
  if (x.selfLoops.length) {
    console.log(`          self-loops an embedding merge made: ${list(x.selfLoops, 6, (s) => `"${s.src}" ${s.rel} "${s.dst}"`)}`);
  }
  console.log(`  new Technology nodes (KEYWORD_TECH candidates, by sessions): ${list(x.newTech, 16, (t) => `${t.name} ${t.n}`)}`);
}

function printMerges(r: Resolution, params: ResolveParams, only?: MergeType) {
  const pairs = r.report.pairs.filter((p) => !only || p.type === only);
  const row = (p: PairDecision) => {
    const side = (u: PairDecision["a"]) => `"${clip(u.name, 38)}" (${u.occurrences}${u.seed ? ", seed" : ""})`;
    return [
      `  ${p.cos.toFixed(3)}  ${p.type.padEnd(14)} ${side(p.a)}  ⇄  ${side(p.b)}${p.outcome === "merged" || p.outcome === "linked" || p.outcome === "below" ? "" : `  [${p.outcome}]`}`,
      `         a: ${clip(p.a.description, 110)}`,
      `         b: ${clip(p.b.description, 110)}`,
    ].join("\n");
  };
  const scope = only ? ` (${only} only)` : "";
  const ts = (only ? [only] : [...MERGE_TYPES]).map((t) => `${t} ${params.thresholds[t]}`).join(", ");
  const merged = pairs
    .filter((p) => (p.outcome === "merged" || p.outcome === "linked") && p.cos < p.threshold + 0.04)
    .sort((a, b) => a.cos - a.threshold - (b.cos - b.threshold))
    .slice(0, 40);
  console.log(`\nMerges nearest the threshold${scope}: ${merged.length} within +0.04 (thresholds: ${ts})`);
  for (const p of merged) console.log(row(p));
  const below = pairs
    .filter((p) => p.outcome === "below" && p.cos >= p.threshold - 0.04)
    .sort((a, b) => b.cos - b.threshold - (a.cos - a.threshold))
    .slice(0, 40);
  console.log(`\nRefusals nearest the threshold${scope}: ${below.length} within −0.04`);
  for (const p of below) console.log(row(p));
  const guarded = pairs
    .filter((p) => ["lexical", "numbers", "cooccur", "size", "seeds", "split"].includes(p.outcome))
    .sort((a, b) => b.cos - a.cos)
    .slice(0, 40);
  console.log(`\nRefused at or above the threshold${scope}: ${guarded.length} shown`);
  for (const p of guarded) console.log(row(p));
}

// --- main ---------------------------------------------------------------------------------------

async function main() {
  const t0 = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  const { params } = opts;
  const db = getDb(); // initSchema → initKgSchema: the kg_* tables exist from here on
  const overrides = loadOverrides();

  const projects = db
    .prepare(
      `SELECT id, slug, name, tagline, description, group_slug, tech, first_session, last_session, session_count
       FROM projects ORDER BY id`
    )
    .all() as {
    id: number;
    slug: string;
    name: string;
    tagline: string | null;
    description: string | null;
    group_slug: string | null;
    tech: string;
    first_session: string | null;
    last_session: string | null;
    session_count: number;
  }[];
  const sessions = db
    .prepare(`SELECT id, project_id, date, slug, title, headline, tech FROM sessions ORDER BY id`)
    .all() as {
    id: number;
    project_id: number;
    date: string | null;
    slug: string | null;
    title: string | null;
    headline: string | null;
    tech: string;
  }[];
  const knowledge = db
    .prepare(`SELECT id, slug, title, content, generated_at FROM knowledge ORDER BY id`)
    .all() as { id: number; slug: string; title: string; content: string; generated_at: string | null }[];

  const bySlug = new Map(projects.map((p) => [p.slug, p]));
  for (const [fork, upstream] of Object.entries(overrides.forkOf)) {
    if (!bySlug.has(fork) || !bySlug.has(upstream)) {
      fail(`config/kg-overrides.json forkOf: "${fork}" → "${upstream}" names a project that isn't in the DB.`);
    }
  }

  const nodes: NodeRow[] = [];
  const edges: EdgeRow[] = [];
  const cands: AliasCandidate[] = [];
  const projectKey = new Map(projects.map((p) => [p.id, canonicalKey("Project", p.slug)]));

  // Knowledge link texts: extra Project aliases, and Knowledge → Project MENTIONS
  const linkTexts = new Map<number, Map<string, number>>(); // project id → link text → count
  let linksTotal = 0;
  let linksUnknown = 0;
  const linkMentions: { k: (typeof knowledge)[number]; projectId: number; count: number }[] = [];
  for (const k of knowledge) {
    const perProject = new Map<number, number>();
    for (const m of k.content.matchAll(PROJECT_LINK_RE)) {
      linksTotal++;
      const p = bySlug.get(m[2]);
      if (!p) {
        linksUnknown++;
        continue;
      }
      perProject.set(p.id, (perProject.get(p.id) ?? 0) + 1);
      const texts = linkTexts.get(p.id) ?? new Map<string, number>();
      texts.set(m[1], (texts.get(m[1]) ?? 0) + 1);
      linkTexts.set(p.id, texts);
    }
    for (const [projectId, count] of perProject) linkMentions.push({ k, projectId, count });
  }

  // Projects
  for (const p of projects) {
    const key = projectKey.get(p.id)!;
    nodes.push({
      key,
      type: "Project",
      name: p.name,
      description: p.tagline ?? p.description,
      projectId: p.id,
      refId: p.id,
      firstSeen: p.first_session,
      lastSeen: p.last_session,
      sessionCount: p.session_count,
      mentionCount: 0,
      origin: "det",
    });
    cands.push(...projectAliasCandidates({ slug: p.slug, name: p.name, groupSlug: p.group_slug }, key, linkTexts.get(p.id)));
  }

  // Technologies: a node per label in use (projects or sessions); aliases for every label, so an LLM
  // name can reach a label no project carries yet
  const techSessions = new Map<string, (typeof sessions)[number][]>();
  const sessionTech = new Map<number, Set<string>>();
  for (const s of sessions) {
    const labels = new Set(parseList(s.tech));
    sessionTech.set(s.id, labels);
    for (const l of labels) techSessions.set(l, [...(techSessions.get(l) ?? []), s]);
  }
  const labelsInUse = new Set<string>(techSessions.keys());
  for (const p of projects) for (const l of parseList(p.tech)) labelsInUse.add(l);
  const known = new Set(TECH_LABELS);
  const strays = [...labelsInUse].filter((l) => !known.has(l));
  if (strays.length) console.warn(`[graph] tech labels not in TECH_LABELS (kept): ${strays.join(", ")}`);
  const keywordsByLabel = new Map<string, string[]>();
  for (const [re, label] of KEYWORD_TECH) keywordsByLabel.set(label, [...(keywordsByLabel.get(label) ?? []), ...regexSurfaces(re)]);
  const techKey = new Map<string, string>();
  for (const label of [...new Set([...TECH_LABELS, ...labelsInUse])].sort()) {
    const key = canonicalKey("Technology", label);
    techKey.set(label, key);
    cands.push(...techAliasCandidates(label, key, keywordsByLabel.get(label) ?? []));
    if (!labelsInUse.has(label)) continue;
    const ss = techSessions.get(label) ?? [];
    const { first, last } = minMax(ss.map((s) => s.date));
    nodes.push({
      key,
      type: "Technology",
      name: label,
      description: null,
      projectId: null,
      refId: null,
      firstSeen: first,
      lastSeen: last,
      sessionCount: ss.length,
      mentionCount: 0,
      origin: "det",
    });
  }

  // Config seeds (ExternalSystem …): identities the LLM layer may materialise
  const configSeeds: SeedNode[] = [];
  for (const [type, names] of Object.entries(overrides.seeds) as [EntityType, string[]][]) {
    for (const name of names ?? []) {
      const key = canonicalKey(type, name);
      configSeeds.push({ key, type, name, description: null, projectId: null });
      cands.push({ key, nodeKey: key, surface: name, tier: TIER.seed, n: 1 });
    }
  }

  // Knowledge docs
  const knowledgeKey = new Map<number, string>();
  for (const k of knowledge) {
    const key = canonicalKey("Knowledge", k.slug);
    knowledgeKey.set(k.id, key);
    nodes.push({
      key,
      type: "Knowledge",
      name: k.title,
      description: null,
      projectId: null,
      refId: k.id,
      firstSeen: k.generated_at,
      lastSeen: k.generated_at,
      sessionCount: 0,
      mentionCount: 0,
      origin: "det",
    });
  }

  // Sessions
  for (const s of sessions) {
    const key = canonicalKey("Session", String(s.id));
    nodes.push({
      key,
      type: "Session",
      name: s.title ?? s.slug ?? `Session ${s.id}`,
      description: s.headline,
      projectId: s.project_id,
      refId: s.id,
      firstSeen: s.date,
      lastSeen: s.date,
      sessionCount: 1,
      mentionCount: 0,
      origin: "det",
    });
    edges.push({
      src: key,
      dst: projectKey.get(s.project_id)!,
      rel: "IN_PROJECT",
      source: "fk",
      weight: 1,
      evidence: 1,
      firstSeen: s.date,
      lastSeen: s.date,
      mentions: [],
    });
  }

  // tech: Project USES Technology
  const sessionsByProject = new Map<number, (typeof sessions)[number][]>();
  for (const s of sessions) sessionsByProject.set(s.project_id, [...(sessionsByProject.get(s.project_id) ?? []), s]);
  let techLabelSum = 0;
  for (const p of projects) {
    const labels = [...new Set(parseList(p.tech))].sort();
    techLabelSum += labels.length;
    for (const label of labels) {
      const carrying = (sessionsByProject.get(p.id) ?? []).filter((s) => sessionTech.get(s.id)!.has(label));
      const { first, last } = minMax(carrying.map((s) => s.date));
      edges.push({
        src: projectKey.get(p.id)!,
        dst: techKey.get(label)!,
        rel: "USES",
        source: "tech",
        weight: 1 + carrying.length,
        evidence: carrying.length,
        firstSeen: first,
        lastSeen: last,
        sessionIds: new Set(carrying.map((s) => s.id)),
        mentions: [],
      });
    }
  }

  // group: SIBLING_OF both ways
  const groups = new Map<string, number[]>();
  for (const p of projects) if (p.group_slug) groups.set(p.group_slug, [...(groups.get(p.group_slug) ?? []), p.id]);
  let siblingExpected = 0;
  for (const ids of groups.values()) {
    siblingExpected += ids.length * (ids.length - 1);
    for (const a of ids) {
      for (const b of ids) {
        if (a === b) continue;
        edges.push({
          src: projectKey.get(a)!,
          dst: projectKey.get(b)!,
          rel: "SIBLING_OF",
          source: "group",
          weight: 1,
          evidence: 0,
          firstSeen: null,
          lastSeen: null,
          mentions: [],
        });
      }
    }
  }

  // fork: FORK_OF (fork → upstream)
  for (const [fork, upstream] of Object.entries(overrides.forkOf)) {
    edges.push({
      src: projectKey.get(bySlug.get(fork)!.id)!,
      dst: projectKey.get(bySlug.get(upstream)!.id)!,
      rel: "FORK_OF",
      source: "fork",
      weight: 1,
      evidence: 0,
      firstSeen: null,
      lastSeen: null,
      mentions: [],
    });
  }

  // link: Knowledge MENTIONS Project
  for (const { k, projectId, count } of linkMentions) {
    edges.push({
      src: knowledgeKey.get(k.id)!,
      dst: projectKey.get(projectId)!,
      rel: "MENTIONS",
      source: "link",
      weight: count,
      evidence: count,
      firstSeen: k.generated_at,
      lastSeen: k.generated_at,
      mentions: [],
    });
  }
  const detEdges = [...edges];
  const { aliases: seedAliases, ambiguous } = pickAliases(cands);

  // --- the LLM layer ------------------------------------------------------------------------------
  const rawRows = db
    .prepare(
      `SELECT r.session_id, r.prompt_version, r.json, r.dropped_relations, s.project_id, s.date
       FROM kg_raw r JOIN sessions s ON s.id = r.session_id
       WHERE r.model IS NOT NULL ORDER BY r.session_id`
    )
    .all() as { session_id: number; prompt_version: string; json: string; dropped_relations: number; project_id: number; date: string | null }[];
  const versions = [...new Set(rawRows.map((r) => r.prompt_version))].sort().join(",") || "none";
  if (versions.includes(",")) console.warn(`[graph] kg_raw mixes prompt versions (${versions}): graph:extract hasn't finished a re-extraction`);
  let proposed = 0;
  let quoteDrops = 0;
  const extractions: SessionExtraction[] = rawRows.map((r) => {
    const x = JSON.parse(r.json) as StoredExtraction;
    proposed += x.stats?.relationsIn ?? 0;
    quoteDrops += r.dropped_relations;
    return { sessionId: r.session_id, projectId: r.project_id, date: r.date, extraction: x };
  });
  const seeds: SeedNode[] = [
    ...projects.map((p) => ({
      key: projectKey.get(p.id)!,
      type: "Project" as const,
      name: p.name,
      description: p.tagline ?? p.description,
      projectId: p.id,
    })),
    ...[...techKey].map(([label, key]) => ({ key, type: "Technology" as const, name: label, description: null, projectId: null })),
    ...configSeeds,
  ];
  const input = {
    seeds,
    aliases: seedAliases,
    projects: projects.map((p) => ({ id: p.id, slug: p.slug, name: p.name, sessionCount: p.session_count })),
    sessions: extractions,
    overrides,
    keywordTech: KEYWORD_TECH,
  };

  let res: Resolution | undefined;
  let base: Resolution | undefined;
  let cache: CachedEmbedder | undefined;
  if (!opts.noLlm && extractions.length) {
    cache = cachedEmbedder({ path: CACHE_PATH, log: (l) => console.log(l) });
    res = await resolveGraph(input, params, params.embedMerge ? cache.embed : undefined);
    if (opts.changed.length) {
      // the same resolution with the defaults, for the side-by-side (offline when the cache is warm)
      const offline = cachedEmbedder({ path: CACHE_PATH, cacheOnly: !params.embedMerge, log: (l) => console.log(l) });
      try {
        base = await resolveGraph(input, DEFAULT_PARAMS, offline.embed);
      } catch (e) {
        console.warn(`[graph] no side-by-side: ${(e as Error).message}`);
      } finally {
        offline.close();
      }
    }
  }

  // --- merge the LLM layer into the deterministic one --------------------------------------------
  const nodeByKey = new Map(nodes.map((n) => [n.key, n]));
  let tidied = 0; // a session title can carry an @ too, and no node name may (the resolver cleans its own)
  for (const n of nodes) {
    if (!n.name.includes("@")) continue;
    n.name = cleanDisplayName(n.name);
    tidied++;
  }
  const detNodes = nodes.length;
  const edgeByKey = new Map(edges.map((e) => [`${e.src}|${e.rel}|${e.dst}`, e]));
  let confirmed = 0;
  if (res) {
    for (const rn of res.nodes) {
      const det = nodeByKey.get(rn.key);
      if (det) {
        det.mentionCount = rn.mentions;
        det.description ??= rn.description;
        continue;
      }
      const row: NodeRow = {
        key: rn.key,
        type: rn.type,
        name: rn.name,
        description: rn.description,
        projectId: rn.projectId,
        refId: null,
        firstSeen: rn.firstSeen,
        lastSeen: rn.lastSeen,
        sessionCount: rn.sessions.length,
        mentionCount: rn.mentions,
        origin: rn.seed ? "seed" : "llm",
      };
      nodes.push(row);
      nodeByKey.set(row.key, row);
    }
    for (const re of res.edges) {
      const k = `${re.src}|${re.rel}|${re.dst}`;
      const det = edgeByKey.get(k);
      if (det) {
        // an LLM relation that repeats a tech edge: its quotes join the edge, its sessions the evidence
        for (const s of re.sessions) det.sessionIds?.add(s);
        det.mentions.push(...re.mentions);
        if (det.sessionIds) {
          det.evidence = det.sessionIds.size;
          det.weight = 1 + det.evidence;
        }
        const { first, last } = minMax([det.firstSeen, det.lastSeen, re.firstSeen, re.lastSeen]);
        det.firstSeen = first;
        det.lastSeen = last;
        confirmed++;
        continue;
      }
      const evidence = re.source === "llm" && re.rel !== "MENTIONS" ? re.sessions.length : re.rel === "MENTIONS" ? 1 : 0;
      const row: EdgeRow = { ...re, evidence, mentions: re.mentions };
      edges.push(row);
      edgeByKey.set(k, row);
    }
  }
  const missingEnds = edges.filter((e) => !nodeByKey.has(e.src) || !nodeByKey.has(e.dst));
  if (missingEnds.length) fail(`[graph] ${missingEnds.length} edges name a node that doesn't exist, e.g. ${missingEnds[0].src} → ${missingEnds[0].dst}`);

  // aliases: the seed aliases of the nodes that exist, plus every key the LLM layer resolved
  const aliasRows = new Map<string, { nodeKey: string; surface: string; how: string; n: number }>();
  for (const a of seedAliases.values()) {
    if (nodeByKey.has(a.nodeKey)) aliasRows.set(a.key, { nodeKey: a.nodeKey, surface: a.surface, how: "seed", n: a.n });
  }
  for (const a of res?.aliases ?? []) {
    const row = aliasRows.get(a.key);
    if (row) row.n += a.n;
    else aliasRows.set(a.key, { nodeKey: a.nodeKey, surface: a.surface, how: a.how, n: a.n });
  }

  // --- write ------------------------------------------------------------------------------------
  const builtAt = new Date().toISOString();
  const insNode = db.prepare(
    `INSERT INTO kg_nodes(type, name, canonical_key, description, project_id, ref_id, first_seen, last_seen,
                          mention_count, session_count, degree)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
  );
  const insAlias = db.prepare(`INSERT INTO kg_aliases(alias_key, node_id, surface, how, n) VALUES (?, ?, ?, ?, ?)`);
  const insEdge = db.prepare(
    `INSERT INTO kg_edges(src, dst, rel, source, weight, evidence_count, first_seen, last_seen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insMention = db.prepare(`INSERT INTO kg_mentions(edge_id, node_id, session_id, quote, field) VALUES (?, ?, ?, ?, ?)`);
  const setMeta = db.prepare(
    `INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  );
  const kgParams = {
    llm: !!res,
    thresholds: params.thresholds,
    lexicalGuard: params.lexicalGuard,
    cooccurGuard: params.cooccurGuard,
    embedRecipe: params.embedRecipe,
    projectScope: params.projectScope,
    techMap: params.techMap,
    techMapMembers: params.techMapMembers,
    linkNotMerge: params.linkNotMerge,
    embedMerge: params.embedMerge,
    topK: params.topK,
    maxClusterUnits: params.maxClusterUnits,
    embedModel: cache?.model ?? null,
    embedDims: cache?.dims ?? null,
    knobs: opts.changed,
  };
  let mentionRows = 0;

  db.transaction(() => {
    db.exec(`DELETE FROM kg_mentions; DELETE FROM kg_edges; DELETE FROM kg_aliases; DELETE FROM kg_nodes;`);
    const id = new Map<string, number>();
    for (const n of nodes) {
      const r = insNode.run(
        n.type,
        n.name,
        n.key,
        n.description,
        n.projectId,
        n.refId,
        n.firstSeen,
        n.lastSeen,
        n.mentionCount,
        n.sessionCount
      );
      id.set(n.key, Number(r.lastInsertRowid));
    }
    for (const [aliasKey, a] of [...aliasRows].sort((x, y) => x[0].localeCompare(y[0]))) {
      insAlias.run(aliasKey, id.get(a.nodeKey)!, a.surface, a.how, a.n);
    }
    for (const e of edges) {
      const r = insEdge.run(id.get(e.src)!, id.get(e.dst)!, e.rel, e.source, e.weight, e.evidence, e.firstSeen, e.lastSeen);
      const edgeId = Number(r.lastInsertRowid);
      for (const m of e.mentions) {
        insMention.run(edgeId, null, m.sessionId, m.quote, m.field);
        mentionRows++;
      }
    }
    for (const m of res?.nodeMentions ?? []) {
      insMention.run(null, id.get(m.nodeKey)!, m.sessionId, null, null);
      mentionRows++;
    }
    // degree: distinct neighbours over edges between entity nodes; documents (Session,
    // Knowledge) neither count nor get one, so a project's 200 sessions don't swamp it
    db.exec(`
      UPDATE kg_nodes SET degree = COALESCE((
        SELECT COUNT(DISTINCT CASE WHEN e.src = kg_nodes.id THEN e.dst ELSE e.src END)
        FROM kg_edges e
        JOIN kg_nodes a ON a.id = e.src
        JOIN kg_nodes b ON b.id = e.dst
        WHERE (e.src = kg_nodes.id OR e.dst = kg_nodes.id)
          AND a.type NOT IN ('Session', 'Knowledge') AND b.type NOT IN ('Session', 'Knowledge')
      ), 0);
    `);
    rebuildKgFts(db);
    setMeta.run("kg_built_at", builtAt);
    setMeta.run("kg_nodes", String(nodes.length));
    setMeta.run("kg_edges", String(edges.length));
    setMeta.run("kg_prompt_version", res ? versions : "none");
    setMeta.run("kg_params", JSON.stringify(kgParams));
  })();
  cache?.close();

  if (res) {
    const keepPair = (p: PairDecision) => p.outcome !== "below" || p.cos >= p.threshold - 0.05;
    fs.writeFileSync(
      REPORT_PATH,
      JSON.stringify({ builtAt, params: kgParams, report: { ...res.report, pairs: res.report.pairs.filter(keepPair) } }, null, 1)
    );
  }

  // --- report -----------------------------------------------------------------------------------
  const q = <T>(sql: string) => db.prepare(sql).all() as T[];
  const one = <T>(sql: string) => db.prepare(sql).get() as T;
  const count = (sql: string) => one<{ n: number }>(sql).n;

  console.log(
    `\ngraph:build — ${fmt(nodes.length)} nodes, ${fmt(edges.length)} edges, ${fmt(mentionRows)} mentions in ${((Date.now() - t0) / 1000).toFixed(1)} s` +
      (opts.changed.length ? `  [knobs: ${opts.changed.join(" ")}]` : "")
  );
  if (res) printResolution(res, cache, versions);

  const origins = new Map<string, Map<Origin, number>>();
  for (const n of nodes) {
    const m = origins.get(n.type) ?? new Map<Origin, number>();
    m.set(n.origin, (m.get(n.origin) ?? 0) + 1);
    origins.set(n.type, m);
  }
  console.log(`\nNodes by type    ${"all".padStart(6)} ${"det".padStart(6)} ${"seed".padStart(6)} ${"llm".padStart(6)}`);
  for (const [type, m] of [...origins].sort((a, b) => [...b[1].values()].reduce((s, x) => s + x, 0) - [...a[1].values()].reduce((s, x) => s + x, 0))) {
    const total = [...m.values()].reduce((s, x) => s + x, 0);
    console.log(
      `  ${type.padEnd(14)} ${fmt(total).padStart(6)} ${fmt(m.get("det") ?? 0).padStart(6)} ${fmt(m.get("seed") ?? 0).padStart(6)} ${fmt(m.get("llm") ?? 0).padStart(6)}`
    );
  }
  console.log("\nEdges by rel × source");
  for (const r of q<{ rel: string; source: string; n: number; w: number; ev: number }>(
    `SELECT rel, source, COUNT(*) n, SUM(weight) w, SUM(evidence_count) ev FROM kg_edges GROUP BY rel, source ORDER BY n DESC`
  )) {
    console.log(`  ${r.rel.padEnd(12)} ${r.source.padEnd(6)} ${fmt(r.n).padStart(7)}  Σweight ${fmt(Math.round(r.w * 1000) / 1000)}  Σevidence ${fmt(r.ev)}`);
  }
  if (confirmed) console.log(`  (${confirmed} LLM relations repeat a tech edge: their quotes and sessions joined it)`);

  console.log("\nAliases by how                rows   Σn");
  for (const r of q<{ how: string; n: number; s: number }>(
    `SELECT CASE WHEN how LIKE 'embed:%' THEN 'embed:*' ELSE how END how, COUNT(*) n, SUM(n) s FROM kg_aliases GROUP BY 1 ORDER BY n DESC`
  )) {
    console.log(`  ${r.how.padEnd(26)} ${fmt(r.n).padStart(6)} ${fmt(r.s).padStart(6)}`);
  }
  const bands = q<{ band: string; n: number }>(
    `SELECT CASE WHEN c >= 0.95 THEN '≥ 0.95' WHEN c >= 0.92 THEN '0.92–0.95' WHEN c >= 0.90 THEN '0.90–0.92'
                 WHEN c >= 0.88 THEN '0.88–0.90' ELSE '< 0.88' END band, COUNT(*) n
     FROM (SELECT CAST(substr(how, 7) AS REAL) c FROM kg_aliases WHERE how LIKE 'embed:%') GROUP BY 1 ORDER BY 1 DESC`
  );
  if (bands.length) console.log(`  embed:* by cosine: ${bands.map((b) => `${b.band} ${b.n}`).join(" · ")}`);
  console.log(`Aliases: ${fmt(aliasRows.size)} (${ambiguous.length} seed aliases claimed by two nodes, dropped: ${list(ambiguous, 6, (a) => a.key)})`);

  const llmKeys = new Set(nodes.filter((n) => n.origin === "llm").map((n) => n.key));
  if (llmKeys.size) {
    const isolated = q<{ canonical_key: string }>(`SELECT canonical_key FROM kg_nodes WHERE degree = 0`).filter((r) =>
      llmKeys.has(r.canonical_key)
    ).length;
    console.log(`\nIsolated LLM nodes (no edge to another entity): ${fmt(isolated)} of ${fmt(llmKeys.size)} (${pct(isolated, llmKeys.size)})`);
  }
  if (res) {
    console.log(
      `Quote-verified: ${pct(proposed - quoteDrops, proposed)} of the ${fmt(proposed)} relations the model proposed (${fmt(quoteDrops)} failed verifyQuote in graph:extract)`
    );
  }

  console.log("\nTop 20 by degree (entity edges only)");
  for (const r of q<{ type: string; name: string; degree: number; session_count: number; mention_count: number }>(
    `SELECT type, name, degree, session_count, mention_count FROM kg_nodes
     WHERE type NOT IN ('Session', 'Knowledge') ORDER BY degree DESC, session_count DESC, name LIMIT 20`
  )) {
    console.log(
      `  ${String(r.degree).padStart(5)}  ${r.type.padEnd(14)} ${clip(r.name, 46).padEnd(46)} ${fmt(r.session_count).padStart(5)} sessions ${fmt(r.mention_count).padStart(5)} mentions`
    );
  }
  console.log("Top 20 by degree, projects aside (a project's own components, decisions and problems make it a hub by construction)");
  const aside = q<{ type: string; name: string; degree: number; session_count: number; mention_count: number }>(
    `SELECT type, name, degree, session_count, mention_count FROM kg_nodes
     WHERE type NOT IN ('Session', 'Knowledge', 'Project') ORDER BY degree DESC, session_count DESC, name LIMIT 20`
  );
  for (let i = 0; i < aside.length; i += 4) {
    console.log(`  ${aside.slice(i, i + 4).map((r) => `${clip(r.name, 22)} ${r.degree}`.padEnd(30)).join(" ")}`);
  }
  console.log("Top 5 by degree, per entity type");
  for (const t of ENTITY_TYPES) {
    const top = q<{ name: string; degree: number }>(
      `SELECT name, degree FROM kg_nodes WHERE type = '${t}' ORDER BY degree DESC, session_count DESC, name LIMIT 5`
    );
    if (top.length) console.log(`  ${t.padEnd(14)} ${top.map((r) => `${clip(r.name, 30)} ${r.degree}`).join(" · ")}`);
  }

  if (res && opts.reportMerges) printMerges(res, params, opts.reportType);
  if (res && base) printComparison(opts.changed.join(" "), base, res, detEdges);
  if (res) console.log(`\nFull report: ${path.relative(process.cwd(), REPORT_PATH)} (npm run lab:kg-merges)`);

  // --- self-check against the source tables -------------------------------------------------------
  const labelNodes = nodes.filter((n) => n.type === "Technology" && techKey.get(n.name) === n.key).length;
  const materialisedLabels = new Set([...labelsInUse, ...(res?.nodes ?? []).filter((n) => n.type === "Technology" && n.seed).map((n) => n.name)]);
  const checks: [string, number, number][] = [
    ["Project nodes = projects", count(`SELECT COUNT(*) n FROM kg_nodes WHERE type='Project'`), projects.length],
    ["Technology label nodes = labels in use ∪ named", labelNodes, materialisedLabels.size],
    ["Knowledge nodes = knowledge", count(`SELECT COUNT(*) n FROM kg_nodes WHERE type='Knowledge'`), knowledge.length],
    ["Session nodes = sessions", count(`SELECT COUNT(*) n FROM kg_nodes WHERE type='Session'`), sessions.length],
    ["tech USES = Σ labels over projects", count(`SELECT COUNT(*) n FROM kg_edges WHERE source='tech' AND rel='USES'`), techLabelSum],
    ["SIBLING_OF = Σ n(n−1) over groups", count(`SELECT COUNT(*) n FROM kg_edges WHERE rel='SIBLING_OF'`), siblingExpected],
    ["FORK_OF = forkOf entries", count(`SELECT COUNT(*) n FROM kg_edges WHERE rel='FORK_OF'`), Object.keys(overrides.forkOf).length],
    [
      "link MENTIONS Σweight = knowledge links",
      count(`SELECT COALESCE(SUM(weight), 0) n FROM kg_edges WHERE rel='MENTIONS' AND source='link'`),
      linksTotal - linksUnknown,
    ],
    ["IN_PROJECT = sessions", count(`SELECT COUNT(*) n FROM kg_edges WHERE rel='IN_PROJECT'`), sessions.length],
    ["kg_nodes_fts rows = nodes", count(`SELECT COUNT(*) n FROM kg_nodes_fts`), nodes.length],
    ["kg_mentions rows = quotes + node mentions", count(`SELECT COUNT(*) n FROM kg_mentions`), mentionRows],
    ["names with an @", count(`SELECT COUNT(*) n FROM kg_nodes WHERE name LIKE '%@%'`), 0],
  ];
  if (res) {
    const x = res.report;
    const d = x.relationsDropped;
    checks.push(
      ["relations = kept + dropped", x.relations, x.edges.relationsKept + d.endpoint + d.selfLoopExact + d.selfLoopEmbed],
      ["nodes = deterministic + LLM-added", count(`SELECT COUNT(*) n FROM kg_nodes`), detNodes + nodes.filter((n) => n.origin !== "det").length]
    );
  }
  console.log(
    `\nChecks (${linksTotal} knowledge links, ${linksUnknown} to unknown slugs; groups: ${[...groups]
      .map(([g, ids]) => `${g}×${ids.length}`)
      .join(", ")}${tidied ? `; ${tidied} names lost an @` : ""})`
  );
  let bad = 0;
  for (const [label, got, want] of checks) {
    const ok = got === want;
    if (!ok) bad++;
    console.log(`  ${ok ? "✓" : "✗"} ${label.padEnd(44)} ${fmt(got)}${ok ? "" : `  (expected ${fmt(want)})`}`);
  }
  if (bad) fail(`\n${bad} check(s) failed.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? (e.stack ?? e.message) : e);
  process.exit(1);
});
