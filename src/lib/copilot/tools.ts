/**
 * Copilot tools (READ + HELP only — Star's data is read-only and regenerable, so there are
 * no PROPOSE/draft-write tools). Each tool wraps an existing src/lib function: queries.ts for
 * records, search.ts for the hybrid searches and similar items. runTool awaits it inside a
 * try/catch, so a failure returns {error} instead of crashing the loop, and each result is
 * capped when serialized, before it re-enters the message list.
 */
import {
  getProjects,
  getProject,
  getProjectById,
  getProjectSessions,
  getSession,
  getStats,
  getTechStats,
  getSessionsOnDate,
  getRecentSessions,
  getCategories,
  type ProjectRow,
  type SessionRow,
} from "../queries";
import { hasVecIndex, vecAvailable } from "../db";
import { chunkBody, excerpt, search, similarItems } from "../search";
import { knowledgeSectionText } from "../chunking";
import { searchHelp } from "./help";
import { getProjectBrief } from "./knowledge";
import { buildGraphContext } from "../kg/graphrag";
import { findPath, getEntityTimeline, getNeighbours, isHop, resolveNode } from "../kg/queries";
import { NODE_TYPES, type GraphNode, type NodeType } from "../kg/types";
import type { ToolSchema } from "./llm";

const RESULT_CAP = 8000;
/** search_sessions: how much of each hit's matched chunk the model sees. */
const SNIPPET_MAX = 500;
/** search_knowledge: how much of each doc's matched section. One fits EVIDENCE_ITEM_CAP (2,000). */
const SECTION_MAX = 1500;

function parseTech(json: string): string[] {
  try {
    return JSON.parse(json) as string[];
  } catch {
    return [];
  }
}

function projectDigest(p: ProjectRow) {
  return {
    slug: p.slug,
    name: p.name,
    tagline: p.tagline,
    category: p.category,
    tech: parseTech(p.tech),
    is_fork: !!p.is_fork,
    session_count: p.session_count,
    first_session: p.first_session,
    last_session: p.last_session,
  };
}

function sessionHit(s: SessionRow & { snippet?: string }) {
  return {
    id: s.id,
    title: s.title,
    date: s.date,
    project: s.project_slug,
    headline: s.headline,
    snippet: s.snippet,
  };
}

/** A graph node as every graph tool returns it: enough to identify and link it, nothing more. */
function nodeDigest(n: GraphNode) {
  return { id: n.id, type: n.type, name: n.name, url: `/graph/${n.id}` };
}

const GRAPH_TYPES = new Set<string>(NODE_TYPES);
function parseNodeTypes(v: unknown): NodeType[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const types = v.map(String).filter((t): t is NodeType => GRAPH_TYPES.has(t));
  return types.length ? types : undefined;
}

// ---- dispatch -------------------------------------------------------------

export type ToolResult = Record<string, unknown>;

