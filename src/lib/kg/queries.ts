/**
 * Reads for the graph: node pages, the project page's neighbourhood chips, the `/graph` list, and
 * (Session 11's island, Session 12's copilot tools) the same functions again. `scripts/build-graph.ts`
 * writes `kg_nodes` / `kg_aliases` / `kg_edges` / `kg_mentions`; the runtime only reads. A DB built (or
 * opened read-only) before the graph existed has no such tables, and every function here then returns
 * an empty result rather than throwing — the same contract `src/lib/atlas/queries.ts` uses.
 *
 * The whole graph (≈1,300 nodes, ≈2,000 edges) is small enough to cache in process, keyed by the DB's
 * mtime like `src/lib/copilot/catalog.ts`: one read per change, then every query below runs off maps
 * with no further SQL. `kg_mentions` (evidence) is read fresh per call — it is only ever a handful of
 * rows for one node/edge/session, so caching it would save nothing.
 *
 * See docs/lab/06-knowledge-graphs.md.
 */
import fs from "fs";
import { getDb, DB_PATH } from "../db";
import { withOrFallback } from "../queries";
import { canonicalKey } from "./norm";
import { NODE_TYPES, PROJECT_SCOPED, type GraphEdge, type GraphNode, type GraphSlice, type NodeType, type Rel } from "./types";

// --- the in-process cache -----------------------------------------------------------------------

interface Cache {
  stamp: string;
  nodes: Map<number, GraphNode>;
  edges: GraphEdge[];
  edgeById: Map<number, GraphEdge>;
  outEdges: Map<number, GraphEdge[]>;
  inEdges: Map<number, GraphEdge[]>;
  /** `kg_nodes.canonical_key` → id: a node's own identity, which may not also appear in `kg_aliases`. */
  canonicalKeyIndex: Map<string, number>;
  /** `kg_aliases.alias_key` → id: every surface form that resolves to a node. */
  aliasIndex: Map<string, number>;
}

let cache: Cache | null = null;

function dbKey(): string {
  try {
    return String(fs.statSync(DB_PATH).mtimeMs);
  } catch {
    return "no-db";
  }
}

function tableExists(name: string): boolean {
  return getDb().prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name) !== undefined;
}

function loadCache(): Cache | null {
  const key = dbKey();
  if (cache && cache.stamp === key) return cache;
  if (!tableExists("kg_nodes")) {
    cache = null;
    return null;
  }
  const db = getDb();
  const nodeRows = db
    .prepare(
      `SELECT id, type, name, canonical_key, description, project_id, ref_id, first_seen, last_seen,
              mention_count, session_count, degree
       FROM kg_nodes`
    )
    .all() as {
    id: number;
    type: NodeType;
    name: string;
    canonical_key: string;
    description: string | null;
    project_id: number | null;
    ref_id: number | null;
    first_seen: string | null;
    last_seen: string | null;
    mention_count: number;
    session_count: number;
    degree: number;
  }[];
  const nodes = new Map<number, GraphNode>();
  const canonicalKeyIndex = new Map<string, number>();
  for (const r of nodeRows) {
    nodes.set(r.id, {
      id: r.id,
      type: r.type,
      name: r.name,
      description: r.description,
      projectId: r.project_id,
      refId: r.ref_id,
      degree: r.degree,
      sessionCount: r.session_count,
      mentionCount: r.mention_count,
      firstSeen: r.first_seen,
      lastSeen: r.last_seen,
    });
    canonicalKeyIndex.set(r.canonical_key, r.id);
  }

  const edgeRows = db.prepare(`SELECT id, src, dst, rel, source, weight, evidence_count FROM kg_edges`).all() as {
    id: number;
    src: number;
    dst: number;
    rel: Rel;
    source: GraphEdge["source"];
    weight: number;
    evidence_count: number;
  }[];
  const edges: GraphEdge[] = [];
  const edgeById = new Map<number, GraphEdge>();
  const outEdges = new Map<number, GraphEdge[]>();
  const inEdges = new Map<number, GraphEdge[]>();
  for (const r of edgeRows) {
    const e: GraphEdge = { id: r.id, src: r.src, dst: r.dst, rel: r.rel, source: r.source, weight: r.weight, evidenceCount: r.evidence_count };
    edges.push(e);
    edgeById.set(e.id, e);
    (outEdges.get(e.src) ?? outEdges.set(e.src, []).get(e.src)!).push(e);
    (inEdges.get(e.dst) ?? inEdges.set(e.dst, []).get(e.dst)!).push(e);
  }

  const aliasRows = db.prepare(`SELECT alias_key, node_id FROM kg_aliases`).all() as { alias_key: string; node_id: number }[];
  const aliasIndex = new Map(aliasRows.map((r) => [r.alias_key, r.node_id]));

  cache = { stamp: key, nodes, edges, edgeById, outEdges, inEdges, canonicalKeyIndex, aliasIndex };
  return cache;
}

