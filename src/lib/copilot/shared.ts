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
