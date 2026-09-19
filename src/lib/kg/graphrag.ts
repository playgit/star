/**
 * GraphRAG-lite: turn a handful of session ids into a short block of evidence-backed graph
 * context — the entities those sessions mention, and each entity's strongest 1-hop neighbours.
 * No LLM call: it is pure reads over the in-process graph cache (src/lib/kg/queries.ts), so it is
 * cheap enough to attach to every search_sessions result (Session 12's hook 1). Hook 2
 * (COPILOT_GRAPHRAG=1, off by default — see src/app/api/copilot/chat/route.ts) prefetches it from
 * a hybrid search on round 0 and folds it into the system prompt. See docs/lab/08-graphrag.md.
 */
import { getEntitiesForSessions, getNeighbours } from "./queries";
import type { GraphNode } from "./types";

export interface GraphContextOpts {
  /** How many of the sessions' most-mentioned entities to expand (default 8). */
  maxEntities?: number;
  /** Cap on the returned string's length (default 1200); lines are dropped, never cut mid-line. */
  maxChars?: number;
}

const DEFAULT_MAX_ENTITIES = 8;
const DEFAULT_MAX_CHARS = 1200;
/** Top edges per entity — enough to show its strongest connections without flooding the block. */
const NEIGHBOURS_PER_ENTITY = 3;

function line(a: GraphNode, rel: string, b: GraphNode, sessions: number): string {
  return `${a.name} (${a.type}) —${rel}→ ${b.name} (${b.type}) [${sessions} session${sessions === 1 ? "" : "s"}]`;
}

/**
 * The entities mentioned across `sessionIds`, ranked by how many of those sessions mention them,
 * each 1-hop expanded to its top-weighted neighbours (documents excluded), rendered as one line
 * per edge and deduplicated. Returns "" when the sessions mention nothing in the graph, or there
 * is no graph yet.
 */
export function buildGraphContext(sessionIds: readonly number[], opts: GraphContextOpts = {}): string {
  if (!sessionIds.length) return "";
  const maxEntities = opts.maxEntities ?? DEFAULT_MAX_ENTITIES;
  const maxChars = opts.maxChars ?? DEFAULT_MAX_CHARS;

  const bySession = getEntitiesForSessions(sessionIds);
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
    .slice(0, maxEntities)
    .map((e) => e.node);
  if (!topEntities.length) return "";

  const seen = new Set<string>();
  const lines: string[] = [];
  for (const entity of topEntities) {
    for (const { node, edge } of getNeighbours(entity.id, 1, { limit: NEIGHBOURS_PER_ENTITY })) {
      const forward = edge.src === entity.id;
      const text = line(forward ? entity : node, edge.rel, forward ? node : entity, edge.evidenceCount);
      if (seen.has(text)) continue;
      seen.add(text);
      lines.push(text);
    }
  }

  let out = "";
  for (const l of lines) {
    const next = out ? `${out}\n${l}` : l;
    if (next.length > maxChars) break;
    out = next;
  }
  return out;
}