// --- resolving a name or id ----------------------------------------------------------------------

export interface ResolveResult {
  node?: GraphNode;
  /** Up to 5 possibilities when nothing resolved exactly, ranked by `kg_nodes_fts`. */
  candidates: GraphNode[];
}

/**
 * `nameOrId` → a node. A bare integer is an id. Otherwise: exact match on `canonicalKey(type, s)`
 * for the given type, or every non-project-scoped type in turn (Component/Decision/Problem need a
 * project slug this call doesn't have); then an FTS5 fallback over name/description/aliases, top 5.
 */
export function resolveNode(nameOrId: string, type?: NodeType): ResolveResult {
  const c = loadCache();
  if (!c) return { candidates: [] };
  const trimmed = nameOrId.trim();
  if (!trimmed) return { candidates: [] };
  if (/^\d+$/.test(trimmed)) {
    const n = c.nodes.get(Number(trimmed));
    if (n) return { node: n, candidates: [] };
  }
  const tryTypes = type ? [type] : NODE_TYPES.filter((t) => !PROJECT_SCOPED.includes(t));
  for (const t of tryTypes) {
    let key: string;
    try {
      key = canonicalKey(t, trimmed);
    } catch {
      continue; // a project-scoped type with no slug to scope it
    }
    const id = c.canonicalKeyIndex.get(key) ?? c.aliasIndex.get(key);
    if (id !== undefined) {
      const n = c.nodes.get(id);
      if (n) return { node: n, candidates: [] };
    }
  }
  if (!tableExists("kg_nodes_fts")) return { candidates: [] };
  const db = getDb();
  const rows = withOrFallback(
    trimmed,
    (match) => db.prepare(`SELECT rowid AS id FROM kg_nodes_fts WHERE kg_nodes_fts MATCH ? ORDER BY rank LIMIT 5`).all(match) as { id: number }[]
  );
  const candidates = rows.map((r) => c.nodes.get(r.id)).filter((n): n is GraphNode => Boolean(n));
  return { candidates };
}

// --- one node -------------------------------------------------------------------------------------

export interface NodeAlias {
  surface: string;
  how: string;
  n: number;
}

export interface NodeDetail extends GraphNode {
  aliases: NodeAlias[];
  homeProject: { id: number; slug: string; name: string } | null;
}

/** A node with its aliases (`kg_aliases`, each with the `how` it joined) and its owning project, if any. */
export function getNode(id: number): NodeDetail | undefined {
  const c = loadCache();
  const node = c?.nodes.get(id);
  if (!c || !node) return undefined;
  const db = getDb();
  const aliases = db
    .prepare(`SELECT surface, how, n FROM kg_aliases WHERE node_id = ? ORDER BY n DESC, surface`)
    .all(id) as NodeAlias[];
  let homeProject: NodeDetail["homeProject"] = null;
  if (node.type !== "Project" && node.projectId !== null) {
    homeProject = (db.prepare(`SELECT id, slug, name FROM projects WHERE id = ?`).get(node.projectId) as
      | { id: number; slug: string; name: string }
      | undefined) ?? null;
  }
  return { ...node, aliases, homeProject };
}

export interface Neighbour {
  node: GraphNode;
  edge: GraphEdge;
}

/** One edge with both its endpoints — what a hover card needs from an id alone. */
export function getEdge(id: number): { edge: GraphEdge; src: GraphNode; dst: GraphNode } | undefined {
  const c = loadCache();
  const edge = c?.edgeById.get(id);
  if (!c || !edge) return undefined;
  const src = c.nodes.get(edge.src);
  const dst = c.nodes.get(edge.dst);
  return src && dst ? { edge, src, dst } : undefined;
}

/** Every edge touching `id`, split by direction and sorted by weight (heaviest first). */
export function getNodeEdges(id: number): { outgoing: Neighbour[]; incoming: Neighbour[] } {
  const c = loadCache();
  if (!c) return { outgoing: [], incoming: [] };
  const byWeight = (a: Neighbour, b: Neighbour) => b.edge.weight - a.edge.weight;
  const outgoing = (c.outEdges.get(id) ?? [])
    .map((edge) => ({ edge, node: c.nodes.get(edge.dst) }))
    .filter((x): x is Neighbour => Boolean(x.node))
    .sort(byWeight);
  const incoming = (c.inEdges.get(id) ?? [])
    .map((edge) => ({ edge, node: c.nodes.get(edge.src) }))
    .filter((x): x is Neighbour => Boolean(x.node))
    .sort(byWeight);
  return { outgoing, incoming };
}

