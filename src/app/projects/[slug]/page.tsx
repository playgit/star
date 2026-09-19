import Link from "next/link";
import { notFound } from "next/navigation";
import { getProject, getProjectSessions, getDailyCounts, getProjects } from "@/lib/queries";
import { ContributionGraph } from "@/components/ContributionGraph";
import { SectionHeading, TechChip, CategoryBadge } from "@/components/ui";
import { Markdown, MarkdownInline } from "@/components/markdown";
import { SessionItem, parseJsonArray } from "@/components/cards";
import { SimilarBlock } from "@/components/Similar";
import { RegisterEntity } from "@/components/copilot/RegisterEntity";
import { AskButton } from "@/components/copilot/AskButton";
import { getGraphSlice, getNeighbours, resolveNode } from "@/lib/kg/queries";
import { NodeBadge } from "@/components/graph/NodeBadge";
import { GraphView } from "@/components/graph/GraphView";
import { CalendarDaysIcon, CheckCircleIcon, FolderIcon, MinusCircleIcon } from "@heroicons/react/16/solid";

export const dynamic = "force-dynamic";

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const project = getProject(slug);
  if (!project) notFound();

  const sessions = getProjectSessions(project.id);
  const tech = parseJsonArray(project.tech);
  const siblings = project.group_slug
    ? getProjects({ includeForks: true }).filter((p) => p.group_slug === project.group_slug && p.slug !== project.slug)
    : [];
  const projectNode = resolveNode(project.slug, "Project").node;
  const neighbours = projectNode ? getNeighbours(projectNode.id, 1, { minWeight: 2, limit: 12 }) : [];
  // The same neighbourhood as the chips below it, drawn: one hop, the thin edges dropped.
  const ego = projectNode
    ? getGraphSlice({ focus: projectNode.id, depth: 1, min: 2, docs: false, maxNodes: 60, maxEdges: 240 })
    : { nodes: [], edges: [], truncated: false };
  const projectNames = Object.fromEntries(getProjects({ includeForks: true }).map((p) => [p.id, p.name]));

  return (
    <div className="flex flex-col gap-8">
      <RegisterEntity kind="project" id={project.id} name={project.name} />
      <nav className="text-xs text-ink-3">
        <Link href="/projects" className="hover:text-ink">
          Projects
        </Link>{" "}
        / <span className="text-ink-2">{project.name}</span>
      </nav>

      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{project.name}</h1>
          <CategoryBadge category={project.category} />
          {project.is_fork ? <span className="text-[11px] uppercase tracking-wide text-ink-3">vendored fork</span> : null}
          <AskButton prompt={`Summarise the project "${project.name}" (slug ${project.slug}).`} label={`Ask about ${project.name}`} />
        </div>
        {project.tagline ? (
          <p className="text-[15px] text-ink-2">
            <MarkdownInline>{project.tagline}</MarkdownInline>
          </p>
        ) : null}
        {project.overview ? (
          <Markdown className="max-w-3xl text-[14px] leading-relaxed">{project.overview}</Markdown>
        ) : project.description ? (
          <Markdown className="max-w-3xl text-[14px] leading-relaxed">{project.description}</Markdown>
        ) : null}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {tech.map((t) => (
            <TechChip key={t} tech={t} />
          ))}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 pt-1 text-xs text-ink-3">
          <span className="inline-flex items-center gap-1 font-mono">
            <FolderIcon className="size-3 shrink-0" aria-hidden="true" />
            {project.path}
          </span>
          {project.is_git ? (
            <span className="inline-flex items-center gap-1">
              <CheckCircleIcon className="size-3 shrink-0 text-good" aria-hidden="true" />
              git repo
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <MinusCircleIcon className="size-3 shrink-0" aria-hidden="true" />
              not under git
            </span>
          )}
          {project.first_session ? (
            <span className="inline-flex items-center gap-1">
              <CalendarDaysIcon className="size-3 shrink-0" aria-hidden="true" />
              {project.session_count} sessions · {project.first_session} → {project.last_session}
            </span>
          ) : null}
          {siblings.length ? (
            <span>
              related:{" "}
              {siblings.map((s, i) => (
                <span key={s.slug}>
                  {i > 0 ? ", " : ""}
                  <Link href={`/projects/${s.slug}`} className="text-accent hover:underline">
                    {s.slug}
                  </Link>
                </span>
              ))}
            </span>
          ) : null}
        </div>
      </header>

      {project.first_session && project.last_session && sessions.length > 2 ? (
        <section className="rounded-xl border border-hairline bg-surface-1 p-5">
          <SectionHeading title="Activity" />
          <ContributionGraph counts={getDailyCounts(project.id)} from={project.first_session} to={project.last_session} />
        </section>
      ) : null}

      {neighbours.length >= 3 ? (
        <section>
          <SectionHeading
            title="Graph neighbourhood"
            action={
              <Link href={`/graph?project=${project.slug}`} className="text-xs text-accent hover:underline">
                Explore in graph →
              </Link>
            }
          />
          {ego.nodes.length > 1 ? (
            <div className="mb-3">
              <GraphView
                nodes={ego.nodes}
                edges={ego.edges}
                focusId={projectNode?.id}
                height={320}
                labelMin={1}
                projectNames={projectNames}
                label={`One hop around ${project.name}: ${ego.nodes.length} nodes. The same neighbours are listed below.`}
              />
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {neighbours.map(({ node, edge }) => (
              <Link
                key={node.id}
                href={`/graph/${node.id}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface-1 px-2.5 py-1 text-xs text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
              >
                <NodeBadge type={node.type} label={false} />
                {node.name}
                <span className="text-ink-3">· {edge.evidenceCount || edge.weight}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <SimilarBlock kind="project" id={project.id} />

      <section>
        <SectionHeading title={`Sessions (${sessions.length})`} />
        {sessions.length ? (
          <div className="rounded-xl border border-hairline bg-surface-1 p-2">
            {sessions.map((s) => (
              <SessionItem key={s.id} session={s} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-ink-3">No session logs for this project — it predates the /wrapup workflow or is a reference clone.</p>
        )}
      </section>
    </div>
  );
}
