import Link from "next/link";
import { getProjects } from "@/lib/queries";
import { getGraphSlice, resolveNode } from "@/lib/kg/queries";
import { ENTITY_TYPES, type EntityType, type GraphNode } from "@/lib/kg/types";
import { GraphLegend } from "@/components/graph/GraphLegend";
import { GraphView } from "@/components/graph/GraphView";
import { NodeBadge } from "@/components/graph/NodeBadge";
import { SectionHeading } from "@/components/ui";

export const dynamic = "force-dynamic";

const DEFAULT_TYPES: readonly EntityType[] = ["Project", "Technology", "ExternalSystem"];
const TOP_LIMIT = 40;

type Params = {
  types?: string | string[];
  project?: string;
  focus?: string;
  depth?: string;
  min?: string;
  docs?: string;
  q?: string;
};

export default async function GraphPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;

  const rawTypes = params.types;
  const typesGiven = rawTypes !== undefined;
  const scoped = typesGiven || Boolean(params.project) || Boolean(params.focus) || Boolean(params.q);
  // The form sends one `types` per checkbox; a hand-written URL (the lab note's exercises, a
  // shared link) usually comma-joins them, so accept both spellings.
  const givenTypes = (Array.isArray(rawTypes) ? rawTypes : rawTypes ? [rawTypes] : []).flatMap((t) => t.split(","));
  const selectedTypes: EntityType[] = typesGiven
    ? givenTypes.filter((t): t is EntityType => (ENTITY_TYPES as readonly string[]).includes(t))
    : scoped
      ? [...ENTITY_TYPES]
      : [...DEFAULT_TYPES];
  const docs = params.docs === "on";
  const depth = Math.min(3, Math.max(1, Number(params.depth) || 2));
  const min = params.min ? Math.max(1, Number(params.min) || 1) : scoped ? 1 : 2;

  let focusId = params.focus ? Number(params.focus) : undefined;
  let resolveNotice: string | null = null;
  let candidates: GraphNode[] = [];
  if (params.q && !focusId) {
    const r = resolveNode(params.q);
    if (r.node) focusId = r.node.id;
    else if (r.candidates.length) candidates = r.candidates;
    else resolveNotice = `No graph node matches "${params.q}".`;
  }

  const slice = getGraphSlice({
    types: selectedTypes,
    project: params.project || undefined,
    focus: focusId,
    depth,
    min,
    docs,
  });

  const projects = getProjects().sort((a, b) => a.name.localeCompare(b.name));
  // Every project, forks included, so a hovered node names its home project before its card lands.
  const projectNames = Object.fromEntries(getProjects({ includeForks: true }).map((p) => [p.id, p.name]));
  const topNodes = [...slice.nodes].sort((a, b) => b.degree - a.degree || b.mentionCount - a.mentionCount).slice(0, TOP_LIMIT);

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Graph</h1>
        <p className="mt-1 text-sm text-ink-2">
          Projects, technologies, components, concepts, decisions, problems and external systems, found across every
          session and connected by evidenced edges — hover a node&apos;s page for the quotes behind it. Filter below;
          open a node for its full neighbourhood.
        </p>
      </header>

      <form action="/graph" method="get" className="flex flex-col gap-3 rounded-xl border border-hairline bg-surface-1 p-4">
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-xs font-medium text-ink-3">Types</span>
          {ENTITY_TYPES.map((t) => (
            <label key={t} className="inline-flex items-center gap-1.5 text-xs text-ink-2">
              <input type="checkbox" name="types" value={t} defaultChecked={selectedTypes.includes(t)} className="accent-accent" />
              {t}
            </label>
          ))}
          <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-ink-2">
            <input type="checkbox" name="docs" defaultChecked={docs} className="accent-accent" />
            include sessions &amp; knowledge docs
          </label>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-ink-3">
            Project
            <select
              name="project"
              defaultValue={params.project ?? ""}
              className="rounded-lg border border-hairline bg-surface-1 px-2 py-1.5 text-ink-2 outline-none focus:border-accent/50"
            >
              <option value="">Every project</option>
              {projects.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-ink-3">
            Depth
            <select
              name="depth"
              defaultValue={String(depth)}
              className="rounded-lg border border-hairline bg-surface-1 px-2 py-1.5 text-ink-2 outline-none focus:border-accent/50"
            >
              {[1, 2, 3].map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-ink-3">
            Min edge weight
            <input
              type="number"
              name="min"
              min={1}
              defaultValue={min}
              className="w-20 rounded-lg border border-hairline bg-surface-1 px-2 py-1.5 text-ink-2 outline-none focus:border-accent/50"
            />
          </label>
          <label className="flex flex-1 flex-col gap-1 text-xs text-ink-3">
            Find a node
            <input
              type="text"
              name="q"
              defaultValue={params.q ?? ""}
              placeholder="e.g. sqlite-vec, LDAP, a project name…"
              className="rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 text-ink outline-none placeholder:text-ink-3 focus:border-accent/50"
            />
          </label>
          <button type="submit" className="rounded-lg bg-accent px-4 py-1.5 text-sm font-medium text-white transition-opacity hover:opacity-90">
            Apply
          </button>
        </div>
      </form>

      {resolveNotice ? <p className="text-xs text-ink-3">{resolveNotice}</p> : null}
      {candidates.length ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
          did you mean:
          {candidates.map((c) => (
            <Link
              key={c.id}
              href={`/graph?focus=${c.id}`}
              className="inline-flex items-center gap-1 rounded-full border border-hairline px-2 py-1 text-ink-2 hover:border-accent/40"
            >
              <NodeBadge type={c.type} label={false} />
              {c.name}
            </Link>
          ))}
        </div>
      ) : null}

      <p className="text-xs text-ink-3">
        {slice.nodes.length} nodes · {slice.edges.length} edges
        {slice.truncated ? " · truncated to fit the view — narrow the filters to see the rest" : ""}
      </p>

      <GraphView
        nodes={slice.nodes}
        edges={slice.edges}
        focusId={focusId}
        height={640}
        labelMin={8}
        projectNames={projectNames}
        label={`Force-directed graph of ${slice.nodes.length} nodes and ${slice.edges.length} edges. The same nodes are listed in the table below.`}
      />

      <section>
        <SectionHeading title={`Top nodes in view (${Math.min(TOP_LIMIT, slice.nodes.length)} of ${slice.nodes.length})`} />
        {topNodes.length ? (
          <div className="overflow-x-auto rounded-xl border border-hairline bg-surface-1">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-hairline text-left text-[11px] uppercase tracking-wide text-ink-3">
                  <th className="px-4 py-2 font-medium">Name</th>
                  <th className="px-4 py-2 font-medium">Type</th>
                  <th className="px-4 py-2 font-medium">Degree</th>
                  <th className="px-4 py-2 font-medium">Mentions</th>
                </tr>
              </thead>
              <tbody>
                {topNodes.map((n) => (
                  <tr key={n.id} className="border-b border-hairline last:border-0 hover:bg-surface-2">
                    <td className="px-4 py-2">
                      <Link href={`/graph/${n.id}`} className="text-ink hover:text-accent">
                        {n.name}
                      </Link>
                    </td>
                    <td className="px-4 py-2">
                      <NodeBadge type={n.type} label={false} />
                    </td>
                    <td className="px-4 py-2 font-mono text-ink-3">{n.degree}</td>
                    <td className="px-4 py-2 font-mono text-ink-3">{n.mentionCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-ink-3">
            No nodes match these filters. Widen them, or run{" "}
            <code className="font-mono text-ink-2">npm run graph</code> on the laptop if the graph hasn&apos;t been built
            yet.
          </p>
        )}
      </section>

      <section className="rounded-xl border border-hairline bg-surface-1 p-5">
        <SectionHeading title="Legend" />
        <GraphLegend />
      </section>
    </div>
  );
}