/**
 * The nodes within `depth` hops of `id` (edges taken in either direction), one entry per node at
 * the shortest hop it was reached, sorted by edge weight and capped at `limit`. Session/Knowledge
 * nodes are excluded unless `includeDocs`.
 */
export function getNeighbours(
  id: number,
  depth = 1,
  opts: { types?: readonly NodeType[]; minWeight?: number; limit?: number; includeDocs?: boolean } = {}
): Neighbour[] {
  const c = loadCache();
  if (!c || !c.nodes.has(id)) return [];
  const minWeight = opts.minWeight ?? 0;
  const includeDocs = opts.includeDocs ?? false;
  const visited = new Set<number>([id]);
  const found = new Map<number, Neighbour>();
  let frontier = [id];
  for (let hop = 0; hop < depth && frontier.length; hop++) {
    const next: number[] = [];
    for (const nid of frontier) {
      for (const e of [...(c.outEdges.get(nid) ?? []), ...(c.inEdges.get(nid) ?? [])]) {
        if (e.weight < minWeight) continue;
        const otherId = e.src === nid ? e.dst : e.src;
        if (visited.has(otherId)) continue;
        const other = c.nodes.get(otherId);
        if (!other) continue;
        if (!includeDocs && (other.type === "Session" || other.type === "Knowledge")) continue;
        if (opts.types && !opts.types.includes(other.type)) continue;
        visited.add(otherId);
        found.set(otherId, { node: other, edge: e });
        next.push(otherId);
      }
    }
    frontier = next;
  }
  return [...found.values()].sort((a, b) => b.edge.weight - a.edge.weight).slice(0, opts.limit ?? 25);
}

// --- a slice of the graph ---------------------------------------------------------------------

const SLICE_NODE_CAP = 400;
const SLICE_EDGE_CAP = 1200;

export interface GraphSliceOpts {
  types?: readonly NodeType[];
  /** A project slug: scopes to nodes owned by it (`kg_nodes.project_id`), the project node included. */
  project?: string;
  /** A node id: BFS outward from here instead of an unrooted filter. `project` picks this up too, when
   * no explicit `focus` is given, by resolving the project's own node. */
  focus?: number;
  depth?: number;
  min?: number;
  docs?: boolean;
  /** Lower the 400/1,200 caps — an ego mini-graph wants far fewer than a full page of them. */
  maxNodes?: number;
  maxEdges?: number;
}

export interface GraphSliceResult extends GraphSlice {
  truncated: boolean;
}

function resolveProjectRowId(slug: string): number | undefined {
  return (getDb().prepare(`SELECT id FROM projects WHERE slug = ?`).get(slug) as { id: number } | undefined)?.id;
}

function resolveProjectNodeId(c: Cache, slug: string): number | undefined {
  try {
    const key = canonicalKey("Project", slug);
    return c.canonicalKeyIndex.get(key) ?? c.aliasIndex.get(key);
  } catch {
    return undefined;
  }
}

/**
 * A subgraph: an ego BFS when `focus` (or a resolvable `project`, absent an explicit `focus`) is
 * given, otherwise the induced subgraph of every node the filters keep. Either way it is capped at
 * 400 nodes / 1,200 edges (lower with `maxNodes` / `maxEdges`) — first the lowest-weight edges are dropped, then, if nodes are still
 * over the cap, the lowest-degree ones (within what is left) — and `truncated` says whether either
 * cap fired. Session/Knowledge nodes are excluded unless `docs`.
 */
