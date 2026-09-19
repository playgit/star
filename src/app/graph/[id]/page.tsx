import Link from "next/link";
import { notFound } from "next/navigation";
import { getEntityTimeline, getGraphSlice, getNode, getNodeEdges, type Neighbour } from "@/lib/kg/queries";
import { getProjects } from "@/lib/queries";
import { NODE_TYPE_LABEL, NodeBadge } from "@/components/graph/NodeBadge";
import { GraphView } from "@/components/graph/GraphView";
import { SectionHeading } from "@/components/ui";
import { MarkdownInline } from "@/components/markdown";
import { RegisterEntity } from "@/components/copilot/RegisterEntity";
import { AskButton } from "@/components/copilot/AskButton";
import { CalendarDaysIcon } from "@heroicons/react/16/solid";
import type { Rel } from "@/lib/kg/types";

export const dynamic = "force-dynamic";

function relLabel(rel: Rel): string {
  return rel.replace(/_/g, " ").toLowerCase();
}

function describeHow(how: string): string {
  if (how === "seed") return "a known name";
  if (how === "exact") return "an exact match after normalising";
  if (how === "override") return "a manual override";
  const embed = how.match(/^embed:([\d.]+)$/);
  if (embed) return `merged by embedding similarity (cosine ${Number(embed[1]).toFixed(2)})`;
  return how;
}

function EdgeGroup({ title, neighbours }: { title: string; neighbours: Neighbour[] }) {
  if (!neighbours.length) return null;
  const byRel = new Map<Rel, Neighbour[]>();
  for (const n of neighbours) byRel.set(n.edge.rel, [...(byRel.get(n.edge.rel) ?? []), n]);
  return (
    <section>
      <SectionHeading title={`${title} (${neighbours.length})`} />
      <div className="flex flex-col gap-4">
        {[...byRel.entries()].map(([rel, list]) => (
          <div key={rel} className="rounded-xl border border-hairline bg-surface-1 p-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">{relLabel(rel)}</p>
            <ul className="flex flex-col gap-1.5">
              {list.map(({ node, edge }) => (
                <li key={`${edge.id}`} className="flex items-center gap-2 text-[13px]">
                  <NodeBadge type={node.type} label={false} />
                  <Link href={`/graph/${node.id}`} className="truncate text-ink hover:text-accent">
                    {node.name}
                  </Link>
                  <span className="ml-auto shrink-0 font-mono text-[11px] text-ink-3">
                    {edge.evidenceCount ? `${edge.evidenceCount} session${edge.evidenceCount === 1 ? "" : "s"}` : `weight ${edge.weight}`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

export default async function GraphNodePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const node = getNode(Number(id));
  if (!node) notFound();

  const { outgoing, incoming } = getNodeEdges(node.id);
  const timeline = getEntityTimeline(node.id, 30);
  // The ego graph: one hop, and small enough that the force layout stays legible in 320px.
  const ego = getGraphSlice({ focus: node.id, depth: 1, min: 1, docs: false, maxNodes: 60, maxEdges: 240 });
  const projectNames = Object.fromEntries(getProjects({ includeForks: true }).map((p) => [p.id, p.name]));
  // Two alias rows can share a surface under different keys (`docker-compose` arrived once as a
  // Technology seed and once as an ExternalSystem retype), so fold them by what the reader sees —
  // they are sorted by `n`, so the first is the route most sessions took.
  const otherAliases = [
    ...new Map(
      node.aliases.filter((a) => a.surface.toLowerCase() !== node.name.toLowerCase()).map((a) => [a.surface.toLowerCase(), a])
    ).values(),
  ];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      <RegisterEntity kind="node" id={node.id} name={node.name} />
      <nav className="text-xs text-ink-3">
        <Link href="/graph" className="hover:text-ink">
          Graph
        </Link>{" "}
        / <span className="text-ink-2">{node.name}</span>
      </nav>

      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <NodeBadge type={node.type} />
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{node.name}</h1>
          <AskButton prompt={`What do we know about "${node.name}" (${NODE_TYPE_LABEL[node.type]})?`} label={`Ask about ${node.name}`} />
        </div>
        {node.description ? (
          <p className="max-w-2xl text-[14px] leading-relaxed text-ink-2">
            <MarkdownInline>{node.description}</MarkdownInline>
          </p>
        ) : null}
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-3">
          {node.homeProject ? (
            <span>
              in{" "}
              <Link href={`/projects/${node.homeProject.slug}`} className="text-accent hover:underline">
                {node.homeProject.name}
              </Link>
            </span>
          ) : null}
          {node.firstSeen ? (
            <span className="inline-flex items-center gap-1">
              <CalendarDaysIcon className="size-3 shrink-0" aria-hidden="true" />
              {node.firstSeen === node.lastSeen ? node.firstSeen : `${node.firstSeen} → ${node.lastSeen}`}
            </span>
          ) : null}
          <span>
            {node.sessionCount} session{node.sessionCount === 1 ? "" : "s"} · {node.mentionCount} mention
            {node.mentionCount === 1 ? "" : "s"} · degree {node.degree}
          </span>
        </div>
        {otherAliases.length ? (
          <p className="text-xs text-ink-3">
            also seen as{" "}
            {otherAliases.map((a, i) => (
              <span key={a.surface} className="tip" data-tip={describeHow(a.how)}>
                {i > 0 ? ", " : ""}
                <span className="text-ink-2">{a.surface}</span>
              </span>
            ))}
          </p>
        ) : null}
      </header>

      {ego.nodes.length > 1 ? (
        <section>
          <SectionHeading
            title="Neighbourhood"
            action={
              <Link href={`/graph?focus=${node.id}&depth=2`} className="text-xs text-accent hover:underline">
                Two hops out →
              </Link>
            }
          />
          <GraphView
            nodes={ego.nodes}
            edges={ego.edges}
            focusId={node.id}
            height={320}
            labelMin={1}
            projectNames={projectNames}
            label={`One hop around ${node.name}: ${ego.nodes.length} nodes. The same edges are listed below.`}
          />
        </section>
      ) : null}

      <EdgeGroup title="Outgoing edges" neighbours={outgoing} />
      <EdgeGroup title="Incoming edges" neighbours={incoming} />

      {timeline.length ? (
        <section>
          <SectionHeading title={`Evidence (${timeline.length} session${timeline.length === 1 ? "" : "s"})`} />
          <div className="flex flex-col gap-2">
            {timeline.map((t) => (
              <Link
                key={t.sessionId}
                href={`/sessions/${t.sessionId}`}
                className="block rounded-lg border border-transparent px-4 py-3 transition-colors hover:border-hairline hover:bg-surface-2"
              >
                <div className="flex items-baseline gap-3">
                  <span className="shrink-0 font-mono text-xs text-ink-3">{t.date ?? "—"}</span>
                  <span className="shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">{t.projectSlug}</span>
                  <span className="truncate text-[14px] font-medium text-ink">
                    <MarkdownInline>{t.title ?? `Session ${t.sessionId}`}</MarkdownInline>
                  </span>
                </div>
                {t.quote ? (
                  <p className="mt-1 pl-[4.5rem] text-[13px] italic leading-relaxed text-ink-2">
                    <MarkdownInline>{`“${t.quote}”`}</MarkdownInline>
                  </p>
                ) : null}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
