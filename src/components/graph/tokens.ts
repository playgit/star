import type { NodeType } from "@/lib/kg/types";

/**
 * A node type's colour token and its display name, split out of `NodeBadge` so the canvas island
 * (`GraphView`) can read them without pulling the badge — and its icon set — into the client
 * bundle. `NodeBadge` re-exports both, so server components can keep importing from there.
 *
 * Session and Knowledge share --kg-doc: both are "a document, not an extracted entity" to a
 * reader, and the eight --kg-* tokens mirror the dataviz skill's eight-hue cap. The set fails the
 * skill's all-pairs CVD gate (like the project CATEGORY_COLORS set), so colour is never the only
 * cue: the badge pairs it with an icon and the type name, and on the graph canvas every node is
 * one click from a card that names its type in words.
 */
export const NODE_TYPE_TOKEN: Record<NodeType, string> = {
  Project: "--kg-project",
  Technology: "--kg-technology",
  Component: "--kg-component",
  Concept: "--kg-concept",
  Decision: "--kg-decision",
  Problem: "--kg-problem",
  ExternalSystem: "--kg-external",
  Session: "--kg-doc",
  Knowledge: "--kg-doc",
};

export const NODE_TYPE_LABEL: Record<NodeType, string> = {
  Project: "Project",
  Technology: "Technology",
  Component: "Component",
  Concept: "Concept",
  Decision: "Decision",
  Problem: "Problem",
  ExternalSystem: "External system",
  Session: "Session",
  Knowledge: "Knowledge",
};

/** The CSS `var(...)` for a node type's colour — for styles, not for canvas (which needs the value). */
export function nodeTypeColor(type: NodeType): string {
  return `var(${NODE_TYPE_TOKEN[type]})`;
}