export function getGraphSlice(opts: GraphSliceOpts = {}): GraphSliceResult {
  const c = loadCache();
  if (!c) return { nodes: [], edges: [], truncated: false };
  const depth = Math.max(1, Math.min(opts.depth ?? 2, 4));
  const min = opts.min ?? 1;
  const docs = opts.docs ?? false;
  const types = opts.types;
  const projectRowId = opts.project ? resolveProjectRowId(opts.project) : undefined;
  const focusId = opts.focus ?? (opts.project ? resolveProjectNodeId(c, opts.project) : undefined);

  const typeOk = (n: GraphNode) => {
    if (!docs && (n.type === "Session" || n.type === "Knowledge")) return false;
    if (types && !types.includes(n.type)) return false;
    return true;
  };

  let nodeIds: Set<number>;
  let edges: GraphEdge[];

  if (focusId !== undefined && c.nodes.has(focusId)) {
    const visited = new Set<number>([focusId]);
    const edgeSet = new Map<number, GraphEdge>();
    let frontier = [focusId];
    for (let hop = 0; hop < depth && frontier.length; hop++) {
      const next: number[] = [];
      for (const id of frontier) {
        for (const e of [...(c.outEdges.get(id) ?? []), ...(c.inEdges.get(id) ?? [])]) {
          if (e.weight < min) continue;
          const otherId = e.src === id ? e.dst : e.src;
          const other = c.nodes.get(otherId);
          if (!other) continue;
          if (otherId !== focusId && !typeOk(other)) continue;
          edgeSet.set(e.id, e);
          if (!visited.has(otherId)) {
            visited.add(otherId);
            next.push(otherId);
          }
        }
      }
      frontier = next;
    }
    nodeIds = visited;
    edges = [...edgeSet.values()];
  } else {
    const matching = new Set<number>();
    for (const n of c.nodes.values()) {
      if (!typeOk(n)) continue;
      if (opts.project && n.projectId !== projectRowId) continue;
      matching.add(n.id);
    }
    edges = c.edges.filter((e) => e.weight >= min && matching.has(e.src) && matching.has(e.dst));
    nodeIds = new Set<number>();
    for (const e of edges) {
      nodeIds.add(e.src);
      nodeIds.add(e.dst);
    }
  }

  const nodeCap = Math.max(1, Math.min(opts.maxNodes ?? SLICE_NODE_CAP, SLICE_NODE_CAP));
  const edgeCap = Math.max(1, Math.min(opts.maxEdges ?? SLICE_EDGE_CAP, SLICE_EDGE_CAP));
  let truncated = false;
  if (edges.length > edgeCap) {
    truncated = true;
    edges = [...edges].sort((a, b) => b.weight - a.weight).slice(0, edgeCap);
    const kept = new Set<number>();
    for (const e of edges) {
      kept.add(e.src);
      kept.add(e.dst);
    }
    if (focusId !== undefined) kept.add(focusId);
    nodeIds = kept;
  }
  if (nodeIds.size > nodeCap) {
    truncated = true;
    const degreeHere = new Map<number, number>();
    for (const e of edges) {
      if (nodeIds.has(e.src)) degreeHere.set(e.src, (degreeHere.get(e.src) ?? 0) + 1);
      if (nodeIds.has(e.dst)) degreeHere.set(e.dst, (degreeHere.get(e.dst) ?? 0) + 1);
    }
    const ranked = [...nodeIds].sort((a, b) => (degreeHere.get(b) ?? 0) - (degreeHere.get(a) ?? 0));
    if (focusId !== undefined) {
      const at = ranked.indexOf(focusId);
      if (at > -1) ranked.splice(at, 1);
      ranked.unshift(focusId);
    }
    nodeIds = new Set(ranked.slice(0, nodeCap));
    edges = edges.filter((e) => nodeIds.has(e.src) && nodeIds.has(e.dst));
  }

  const nodes = [...nodeIds].map((id) => c.nodes.get(id)).filter((n): n is GraphNode => Boolean(n));
  return { nodes, edges, truncated };
}

// --- a path between two nodes -------------------------------------------------------------------

export interface PathHop {
  rel: Rel;
  evidenceCount: number;
  sampleSession: { id: number; title: string | null; date: string | null } | null;
}
export type PathStep = { node: GraphNode } | PathHop;

export const isHop = (s: PathStep): s is PathHop => "rel" in s;

/**
 * The shortest path (fewest hops, edge direction ignored) between two nodes, each given as an id
 * or a resolvable name — `findPath("nextjs", "star")` works like `resolveNode` would. `null` when
 * either end doesn't resolve or no path exists within `maxHops`. Session/Knowledge nodes are
 * excluded as intermediate stops unless `viaDocs` (an endpoint may still be one).
 */
