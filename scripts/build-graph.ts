/**
 * The knowledge graph's build step (`npm run graph:build`). This session's layer is fully
 * deterministic: every node and edge comes from a DB row or a config file, none from an LLM.
 *
 *   nodes  Project (one per projects row; aliases: slug, name, group, knowledge link texts)
 *          Technology (one per tech label in use; aliases: the label and its tech.ts keywords)
 *          Knowledge (one per knowledge doc, ref_id = knowledge.id)
 *          Session (one per session, ref_id = sessions.id)
 *   edges  tech   Project → Technology  USES        weight 1 + the project's sessions carrying the label
 *          group  Project ↔ Project     SIBLING_OF  both directions, per config/portfolio.json group
 *          fork   Project → Project     FORK_OF     config/kg-overrides.json forkOf (fork → upstream)
 *          link   Knowledge → Project   MENTIONS    weight = [Name](/projects/slug) links in the doc
 *          fk     Session → Project     IN_PROJECT
 *
 * One transaction wipes kg_mentions / kg_edges / kg_aliases / kg_nodes (never kg_raw, the
 * LLM's replies) and rebuilds them, then degree, kg_nodes_fts and meta.kg_*. Same DB in, same
 * graph out. It checks its own counts against the source tables and exits 1 on a mismatch.
 * See docs/lab/06-knowledge-graphs.md.
 *
 * Usage: npm run graph:build
 */
import fs from "fs";
import path from "path";
import { getDb } from "../src/lib/db";
import { rebuildKgFts } from "../src/lib/kg/schema";
import { canonicalKey } from "../src/lib/kg/norm";
import type { EdgeSource, NodeType, Rel } from "../src/lib/kg/types";
import { KEYWORD_TECH, TECH_LABELS } from "../src/lib/tech";
import { PROJECT_LINK_RE } from "../src/lib/copilot/shared";

// --- overrides --------------------------------------------------------------------------------

interface Overrides {
  merge: unknown[];
  split: unknown[];
  retype: Record<string, string>;
  ban: string[];
  forkOf: Record<string, string>;
  seeds: Partial<Record<NodeType, string[]>>;
}

const OVERRIDES_PATH = path.join(process.cwd(), "config", "kg-overrides.json");

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function loadOverrides(): Overrides {
  const o = JSON.parse(fs.readFileSync(OVERRIDES_PATH, "utf8")) as Partial<Overrides>;
  return {
    merge: o.merge ?? [],
    split: o.split ?? [],
    retype: o.retype ?? {},
    ban: o.ban ?? [],
    forkOf: o.forkOf ?? {},
    seeds: o.seeds ?? {},
  };
}

// --- tech keywords → alias surfaces -----------------------------------------------------------

/**
 * The literal strings a KEYWORD_TECH regex matches, as far as they can be listed: `\b` dropped,
 * `\.` a dot, `.` a space, `x?` and `(a|b)?` both ways, `(a|b)` each way. `/\bnext\.?js\b/`
 * gives "next.js" and "nextjs"; `/\bargo ?cd\b/` gives "argo cd" and "argocd".
 */
function regexSurfaces(re: RegExp): string[] {
  const src = re.source;
  let i = 0;
  const product = (a: string[], b: string[]) => a.flatMap((x) => b.map((y) => x + y)).slice(0, 32);

  function alternation(): string[] {
    const out: string[] = [];
    for (;;) {
      out.push(...sequence());
      if (src[i] === "|") {
        i++;
        continue;
      }
      return out;
    }
  }

  function sequence(): string[] {
    let acc = [""];
    while (i < src.length && src[i] !== "|" && src[i] !== ")") {
      let item: string[];
      const c = src[i];
      if (c === "\\") {
        const e = src[i + 1];
        i += 2;
        item = e === "b" ? [""] : e === "s" ? [" "] : [e];
      } else if (c === "(") {
        i++;
        if (src.startsWith("?:", i)) i += 2;
        item = alternation();
        i++; // ')'
      } else if (c === ".") {
        i++;
        item = [" "];
      } else {
        i++;
        item = [c];
      }
      if (src[i] === "?") {
        i++;
        item = [...item, ""];
      }
      acc = product(acc, item);
    }
    return acc;
  }

  return [...new Set(alternation().map((s) => s.replace(/\s+/g, " ").trim()))].filter((s) => s.length >= 2);
}

// --- in-memory graph --------------------------------------------------------------------------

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
}

