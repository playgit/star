/**
 * The knowledge graph's closed vocabulary: node types, relations, and which node types each
 * relation may join. `src/lib/kg/schema.ts` enforces the two lists with CHECK constraints, and
 * the extraction step (Session 8) validates every LLM relation against `REL_PAIRS`. See
 * docs/lab/06-knowledge-graphs.md.
 */

/** Entity types an LLM may extract. */
export const ENTITY_TYPES = [
  "Project",
  "Technology",
  "Component",
  "Concept",
  "Decision",
  "Problem",
  "ExternalSystem",
] as const;

/** Document nodes: built deterministically from DB rows, never extracted. */
export const DOC_TYPES = ["Session", "Knowledge"] as const;

export const NODE_TYPES = [...ENTITY_TYPES, ...DOC_TYPES] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];
export type DocType = (typeof DOC_TYPES)[number];
export type NodeType = (typeof NODE_TYPES)[number];

/** Relations an LLM may extract, each with the (src, dst) types it may join (`REL_PAIRS`). */
export const LLM_RELS = [
  "USES",
  "PART_OF",
  "DEPENDS_ON",
  "DECIDED",
  "REPLACED_BY",
  "BLOCKED_BY",
  "FIXED_BY",
  "RELATES_TO",
] as const;

/**
 * Relations only the deterministic build writes (plus SAME_AS, which entity resolution writes
 * under `--link-not-merge`).
 */
export const STRUCTURAL_RELS = ["SAME_AS", "SIBLING_OF", "FORK_OF", "MENTIONS", "IN_PROJECT"] as const;

export const RELS = [...LLM_RELS, ...STRUCTURAL_RELS] as const;

export type LlmRel = (typeof LLM_RELS)[number];
export type Rel = (typeof RELS)[number];

/** Where an edge came from: a DB foreign key, tech labels, config groups/forks, a knowledge link, or an LLM. */
export const EDGE_SOURCES = ["fk", "tech", "group", "fork", "link", "llm"] as const;
export type EdgeSource = (typeof EDGE_SOURCES)[number];

type Pairs = { src: readonly EntityType[]; dst: readonly EntityType[] } | "same" | "any";

/**
 * The allowed (src type → dst type) table per LLM relation. "same" means both ends share a
 * type (REPLACED_BY: a technology replaced by a technology), "any" allows every pair.
 */
export const REL_PAIRS: Record<LlmRel, Pairs> = {
  USES: { src: ["Project", "Component"], dst: ["Technology", "ExternalSystem"] },
  PART_OF: { src: ["Component"], dst: ["Project", "Component"] },
  DEPENDS_ON: { src: ["Project", "Component"], dst: ["Component", "ExternalSystem", "Technology"] },
  DECIDED: { src: ["Project", "Component"], dst: ["Decision"] },
  REPLACED_BY: "same",
  BLOCKED_BY: { src: ["Project", "Component"], dst: ["Problem"] },
  FIXED_BY: { src: ["Problem"], dst: ["Decision", "Concept", "Component", "Technology"] },
  RELATES_TO: "any",
};

/** The types REPLACED_BY may join (to the same type). */
export const REPLACEABLE: readonly EntityType[] = ["Technology", "Component", "Concept"];

/** Whether `rel` may join a `src`-typed node to a `dst`-typed one. */
export function relAllows(rel: LlmRel, src: EntityType, dst: EntityType): boolean {
  const p = REL_PAIRS[rel];
  if (p === "any") return true;
  if (p === "same") return src === dst && REPLACEABLE.includes(src);
  return p.src.includes(src) && p.dst.includes(dst);
}

/** Types whose canonical key is scoped to a project (`Component:<slug>/<name>`). */
export const PROJECT_SCOPED: readonly NodeType[] = ["Component", "Decision", "Problem"];

// --- extraction (Session 8 writes these into kg_raw.json) ------------------------------------

export interface RawEntity {
  name: string;
  type: EntityType;
  description?: string;
}

export interface RawRelation {
  src: string; // an entity name from the same reply
  rel: LlmRel;
  dst: string;
  /** A verbatim 10–200-char substring of the session text; no quote, no edge. */
  quote: string;
}

export interface RawExtraction {
  entities: RawEntity[];
  relations: RawRelation[];
}

// --- reading the graph (Sessions 10–12) -------------------------------------------------------

export interface GraphNode {
  id: number;
  type: NodeType;
  name: string;
  description: string | null;
  projectId: number | null;
  refId: number | null;
  degree: number;
  sessionCount: number;
}

export interface GraphEdge {
  id: number;
  src: number;
  dst: number;
  rel: Rel;
  source: EdgeSource;
  weight: number;
  evidenceCount: number;
}

/** A subgraph: some nodes and the edges among them. */
export interface GraphSlice {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
