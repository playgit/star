/**
 * Copilot tools (READ + HELP only — Star's data is read-only and regenerable, so there are
 * no PROPOSE/draft-write tools). Each tool wraps an existing src/lib/queries.ts function,
 * is try/caught so a failure returns {error} instead of crashing the loop, and has its
 * serialized result capped before it re-enters the message list.
 */
import {
  getProjects,
  getProject,
  getProjectSessions,
  searchSessions,
  getSession,
  getStats,
  getTechStats,
  getSessionsOnDate,
  getRecentSessions,
  getCategories,
  type ProjectRow,
  type SessionRow,
} from "../queries";
import { searchHelp } from "./help";
import { getProjectBrief, searchKnowledge } from "./knowledge";
import type { ToolSchema } from "./llm";

const RESULT_CAP = 8000;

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

// ---- dispatch -------------------------------------------------------------

export type ToolResult = Record<string, unknown>;

const impls: Record<string, (args: Record<string, unknown>) => ToolResult> = {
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

  search_sessions: (args) => {
    const q = String(args.query ?? "").trim();
    if (!q) return { error: "query is required" };
    const project = args.project ? String(args.project) : undefined;
    const hits = searchSessions(q, { project, limit: 20 });
    return { count: hits.length, sessions: hits.map(sessionHit) };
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

  search_knowledge: (args) => {
    const q = String(args.query ?? "").trim();
    if (!q) return { error: "query is required" };
    const results = searchKnowledge(q).map((r) => ({
      slug: r.slug,
      kind: r.kind,
      title: r.title,
      project: r.project_slug,
      content: r.content,
    }));
    return { count: results.length, results };
  },
};

export function runTool(name: string, args: Record<string, unknown>): ToolResult {
  const impl = impls[name];
  if (!impl) return { error: `Unknown tool "${name}".` };
  try {
    return impl(args);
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
        "Full-text search over work sessions (titles, summaries, headlines, change descriptions, decisions, remaining work). Optionally scope to one project slug. Returns id, title, date, project, headline, and a snippet.",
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
        "Search the curated knowledge base: the portfolio overview, cross-project theme write-ups, and an FAQ. Use for thematic, cross-project, or 'what does this portfolio show' questions; combine with get_stats or tech_stats when numbers are needed.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "The theme or question to look up." } },
        required: ["query"],
      },
    },
  },
];
