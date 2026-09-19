"use server";

import { createElement, type ReactNode } from "react";
import { EdgeCard, NodeCard } from "@/components/graph/cards";
import { getEdge, getEdgeEvidence, getNode, getNodeEdges, type Neighbour } from "@/lib/kg/queries";

/**
 * The graph island's hover cards, returned as already-rendered nodes rather than JSON — the
 * pattern `src/app/latest-actions.ts` set for the "Latest work" list. Node descriptions and
 * mention quotes are markdown, so rendering them on the server reuses `MarkdownInline` and keeps
 * both the markdown and the DB rows off the client. Everything here reads through
 * `src/lib/kg/queries.ts`, whose in-process cache makes a call a few map lookups plus one small
 * evidence query; the island caches what comes back, keyed by id, so a re-hover is free.
 */

const NEIGHBOURS_SHOWN = 3;
const EVIDENCE_SHOWN = 3;

/** The card for one node: badge, description, counts and its heaviest few neighbours. */
export async function nodeCard(id: number): Promise<ReactNode> {
  const node = getNode(id);
  if (!node) return null;
  const { outgoing, incoming } = getNodeEdges(id);
  const seen = new Set<number>();
  const neighbours: Neighbour[] = [];
  for (const n of [...outgoing, ...incoming].sort((a, b) => b.edge.weight - a.edge.weight)) {
    if (seen.has(n.node.id)) continue; // a pair joined by two relations shows once
    seen.add(n.node.id);
    neighbours.push(n);
    if (neighbours.length === NEIGHBOURS_SHOWN) break;
  }
  return createElement(NodeCard, { node, neighbours });
}

/** The card for one edge: both endpoints, how many sessions evidence it, and up to three quotes. */
export async function edgeCard(id: number): Promise<ReactNode> {
  const found = getEdge(id);
  if (!found) return null;
  return createElement(EdgeCard, { ...found, evidence: getEdgeEvidence(id, EVIDENCE_SHOWN) });
}
