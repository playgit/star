import Link from "next/link";
import type { ProjectRow, SessionRow } from "@/lib/queries";
import { Sparkline } from "./Sparkline";
import { CategoryBadge } from "./ui";
import { MarkdownInline, sanitizeSnippet, stripMarkdown } from "./markdown";
import { categoryColor } from "./icons";

export function parseJsonArray(s: string | null | undefined): string[] {
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function ProjectCard({ project, spark }: { project: ProjectRow; spark?: number[] }) {
  const tech = parseJsonArray(project.tech).slice(0, 5);
  const tint = categoryColor(project.category, 0.05).bg;
  return (
    <Link
      href={`/projects/${project.slug}`}
      style={{ backgroundImage: `linear-gradient(${tint}, ${tint})` }}
      className="group flex flex-col gap-3 rounded-xl border border-hairline bg-surface-1 p-5 transition-colors hover:border-accent/40 hover:bg-surface-2"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[15px] font-semibold text-ink group-hover:text-accent">{project.name}</h3>
            {project.is_fork ? <span className="text-[10px] uppercase tracking-wide text-ink-3">fork</span> : null}
          </div>
          <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-ink-2">
            <MarkdownInline>{project.tagline ?? project.description ?? "—"}</MarkdownInline>
          </p>
        </div>
        <CategoryBadge category={project.category} />
      </div>
      <div className="mt-auto flex items-end justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {tech.map((t) => (
            <span key={t} className="rounded-full border border-hairline bg-surface-2 px-2 py-0.5 text-[11px] text-ink-3">
              {t}
            </span>
          ))}
        </div>
        <div className="shrink-0 text-right">
          {spark && spark.length ? <Sparkline values={spark} width={96} height={24} /> : null}
          <div className="mt-0.5 text-[11px] text-ink-3">
            {project.session_count > 0 ? `${project.session_count} sessions` : "no session log"}
            {project.last_session ? ` · ${project.last_session}` : ""}
          </div>
        </div>
      </div>
    </Link>
  );
}

export function SessionItem({
  session,
  showProject = false,
}: {
  session: SessionRow & { snippet?: string };
  showProject?: boolean;
}) {
  const bullets = parseJsonArray(session.value_bullets);
  return (
    <Link
      href={`/sessions/${session.id}`}
      className="group block rounded-lg border border-transparent px-4 py-3 transition-colors hover:border-hairline hover:bg-surface-2"
    >
      <div className="flex items-baseline gap-3">
        <span className="shrink-0 font-mono text-xs text-ink-3">{session.date ?? "—"}</span>
        {showProject && session.project_slug ? (
          <span className="shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">
            {session.project_slug}
          </span>
        ) : null}
        <span className="truncate text-[14px] font-medium text-ink group-hover:text-accent">
          <MarkdownInline>{session.title}</MarkdownInline>
        </span>
        {session.source === "git" ? (
          <span className="shrink-0 rounded border border-hairline px-1.5 text-[10px] uppercase tracking-wide text-ink-3">
            git
          </span>
        ) : null}
      </div>
      {session.snippet ? (
        <p
          className="mt-1 line-clamp-2 pl-[4.5rem] text-[13px] leading-relaxed text-ink-2"
          dangerouslySetInnerHTML={{ __html: sanitizeSnippet(session.snippet) }}
        />
      ) : (
        <p className="mt-1 line-clamp-2 pl-[4.5rem] text-[13px] leading-relaxed text-ink-2">
          {session.headline ?? bullets[0] ?? firstSentence(session.summary)}
        </p>
      )}
    </Link>
  );
}

function firstSentence(text: string | null): string {
  if (!text) return "";
  const clean = stripMarkdown(text);
  const m = clean.match(/^.{20,240}?[.!?](\s|$)/);
  return (m ? m[0] : clean.slice(0, 200)).trim();
}