const impls: Record<string, (args: Record<string, unknown>) => ToolResult | Promise<ToolResult>> = {
  search_projects: (args) => {
    const q = String(args.query ?? "").trim();
    const rows = getProjects({ q: q || undefined, includeForks: args.include_forks === true });
    return { count: rows.length, projects: rows.slice(0, 25).map(projectDigest) };
  },

  get_project: (args) => {
    const slug = String(args.slug ?? "").trim();
    const p = getProject(slug);
    if (!p) return { error: `No project with slug "${slug}". Use search_projects to find the slug.` };
    const sessions = getProjectSessions(p.id);
    return {
      ...projectDigest(p),
      overview: p.overview,
      description: p.description,
      recent_sessions: sessions.slice(0, 10).map((s) => ({
        id: s.id,
        date: s.date,
        title: s.title,
        headline: s.headline,
      })),
    };
  },

  search_sessions: async (args) => {
    const q = String(args.query ?? "").trim();
    if (!q) return { error: "query is required" };
    const project = args.project ? String(args.project) : undefined;
    const r = await search(q, "hybrid", { kinds: ["session"], project, limit: 20 });
    // A hit's snippet is its best chunk (provenance), so it shows the part of the session that matched.
    const sessions = r.hits.map((h) => ({
      id: h.id,
      title: h.title,
      date: h.date,
      project: h.project_slug,
      headline: h.headline,
      section: h.provenance.section,
      snippet: excerpt(chunkBody(h.provenance.chunk_id), q, SNIPPET_MAX),
    }));
    // Free graph context (no extra LLM cost): the entities these sessions mention, 1-hop expanded.
    const graph_context = buildGraphContext(r.hits.map((h) => h.id));
    return {
      count: sessions.length,
      mode: r.effectiveMode,
      ...(r.notice ? { notice: r.notice } : {}),
      ...(graph_context ? { graph_context } : {}),
      sessions,
    };
  },

  get_session: (args) => {
    const id = Number(args.id);
    if (!Number.isFinite(id)) return { error: "id must be a number" };
    const s = getSession(id);
    if (!s) return { error: `No session with id ${id}.` };
    let changes: { path: string; description: string }[] = [];
    try {
      changes = JSON.parse(s.changes) as { path: string; description: string }[];
    } catch {
      /* ignore */
    }
    return {
      id: s.id,
      title: s.title,
      date: s.date,
      project: s.project_slug,
      project_name: s.project_name,
      headline: s.headline,
      value_bullets: parseTech(s.value_bullets ?? "[]"),
      tech: parseTech(s.tech),
      summary: (s.summary ?? "").slice(0, 3000),
      decisions: (s.decisions ?? "").slice(0, 2500),
      remaining_work: (s.remaining_work ?? "").slice(0, 1200),
      resumption: (s.resumption ?? "").slice(0, 1200),
      changes: changes.slice(0, 20).map((c) => c.description || c.path),
    };
  },

  get_stats: () => {
    return getStats() as unknown as ToolResult;
  },

  tech_stats: (args) => {
    const limit = Number(args.limit ?? 30);
    return { technologies: getTechStats().slice(0, Number.isFinite(limit) ? limit : 30) };
  },

  sessions_on_date: (args) => {
    const date = String(args.date ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "date must be YYYY-MM-DD" };
    return { date, sessions: getSessionsOnDate(date).map(sessionHit) };
  },

  recent_sessions: (args) => {
    const limit = Number(args.limit ?? 15);
    return { sessions: getRecentSessions(Number.isFinite(limit) ? limit : 15).map(sessionHit) };
  },

  list_categories: () => {
    return { categories: getCategories() };
  },

  search_help: (args) => {
    const q = String(args.query ?? "").trim();
    if (!q) return { error: "query is required" };
    const results = searchHelp(q);
    return {
      note: "Answer app-usage questions from these sections and cite the section titles. Do not answer from memory.",
      results,
    };
  },

  get_project_brief: (args) => {
    const slug = String(args.slug ?? "").trim();
    const brief = getProjectBrief(slug);
    if (!brief) {
      return {
        error: `No brief for project "${slug}".`,
        hint: "Fall back to get_project for its overview and search_sessions for details.",
      };
    }
    return {
      project: slug,
      title: brief.title,
      sessions_through: brief.sessions_through,
      brief: brief.content,
    };
  },

  search_knowledge: async (args) => {
    const q = String(args.query ?? "").trim();
    if (!q) return { error: "query is required" };
    const r = await search(q, "hybrid", { kinds: ["knowledge"], limit: 5 });
    // Each doc's best chunk names the section that matched; the tool returns that section, not
    // the whole doc. A section longer than the budget is cut to the stretch around the query.
    const sections = r.hits.flatMap((h) =>
      h.kind === "knowledge"
        ? [{ h, text: knowledgeSectionText(h.row.content, h.provenance.section) ?? chunkBody(h.provenance.chunk_id) }]
        : []
    );
    // Shrink the per-section budget until all five fit RESULT_CAP, rather than drop the last doc.
    for (let max = SECTION_MAX; ; max -= 100) {
      const results = sections.map(({ h, text }) => ({
        slug: h.row.slug,
        kind: h.row.kind,
        title: h.row.title,
        project: h.row.project_slug,
        section: h.provenance.section,
        content: text.length <= max ? text : excerpt(text, q, max),
      }));
      const out = { count: results.length, mode: r.effectiveMode, ...(r.notice ? { notice: r.notice } : {}), results };
      if (max <= 500 || JSON.stringify(out).length <= RESULT_CAP) return out;
    }
  },

  find_similar: (args) => {
    const kind = args.kind === "session" || args.kind === "project" ? args.kind : null;
    if (!kind) return { error: 'kind must be "session" or "project".' };
    const n = Math.floor(Number(args.limit));
    const limit = Number.isFinite(n) ? Math.min(20, Math.max(1, n)) : 6;
    const id = Number(args.id);
    const slug = args.slug ? String(args.slug).trim() : "";

    let sourceId: number;
    let source: ToolResult;
    if (kind === "session") {
      const s = Number.isInteger(id) ? getSession(id) : undefined;
      if (!s) return { error: Number.isInteger(id) ? `No session with id ${id}.` : "find_similar needs the session's numeric id." };
      sourceId = s.id;
      source = { id: s.id, title: s.title, date: s.date, project: s.project_slug };
    } else {
      const p = slug ? getProject(slug) : Number.isInteger(id) ? getProjectById(id) : undefined;
      if (!p) {
        return slug || Number.isInteger(id)
          ? { error: `No project "${slug || id}". Use search_projects to find the slug.` }
          : { error: "find_similar needs the project's slug." };
      }
      sourceId = p.id;
      source = { id: p.id, slug: p.slug, title: p.name };
    }
    if (!vecAvailable() || !hasVecIndex()) {
      return { error: "Similar items are unavailable: the vector index is not loaded on this server." };
    }
    const hits = similarItems(kind, sourceId, { limit });
    if (!hits.length) {
      return { kind, source, similar: [], note: "This item has no embedding yet (it is newer than the index), so there is nothing to compare." };
    }
    const similar = hits.map((h) => {
      const similarity = h.provenance.distance === null ? null : Math.round((1 - h.provenance.distance) * 100) / 100;
      if (h.kind === "project") {
        return { slug: h.slug, title: h.title, last_session: h.date, category: h.row.category, headline: h.headline, similarity };
      }
      return { id: h.id, title: h.title, date: h.date, project: h.project_slug, headline: h.headline, similarity };
    });
    return {
      kind,
      source,
      note: "similarity = cosine similarity of the two items' card embeddings (1 = same meaning; unrelated sessions score about 0.35, unrelated projects about 0.45).",
      similar,
    };
  },

  graph_neighbours: (args) => {
    const nameOrId = String(args.name_or_id ?? "").trim();
    if (!nameOrId) return { error: "name_or_id is required" };
    const depth = args.depth === 2 ? 2 : 1;
    const types = parseNodeTypes(args.types);
    const r = resolveNode(nameOrId);
    if (!r.node) {
      return r.candidates.length
        ? { candidates: r.candidates.map(nodeDigest), note: "Ambiguous or not found — pick a candidate and call again with its name, or use its id." }
        : { error: `No entity matches "${nameOrId}". Try search_sessions or search_knowledge instead.` };
    }
    const source = r.node;
    const neighbours = getNeighbours(source.id, depth, { types, limit: 25 });
    return {
      node: nodeDigest(source),
      neighbours: neighbours.map(({ node, edge }) => ({
        ...nodeDigest(node),
        rel: edge.rel,
        direction: edge.src === source.id ? "out" : ("in" as const),
        evidence_count: edge.evidenceCount,
      })),
    };
  },

  graph_path: (args) => {
    const a = String(args.a ?? "").trim();
    const b = String(args.b ?? "").trim();
    if (!a || !b) return { error: "a and b are required" };
    const steps = findPath(a, b, 4);
    if (!steps) {
      return { path: [], note: `No path within 4 hops between "${a}" and "${b}" (or one of them doesn't resolve — try graph_neighbours to check).` };
    }
    return {
      path: steps.map((s) =>
        isHop(s)
          ? {
              rel: s.rel,
              evidence_count: s.evidenceCount,
              evidencing_session: s.sampleSession
                ? { id: s.sampleSession.id, title: s.sampleSession.title, date: s.sampleSession.date }
                : null,
            }
          : nodeDigest(s.node)
      ),
    };
  },

  entity_timeline: (args) => {
    const name = String(args.name ?? "").trim();
    if (!name) return { error: "name is required" };
    const n = Math.floor(Number(args.limit));
    const limit = Number.isFinite(n) ? Math.min(50, Math.max(1, n)) : 30;
    const r = resolveNode(name);
    if (!r.node) {
      return r.candidates.length
        ? { candidates: r.candidates.map(nodeDigest), note: "Ambiguous or not found — pick a candidate and call again with its name, or use its id." }
        : { error: `No entity matches "${name}". Try search_sessions or search_knowledge instead.` };
    }
    const timeline = getEntityTimeline(r.node.id, limit);
    return {
      node: nodeDigest(r.node),
      first_seen: r.node.firstSeen,
      last_seen: r.node.lastSeen,
      mentions: timeline.map((t) => ({
        session_id: t.sessionId,
        date: t.date,
        title: t.title,
        project: t.projectSlug,
        quote: t.quote ? t.quote.slice(0, 200) : null,
      })),
    };
  },
};