export function findPath(a: string | number, b: string | number, maxHops = 4, opts: { viaDocs?: boolean } = {}): PathStep[] | null {
  const c = loadCache();
  if (!c) return null;
  const end = (x: string | number): GraphNode | undefined => {
    if (typeof x === "number") return c.nodes.get(x);
    const r = resolveNode(x);
    return r.node ?? r.candidates[0];
  };
  const start = end(a);
  const goal = end(b);
  if (!start || !goal) return null;
  if (start.id === goal.id) return [{ node: start }];
  const docs = opts.viaDocs ?? false;

  const visited = new Set<number>([start.id]);
  const prev = new Map<number, { from: number; edge: GraphEdge }>();
  let frontier = [start.id];
  let hops = 0;
  while (frontier.length && !visited.has(goal.id) && hops < maxHops) {
    const next: number[] = [];
    for (const id of frontier) {
      for (const e of [...(c.outEdges.get(id) ?? []), ...(c.inEdges.get(id) ?? [])]) {
        const otherId = e.src === id ? e.dst : e.src;
        if (visited.has(otherId)) continue;
        const other = c.nodes.get(otherId);
        if (!other) continue;
        if (!docs && otherId !== goal.id && (other.type === "Session" || other.type === "Knowledge")) continue;
        visited.add(otherId);
        prev.set(otherId, { from: id, edge: e });
        next.push(otherId);
      }
    }
    frontier = next;
    hops++;
  }
  if (!visited.has(goal.id)) return null;

  const chain: { id: number; edge?: GraphEdge }[] = [];
  let cur = goal.id;
  while (cur !== start.id) {
    const link = prev.get(cur)!;
    chain.unshift({ id: cur, edge: link.edge });
    cur = link.from;
  }
  chain.unshift({ id: start.id });

  const steps: PathStep[] = [];
  for (const link of chain) {
    if (link.edge) {
      const sample = getEdgeEvidence(link.edge.id, 1)[0];
      steps.push({
        rel: link.edge.rel,
        evidenceCount: link.edge.evidenceCount,
        sampleSession: sample ? { id: sample.sessionId, title: sample.title, date: sample.date } : null,
      });
    }
    steps.push({ node: c.nodes.get(link.id)! });
  }
  return steps;
}

// --- evidence -------------------------------------------------------------------------------------

export interface TimelineEntry {
  sessionId: number;
  date: string | null;
  title: string | null;
  projectSlug: string;
  quote: string | null;
}

/** The sessions that mention a node, most recent first, one representative quote each. */
export function getEntityTimeline(id: number, limit = 30): TimelineEntry[] {
  if (!tableExists("kg_mentions")) return [];
  return getDb()
    .prepare(
      `SELECT s.id AS sessionId, s.date, s.title, p.slug AS projectSlug, x.quote
       FROM (
         SELECT session_id, MIN(id) AS mention_id
         FROM kg_mentions WHERE node_id = ? AND session_id IS NOT NULL
         GROUP BY session_id
       ) g
       JOIN kg_mentions x ON x.id = g.mention_id
       JOIN sessions s ON s.id = g.session_id
       JOIN projects p ON p.id = s.project_id
       ORDER BY s.date DESC, s.id DESC
       LIMIT ?`
    )
    .all(id, limit) as TimelineEntry[];
}

/** Every node mentioned by each of `sessionIds` (a batch form of `getEntityTimeline`, for the copilot). */
export function getEntitiesForSessions(sessionIds: readonly number[]): Map<number, GraphNode[]> {
  const c = loadCache();
  const out = new Map<number, GraphNode[]>();
  if (!c || !sessionIds.length || !tableExists("kg_mentions")) return out;
  const placeholders = sessionIds.map(() => "?").join(",");
  const rows = getDb()
    .prepare(`SELECT DISTINCT session_id AS sessionId, node_id AS nodeId FROM kg_mentions WHERE session_id IN (${placeholders}) AND node_id IS NOT NULL`)
    .all(...sessionIds) as { sessionId: number; nodeId: number }[];
  for (const r of rows) {
    const node = c.nodes.get(r.nodeId);
    if (!node) continue;
    out.set(r.sessionId, [...(out.get(r.sessionId) ?? []), node]);
  }
  return out;
}

export interface EdgeEvidence {
  sessionId: number;
  date: string | null;
  title: string | null;
  projectSlug: string;
  quote: string | null;
  field: string | null;
}

/** Up to `limit` sessions behind one edge, most recent first. */
export function getEdgeEvidence(edgeId: number, limit = 3): EdgeEvidence[] {
  if (!tableExists("kg_mentions")) return [];
  return getDb()
    .prepare(
      `SELECT m.session_id AS sessionId, s.date, s.title, p.slug AS projectSlug, m.quote, m.field
       FROM kg_mentions m
       JOIN sessions s ON s.id = m.session_id
       JOIN projects p ON p.id = s.project_id
       WHERE m.edge_id = ? AND m.session_id IS NOT NULL
       ORDER BY s.date DESC, s.id DESC
       LIMIT ?`
    )
    .all(edgeId, limit) as EdgeEvidence[];
}
