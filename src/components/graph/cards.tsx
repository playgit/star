import Link from "next/link";
import { MarkdownInline } from "@/components/markdown";
import { NodeBadge } from "./NodeBadge";
import type { EdgeEvidence, Neighbour, NodeDetail } from "@/lib/kg/queries";
import type { GraphEdge, GraphNode } from "@/lib/kg/types";

/**
 * The bodies of the graph island's hover cards and side panel. They are server components, and
 * `src/app/graph/actions.ts` hands them to the client already rendered (the same trick
 * `src/app/latest-actions.ts` uses for the "Latest work" list): descriptions and quotes are
 * markdown, so `MarkdownInline` renders them here rather than shipping a renderer — and the DB
 * rows never cross to the client at all.
 */

function relLabel(rel: GraphEdge["rel"]): string {
  return rel.replace(/_/g, " ").toLowerCase();
}

export function NodeCard({ node, neighbours }: { node: NodeDetail; neighbours: Neighbour[] }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <NodeBadge type={node.type} label={false} />
        <span className="font-medium text-ink">{node.name}</span>
      </div>
      {node.description ? (
        <p className="line-clamp-3 text-ink-2">
          <MarkdownInline>{node.description}</MarkdownInline>
        </p>
      ) : null}
      <p className="text-ink-3">
        {node.homeProject ? <>in {node.homeProject.name} · </> : null}
        {node.sessionCount} session{node.sessionCount === 1 ? "" : "s"} · {node.mentionCount} mention
        {node.mentionCount === 1 ? "" : "s"} · degree {node.degree}
        {node.firstSeen ? <> · {node.firstSeen === node.lastSeen ? node.firstSeen : `${node.firstSeen} → ${node.lastSeen}`}</> : null}
      </p>
      {neighbours.length ? (
        <ul className="flex flex-col gap-1 border-t border-hairline pt-2">
          {neighbours.map(({ node: n, edge }) => (
            <li key={edge.id} className="flex items-center gap-1.5">
              <NodeBadge type={n.type} label={false} />
              <span className="truncate text-ink-2">{n.name}</span>
              <span className="ml-auto shrink-0 font-mono text-[10px] text-ink-3">{relLabel(edge.rel)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function EdgeCard({
  edge,
  src,
  dst,
  evidence,
}: {
  edge: GraphEdge;
  src: GraphNode;
  dst: GraphNode;
  evidence: EdgeEvidence[];
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <NodeBadge type={src.type} label={false} />
        <span className="truncate font-medium text-ink">{src.name}</span>
        <span className="font-mono text-[10px] uppercase tracking-wide text-ink-3">{relLabel(edge.rel)}</span>
        <NodeBadge type={dst.type} label={false} />
        <span className="truncate font-medium text-ink">{dst.name}</span>
      </div>
      <p className="text-ink-3">
        {edge.evidenceCount
          ? `Evidenced by ${edge.evidenceCount} session${edge.evidenceCount === 1 ? "" : "s"}`
          : `Built from the ${edge.source === "fk" ? "database" : edge.source} layer · weight ${edge.weight}`}
      </p>
      {evidence.length ? (
        <ul className="flex flex-col gap-1.5 border-t border-hairline pt-2">
          {evidence.map((e) => (
            <li key={e.sessionId}>
              <Link href={`/sessions/${e.sessionId}`} className="text-ink-2 hover:text-accent">
                <span className="font-mono text-[10px] text-ink-3">{e.date ?? "—"}</span> ·{" "}
                <MarkdownInline>{e.title ?? `Session ${e.sessionId}`}</MarkdownInline>
              </Link>
              {e.quote ? (
                <p className="mt-0.5 line-clamp-2 italic text-ink-3">
                  <MarkdownInline>{`“${e.quote}”`}</MarkdownInline>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
