/**
 * Route -> page descriptor. `label` is a short chip; `context` is the one-line, model-facing
 * descriptor carrying ids/slugs so the model resolves data with its own read tools (never
 * serialize page data into the context string). Detail pages register an entity so the
 * descriptor can carry the human name, not just an id from the URL.
 */
import type { PageEntity } from "./types";
import { PAGE_CONTEXT_MAX } from "@/lib/copilot/shared";

export interface PageDescriptor {
  label: string;
  context: string;
}

export function describePage(pathname: string, entity: PageEntity | null): PageDescriptor {
  // Project detail: /projects/<slug>
  const proj = pathname.match(/^\/projects\/([^/]+)$/);
  if (proj) {
    const slug = decodeURIComponent(proj[1]);
    const name = entity?.kind === "project" ? entity.name : slug;
    return {
      label: `Project: ${name}`,
      context: `the detail page of project "${name}" (slug=${slug}); resolve with get_project.`,
    };
  }

  // Session detail: /sessions/<id>
  const sess = pathname.match(/^\/sessions\/(\d+)$/);
  if (sess) {
    const id = sess[1];
    const name = entity?.kind === "session" ? entity.name : `session ${id}`;
    return {
      label: `Session #${id}`,
      context: `the detail page of session "${name}" (id=${id}); resolve with get_session.`,
    };
  }

  // Day: /day/<date>
  const day = pathname.match(/^\/day\/(\d{4}-\d{2}-\d{2})$/);
  if (day) {
    return {
      label: `Day: ${day[1]}`,
      context: `the page listing all sessions on ${day[1]}; resolve with sessions_on_date.`,
    };
  }

  if (pathname === "/projects")
    return { label: "Projects", context: "the projects list page; use search_projects / list_categories." };
  if (pathname === "/tech")
    return { label: "Technologies", context: "the technologies ranking page; use tech_stats." };
  if (pathname === "/search")
    return {
      label: "Search",
      context:
        "the search page (hybrid keyword + semantic search over sessions, projects and knowledge docs); use search_sessions / search_knowledge.",
    };
  if (pathname === "/atlas")
    return {
      label: "Atlas",
      context:
        "the atlas page: a 2D map of every session, project and knowledge doc placed by meaning (UMAP over the embeddings), grouped into labelled k-means clusters; use search_sessions / find_similar / search_help.",
    };

  // Graph node: /graph/<id>
  const node = pathname.match(/^\/graph\/(\d+)$/);
  if (node) {
    const id = node[1];
    const name = entity?.kind === "node" ? entity.name : `node ${id}`;
    return {
      label: `Graph: ${name}`,
      context: `the knowledge-graph node page for "${name}" (id=${id}): its type, aliases, edges and the sessions that mention it, each with a verbatim quote; use graph_neighbours / graph_path / entity_timeline for connections, or search_sessions for related work.`,
    };
  }
  if (pathname === "/graph")
    return {
      label: "Graph",
      context:
        "the knowledge graph explorer (/graph): projects, technologies, components, concepts, decisions, problems and external systems extracted from sessions, connected by evidenced edges; use graph_neighbours / graph_path / entity_timeline.",
    };
  if (pathname === "/")
    return { label: "Overview", context: "the portfolio overview page (stats + contribution graph); use get_stats." };

  return { label: "Star", context: `the page at ${pathname}.` };
}

export function clampContext(context: string): string {
  return context.slice(0, PAGE_CONTEXT_MAX);
}