/** An alias candidate. Lower tier wins a contested alias key; a tie between two nodes drops it. */
interface AliasCand {
  nodeKey: string;
  surface: string;
  tier: number;
  n: number;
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

function main() {
  const t0 = Date.now();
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
  const aliases = new Map<string, AliasCand[]>();
  const addAlias = (type: NodeType, surface: string, nodeKey: string, tier: number, n = 1) => {
    const key = canonicalKey(type, surface);
    if (key.endsWith(":")) return; // normalised to nothing (an emoji, say)
    const list = aliases.get(key) ?? [];
    list.push({ nodeKey, surface, tier, n });
    aliases.set(key, list);
  };

  // Projects
  const projectKey = new Map<number, string>();
  for (const p of projects) {
    const key = canonicalKey("Project", p.slug);
    projectKey.set(p.id, key);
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
    });
    addAlias("Project", p.slug, key, 0);
    addAlias("Project", p.name, key, 1);
    if (p.group_slug) addAlias("Project", p.group_slug, key, 2);
  }

  // Knowledge link texts: extra Project aliases, and Knowledge → Project MENTIONS
  const linkCounts = new Map<string, Map<string, number>>(); // project key → link text → count
  let linksTotal = 0;
  let linksUnknown = 0;
  const mentions: { k: (typeof knowledge)[number]; projectId: number; count: number }[] = [];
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
      const pk = projectKey.get(p.id)!;
      const texts = linkCounts.get(pk) ?? new Map<string, number>();
      texts.set(m[1], (texts.get(m[1]) ?? 0) + 1);
      linkCounts.set(pk, texts);
    }
    for (const [projectId, count] of perProject) mentions.push({ k, projectId, count });
  }
  for (const [pk, texts] of linkCounts) {
    for (const [text, n] of [...texts].sort((a, b) => a[0].localeCompare(b[0]))) addAlias("Project", text, pk, 3, n);
  }

  // Technologies: every label in use, from projects or sessions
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
  for (const [re, label] of KEYWORD_TECH) {
    keywordsByLabel.set(label, [...(keywordsByLabel.get(label) ?? []), ...regexSurfaces(re)]);
  }
  const techKey = new Map<string, string>();
  for (const label of [...labelsInUse].sort()) {
    const key = canonicalKey("Technology", label);
    techKey.set(label, key);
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
    });
    addAlias("Technology", label, key, 0);
    for (const kw of keywordsByLabel.get(label) ?? []) addAlias("Technology", kw, key, 1);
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
    });
  }

  // link: Knowledge MENTIONS Project
  for (const { k, projectId, count } of mentions) {
    edges.push({
      src: knowledgeKey.get(k.id)!,
      dst: projectKey.get(projectId)!,
      rel: "MENTIONS",
      source: "link",
      weight: count,
      evidence: count,
      firstSeen: k.generated_at,
      lastSeen: k.generated_at,
    });
  }

  // --- write ------------------------------------------------------------------------------------
  const ambiguous: string[] = [];
  const builtAt = new Date().toISOString();
  const insNode = db.prepare(
    `INSERT INTO kg_nodes(type, name, canonical_key, description, project_id, ref_id, first_seen, last_seen,
                          mention_count, session_count, degree)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)`
  );
  const insAlias = db.prepare(`INSERT INTO kg_aliases(alias_key, node_id, surface, how, n) VALUES (?, ?, ?, 'seed', ?)`);
  const insEdge = db.prepare(
    `INSERT INTO kg_edges(src, dst, rel, source, weight, evidence_count, first_seen, last_seen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const setMeta = db.prepare(
    `INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  );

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
        n.sessionCount
      );
      id.set(n.key, Number(r.lastInsertRowid));
    }
    for (const [aliasKey, cands] of [...aliases].sort((a, b) => a[0].localeCompare(b[0]))) {
      const top = Math.min(...cands.map((c) => c.tier));
      const winners = cands.filter((c) => c.tier === top);
      if (new Set(winners.map((c) => c.nodeKey)).size > 1) {
        ambiguous.push(`${aliasKey} (${[...new Set(winners.map((c) => c.nodeKey))].join(", ")})`);
        continue;
      }
      const nodeKey = winners[0].nodeKey;
      const n = cands.filter((c) => c.nodeKey === nodeKey).reduce((sum, c) => sum + c.n, 0);
      insAlias.run(aliasKey, id.get(nodeKey)!, winners[0].surface, n);
    }
    for (const e of edges) {
      insEdge.run(id.get(e.src)!, id.get(e.dst)!, e.rel, e.source, e.weight, e.evidence, e.firstSeen, e.lastSeen);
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
  })();

  // --- report -----------------------------------------------------------------------------------
  const q = <T>(sql: string) => db.prepare(sql).all() as T[];
  const one = <T>(sql: string) => db.prepare(sql).get() as T;

  console.log(`graph:build — ${nodes.length} nodes, ${edges.length} edges in ${Date.now() - t0} ms\n`);
  console.log("Nodes by type");
  for (const r of q<{ type: string; n: number }>(`SELECT type, COUNT(*) n FROM kg_nodes GROUP BY type ORDER BY n DESC`)) {
    console.log(`  ${r.type.padEnd(14)} ${String(r.n).padStart(6)}`);
  }
  console.log("\nEdges by rel × source");
  for (const r of q<{ rel: string; source: string; n: number; w: number }>(
    `SELECT rel, source, COUNT(*) n, SUM(weight) w FROM kg_edges GROUP BY rel, source ORDER BY n DESC`
  )) {
    console.log(`  ${r.rel.padEnd(12)} ${r.source.padEnd(6)} ${String(r.n).padStart(6)}  Σweight ${r.w}`);
  }
  const aliasStats = one<{ n: number }>(`SELECT COUNT(*) n FROM kg_aliases`);
  console.log(`\nAliases: ${aliasStats.n} (${ambiguous.length} ambiguous, dropped)`);
  for (const a of ambiguous) console.log(`  ✗ ${a}`);

  console.log("\nTop 20 by degree (entity edges only)");
  for (const r of q<{ type: string; name: string; degree: number; session_count: number }>(
    `SELECT type, name, degree, session_count FROM kg_nodes
     WHERE type NOT IN ('Session', 'Knowledge') ORDER BY degree DESC, session_count DESC, name LIMIT 20`
  )) {
    console.log(
      `  ${String(r.degree).padStart(4)}  ${r.type.padEnd(11)} ${r.name.slice(0, 48).padEnd(48)} ${r.session_count} sessions`
    );
  }

  // --- self-check against the source tables -----------------------------------------------------
  const count = (sql: string) => one<{ n: number }>(sql).n;
  const checks: [string, number, number][] = [
    ["Project nodes = projects", count(`SELECT COUNT(*) n FROM kg_nodes WHERE type='Project'`), projects.length],
    ["Technology nodes = labels in use", count(`SELECT COUNT(*) n FROM kg_nodes WHERE type='Technology'`), labelsInUse.size],
    ["Knowledge nodes = knowledge", count(`SELECT COUNT(*) n FROM kg_nodes WHERE type='Knowledge'`), knowledge.length],
    ["Session nodes = sessions", count(`SELECT COUNT(*) n FROM kg_nodes WHERE type='Session'`), sessions.length],
    ["tech USES = Σ labels over projects", count(`SELECT COUNT(*) n FROM kg_edges WHERE source='tech'`), techLabelSum],
    ["SIBLING_OF = Σ n(n−1) over groups", count(`SELECT COUNT(*) n FROM kg_edges WHERE rel='SIBLING_OF'`), siblingExpected],
    ["FORK_OF = forkOf entries", count(`SELECT COUNT(*) n FROM kg_edges WHERE rel='FORK_OF'`), Object.keys(overrides.forkOf).length],
    [
      "MENTIONS Σweight = knowledge links",
      count(`SELECT COALESCE(SUM(weight), 0) n FROM kg_edges WHERE rel='MENTIONS'`),
      linksTotal - linksUnknown,
    ],
    ["IN_PROJECT = sessions", count(`SELECT COUNT(*) n FROM kg_edges WHERE rel='IN_PROJECT'`), sessions.length],
    ["kg_nodes_fts rows = nodes", count(`SELECT COUNT(*) n FROM kg_nodes_fts`), nodes.length],
  ];
  console.log(`\nChecks (${linksTotal} knowledge links, ${linksUnknown} to unknown slugs; groups: ${[...groups]
    .map(([g, ids]) => `${g}×${ids.length}`)
    .join(", ")})`);
  let bad = 0;
  for (const [label, got, want] of checks) {
    const ok = got === want;
    if (!ok) bad++;
    console.log(`  ${ok ? "✓" : "✗"} ${label.padEnd(36)} ${got}${ok ? "" : `  (expected ${want})`}`);
  }
  if (bad) fail(`\n${bad} check(s) failed.`);
}

main();