export async function runTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const impl = impls[name];
  if (!impl) return { error: `Unknown tool "${name}".` };
  try {
    // `await` inside the try, so a rejected promise becomes {error} just like a throw.
    return await impl(args);
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Serialize a tool result and cap its size before it re-enters the message list.
 * Oversized results are shrunk structurally (dropping items off the longest array)
 * so the model always receives valid JSON; a hard slice is the last resort.
 */
export function serializeResult(result: ToolResult): string {
  let json = JSON.stringify(result);
  if (json.length <= RESULT_CAP) return json;

  const shrunk: ToolResult = { ...result };
  for (let i = 0; i < 200 && json.length > RESULT_CAP; i++) {
    let longestKey: string | null = null;
    let longestLen = 0;
    for (const [key, value] of Object.entries(shrunk)) {
      if (Array.isArray(value) && value.length > 0) {
        const len = JSON.stringify(value).length;
        if (len > longestLen) {
          longestLen = len;
          longestKey = key;
        }
      }
    }
    if (!longestKey) break;
    shrunk[longestKey] = (shrunk[longestKey] as unknown[]).slice(0, -1);
    shrunk.truncated = true;
    json = JSON.stringify(shrunk);
  }
  return json.length > RESULT_CAP ? json.slice(0, RESULT_CAP) + "…" : json;
}

/** A short human-readable line for the activity row in the UI. */
export function summarizeResult(name: string, result: ToolResult): string {
  if ("error" in result) return `${name}: ${String(result.error).slice(0, 80)}`;
  if (name === "find_similar" && Array.isArray(result.similar)) {
    return `${name}: ${result.similar.length} similar ${String(result.kind)}s`;
  }
  if (Array.isArray(result.candidates)) return `${name}: ${result.candidates.length} candidate(s), ambiguous`;
  if (name === "graph_neighbours" && Array.isArray(result.neighbours)) {
    return `${name}: ${result.neighbours.length} neighbours`;
  }
  if (name === "graph_path" && Array.isArray(result.path)) {
    return result.path.length ? `${name}: ${Math.floor(result.path.length / 2)} hop(s)` : `${name}: no path found`;
  }
  if (name === "entity_timeline" && Array.isArray(result.mentions)) {
    return `${name}: ${result.mentions.length} mention(s)`;
  }
  const countables = ["projects", "sessions", "technologies", "categories", "results"] as const;
  for (const key of countables) {
    const v = result[key];
    if (Array.isArray(v)) return `${name}: ${v.length} ${key}`;
  }
  if (name === "get_project") return `Loaded project ${result.slug ?? ""}`.trim();
  if (name === "get_session") return `Loaded session ${result.id ?? ""}`.trim();
  if (name === "get_stats") return "Fetched portfolio stats";
  return `${name}: ok`;
}

// ---- schemas --------------------------------------------------------------

export const TOOL_SCHEMAS: ToolSchema[] = [
  {
    type: "function",
    function: {
      name: "search_projects",
      description:
        "Search projects by name, description, overview, tagline, category, or technology. Returns matching projects with slug, tagline, category, and tech. Forks are excluded unless include_forks is true.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search terms; empty returns all projects." },
          include_forks: {
            type: "boolean",
            description: "Include third-party forks (default false).",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_project",
      description:
        "Fetch one project by slug, including its overview, technologies, dates, and its 10 most recent sessions. Use search_projects first to resolve a name to a slug.",
      parameters: {
        type: "object",
        properties: { slug: { type: "string", description: "The project folder slug." } },
        required: ["slug"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_sessions",
      description:
        "Hybrid search over work sessions, by keyword and by meaning (headlines, value bullets, summaries, decisions, remaining work, changes). Optionally scope to one project slug. Returns up to 20 sessions, best first: id, title, date, project, headline, the section that matched, and a snippet of it.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keywords from the work itself." },
          project: { type: "string", description: "Optional project slug to scope to." },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_session",
      description:
        "Fetch one session by id: headline, value bullets, technologies, summary, decisions, remaining work, resumption notes, and change list. Use search_sessions or get_project first to find an id.",
      parameters: {
        type: "object",
        properties: { id: { type: "integer", description: "The session id." } },
        required: ["id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "find_similar",
      description:
        "Find the sessions or projects closest in meaning to one session or project (nearest neighbours of its embedding). Use for 'what else is like this', 'similar' or 'related' work. Give a session's id, or a project's slug. Returns each item with a similarity from 0 to 1.",
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["session", "project"], description: "Compare a session or a project." },
          id: { type: "integer", description: "The session id (a project's numeric id also works)." },
          slug: { type: "string", description: "The project slug." },
          limit: { type: "integer", description: "How many similar items (default 6, max 20)." },
        },
        required: ["kind"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_stats",
      description:
        "Portfolio totals: number of sessions, active days, first and last session dates, project counts, and technology count.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "tech_stats",
      description: "Technologies ranked by how many sessions and projects use them.",
      parameters: {
        type: "object",
        properties: { limit: { type: "integer", description: "Max technologies to return (default 30)." } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "sessions_on_date",
      description: "All sessions worked on a given date (YYYY-MM-DD), across projects.",
      parameters: {
        type: "object",
        properties: { date: { type: "string", description: "Date in YYYY-MM-DD." } },
        required: ["date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "recent_sessions",
      description: "The most recent sessions across all projects, newest first.",
      parameters: {
        type: "object",
        properties: { limit: { type: "integer", description: "How many (default 15)." } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_categories",
      description: "The project categories and how many projects fall in each.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "search_help",
      description:
        "Search the dashboard's help documentation. Use this to answer any question about how to use Star (navigating, searching, what a term means). Cite the section titles; do not answer usage questions from memory.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "What the user wants to do or understand." } },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_project_brief",
      description:
        "Fetch the written narrative brief of a project: its story, evolution, key decisions with rationale, current state, and open threads. Prefer this over assembling sessions yourself for 'summarize', 'story of', or 'why' questions about a project. Not every project has one.",
      parameters: {
        type: "object",
        properties: { slug: { type: "string", description: "The project slug." } },
        required: ["slug"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_knowledge",
      description:
        "Search the curated knowledge base (the portfolio overview, cross-project theme write-ups, an FAQ, and the project briefs) by keyword and by meaning. Returns the best-matching section of up to 5 documents. Use for thematic, cross-project, or 'what does this portfolio show' questions; combine with get_stats or tech_stats when numbers are needed.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "The theme or question to look up." } },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "graph_neighbours",
      description:
        "How an entity is connected in the evidence-backed knowledge graph: technologies, components, decisions, problems, and systems around it. Use for 'how is X connected', 'what depends on / uses X', 'which decisions or problems touched X'. Give a name (resolved fuzzily) or a numeric graph id (the number in a /graph/<id> link). Returns up to 25 neighbours, each with the relation and how many sessions evidence it. An unclear name returns candidates instead of guessing.",
      parameters: {
        type: "object",
        properties: {
          name_or_id: { type: "string", description: "An entity's name, or its numeric graph id." },
          depth: { type: "integer", enum: [1, 2], description: "How many hops out (default 1)." },
          types: {
            type: "array",
            items: { type: "string" },
            description: 'Restrict to these node types, e.g. ["Technology","Decision"].',
          },
        },
        required: ["name_or_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "graph_path",
      description:
        "The shortest chain (up to 4 hops) linking two entities or projects in the knowledge graph, with the session evidencing each hop. Use for 'how are X and Y related', 'path between X and Y'. Returns an empty path (not an error) when nothing links them within 4 hops.",
      parameters: {
        type: "object",
        properties: {
          a: { type: "string", description: "The first entity or project name." },
          b: { type: "string", description: "The second entity or project name." },
        },
        required: ["a", "b"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "entity_timeline",
      description:
        "When an entity first and last appeared, and every session that mentions it, most recent first with a quote from each. Use for 'when did X first appear', 'history of X'.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "An entity's name." },
          limit: { type: "integer", description: "Max sessions to return (default 30, max 50)." },
        },
        required: ["name"],
      },
    },
  },
];
