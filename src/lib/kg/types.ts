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

/**
 * Where an edge came from: a DB foreign key, tech labels, config groups/forks, a knowledge link, an
 * LLM relation, or entity resolution's embeddings (SAME_AS under `--link-not-merge`).
 */
export const EDGE_SOURCES = ["fk", "tech", "group", "fork", "link", "llm", "embed"] as const;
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

// --- extraction (scripts/extract-graph.ts writes StoredExtraction into kg_raw.json) -----------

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

/** A relation that survived `validateExtraction` (src/lib/kg/norm.ts). */
export interface VerifiedRelation extends RawRelation {
  /** The input section the quote was found in: title, headline, summary, decisions or remaining_work. */
  field: string;
  /** The relation the model gave when its (src, dst) types didn't fit it, so it was kept as RELATES_TO. */
  was?: LlmRel;
}

/** Why the validator dropped a relation the model proposed. */
export type RelationDropReason = "quote" | "endpoint" | "self" | "duplicate" | "privacy" | "limit" | "invalid";
/** Why it dropped an entity. */
export type EntityDropReason = "privacy" | "invalid" | "duplicate" | "unanchored" | "limit";

/**
 * A dropped relation, kept for inspection (a relation that failed the quote check shows the
 * quote and its best score). Privacy drops are counted but never stored.
 */
export interface DroppedRelation {
  src: string;
  rel: string;
  dst: string;
  quote: string;
  why: Exclude<RelationDropReason, "privacy">;
  /** verifyQuote's score, for quote drops. */
  score?: number;
}

export interface ExtractionStats {
  /** What the model returned, before any check. */
  entitiesIn: number;
  relationsIn: number;
  entitiesKept: number;
  relationsKept: number;
  droppedRelations: Partial<Record<RelationDropReason, number>>;
  droppedEntities: Partial<Record<EntityDropReason, number>>;
  /** Relations whose (src, dst) types didn't fit their rel, kept as RELATES_TO. */
  downgraded: number;
  /** Entities made from a relation endpoint the reply didn't list, typed from REL_PAIRS. */
  created: number;
}

/** One `kg_raw.json`: the validated reply Session 9 builds from, plus what was dropped and why. */
export interface StoredExtraction {
  entities: RawEntity[];
  relations: VerifiedRelation[];
  dropped: DroppedRelation[];
  stats: ExtractionStats;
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
  mentionCount: number;
  firstSeen: string | null;
  lastSeen: string | null;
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
