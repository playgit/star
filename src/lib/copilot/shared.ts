/**
 * Constants shared by the copilot's server (route, prompt) and client (drawer, context)
 * code. Keep this module dependency-free so it is safe to import from either side.
 */

/** Max chars of the per-turn page-context descriptor sent with each request. */
export const PAGE_CONTEXT_MAX = 500;

/** Max chars of one stored tool-result evidence item echoed back on follow-up turns. */
export const EVIDENCE_ITEM_CAP = 2000;

/** Max total chars of evidence accepted per request. */
export const EVIDENCE_TOTAL_CAP = 6000;

/** A copilot or knowledge-doc link to a project, `[Name](/projects/slug)`: group 1 the text, 2 the slug. */
export const PROJECT_LINK_RE = /\[([^\]]+)\]\(\/projects\/([^)\s]+)\)/g;
