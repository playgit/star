import Link from "next/link";
import { DocumentTextIcon } from "@heroicons/react/16/solid";
import type { ProjectRow, SessionRow } from "@/lib/queries";
import type { SearchMode, UnifiedHit } from "@/lib/search";
import { knowledgeSectionText } from "@/lib/chunking";
import { Sparkline } from "./Sparkline";
import { CategoryBadge } from "./ui";
import { Markdown, MarkdownInline, sanitizeSnippet, stripMarkdown } from "./markdown";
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
  footer,
  aside,
}: {
  session: SessionRow & { snippet?: string };
  showProject?: boolean;
  /** Rendered under the snippet, indented with it (search puts the provenance badges here). */
  footer?: React.ReactNode;
  /** Rendered at the right end of the title line (similar sessions put their similarity here). */
  aside?: React.ReactNode;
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
        {aside ? <span className="ml-auto shrink-0">{aside}</span> : null}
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
      {footer ? <div className="mt-2 pl-[4.5rem]">{footer}</div> : null}
    </Link>
  );
}

// --- search results ----------------------------------------------------------------------------

const ROW = "rounded-lg border border-transparent px-4 py-3 transition-colors hover:border-hairline hover:bg-surface-2";

/** One /search result: the row for its kind with the provenance badges underneath. */
export function SearchHitRow({ hit, mode }: { hit: UnifiedHit; mode: SearchMode }) {
  const badges = <ProvenanceBadges hit={hit} mode={mode} />;
  if (hit.kind === "session") {
    return <SessionItem session={{ ...hit.row, snippet: hit.provenance.snippet }} showProject footer={badges} />;
  }
  if (hit.kind === "project") {
    const p = hit.row;
    return (
      <Link href={`/projects/${p.slug}`} className={`group block ${ROW}`}>
        <div className="flex items-center gap-3">
          <span className="w-[3.75rem] shrink-0">
            <CategoryBadge category={p.category} />
          </span>
          <span className="shrink-0 text-[14px] font-medium text-ink group-hover:text-accent">{p.name}</span>
          <span className="truncate text-[13px] text-ink-3">
            <MarkdownInline>{p.tagline}</MarkdownInline>
          </span>
        </div>
        <HitSnippet snippet={hit.provenance.snippet} />
        <div className="mt-2 pl-[4.5rem]">{badges}</div>
      </Link>
    );
  }
  // Knowledge docs have no page of their own, so the matched section unfolds in place.
  // A project brief's title links to its project.
  const k = hit.row;
  const section = knowledgeSectionText(k.content, hit.provenance.section);
  const title = <MarkdownInline>{k.title}</MarkdownInline>;
  return (
    <div className={ROW}>
      <div className="flex items-center gap-3">
        <span className="w-[3.75rem] shrink-0 text-ink-3">
          <DocumentTextIcon className="size-4" aria-hidden="true" />
        </span>
        {k.project_slug ? (
          <Link href={`/projects/${k.project_slug}`} className="truncate text-[14px] font-medium text-ink hover:text-accent">
            {title}
          </Link>
        ) : (
          <span className="truncate text-[14px] font-medium text-ink">{title}</span>
        )}
        <span className="shrink-0 text-[11px] text-ink-3">{KNOWLEDGE_KINDS[k.kind] ?? k.kind}</span>
      </div>
      <HitSnippet snippet={hit.provenance.snippet} />
      <div className="mt-2 pl-[4.5rem]">{badges}</div>
      {section ? (
        <details className="mt-2 pl-[4.5rem]">
          <summary className="cursor-pointer text-[12px] text-ink-3 hover:text-ink">Read this section</summary>
          <Markdown className="prose-sm mt-2">{section}</Markdown>
        </details>
      ) : null}
    </div>
  );
}

const KNOWLEDGE_KINDS: Record<string, string> = {
  "project-brief": "project brief",
  overview: "portfolio overview",
  theme: "theme",
  faq: "FAQ",
};

function HitSnippet({ snippet }: { snippet: string }) {
  return (
    <p
      className="mt-1 line-clamp-2 pl-[4.5rem] text-[13px] leading-relaxed text-ink-2"
      dangerouslySetInnerHTML={{ __html: sanitizeSnippet(snippet) }}
    />
  );
}

const SESSION_SECTIONS: Record<string, string> = {
  card: "its card (headline and value bullets)",
  summary: "its summary",
  decisions: "its decisions",
  next: "its remaining work and resumption notes",
  changes: "its list of changes",
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Why a hit ranked, as badges: its rank in the keyword (BM25) and vector lists, the fused RRF
 * score, and the section that matched. `mode` is the mode that actually ran, so a keyword
 * search shows no vector badges. In hybrid mode a missing rank reads "—": that list didn't
 * have the chunk at all. Each badge explains itself on hover (.tip).
 */
export function ProvenanceBadges({ hit, mode }: { hit: UnifiedHit; mode: SearchMode }) {
  const p = hit.provenance;
  const similarity = p.distance === null ? null : (1 - p.distance).toFixed(2);
  const part = p.seq > 0 ? ` · part ${p.seq + 1}` : "";
  const sectionTip =
    hit.kind === "session"
      ? `Best-matching part of this session: ${SESSION_SECTIONS[p.section] ?? p.section}`
      : hit.kind === "project"
        ? "Matched the project card: tagline, tech, overview"
        : `Best-matching section of this doc: ${clip(p.section, 60)}`;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="rounded border border-hairline px-1.5 text-[10px] uppercase leading-4 tracking-wide text-ink-3">
        {hit.kind}
      </span>
      {mode !== "semantic" ? (
        p.bm25_rank !== null ? (
          <Badge tip={`Keyword rank ${p.bm25_rank}: BM25 scores how well your words match`}>BM25 #{p.bm25_rank}</Badge>
        ) : (
          <Badge tip="No keyword match in the top 60: found by meaning alone" muted>
            BM25 —
          </Badge>
        )
      ) : null}
      {mode !== "keyword" ? (
        p.vec_rank !== null ? (
          <Badge tip={`Vector rank ${p.vec_rank}: cosine similarity ${similarity} to your query`}>
            VEC #{p.vec_rank} ({similarity})
          </Badge>
        ) : (
          <Badge tip="Not among the 60 nearest chunks by meaning: found by keywords alone" muted>
            VEC —
          </Badge>
        )
      ) : null}
      {p.rrf_score !== null ? (
        <Badge tip="Fused score: 1/(60 + rank) summed over both lists">RRF {p.rrf_score.toFixed(4)}</Badge>
      ) : null}
      <Badge tip={sectionTip}>
        § {clip(p.section, 36)}
        {part}
      </Badge>
    </div>
  );
}

/**
 * A small monospace badge that explains itself on hover. `end` is for a badge at the end of a
 * row: its tip opens leftwards (.tip-end) instead of centred, so it stays on the page.
 * No overflow or transform here: either would clip or trap the .tip tooltip (see globals.css).
 */
export function Badge({
  tip,
  muted = false,
  end = false,
  children,
}: {
  tip: string;
  muted?: boolean;
  end?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span
      data-tip={tip}
      className={`tip${end ? " tip-end" : ""} rounded border border-hairline px-1.5 font-mono text-[10.5px] leading-4 ${
        muted ? "text-ink-3" : "bg-surface-2 text-ink-2"
      }`}
    >
      {children}
    </span>
  );
}

function firstSentence(text: string | null): string {
  if (!text) return "";
  const clean = stripMarkdown(text);
  const m = clean.match(/^.{20,240}?[.!?](\s|$)/);
  return (m ? m[0] : clean.slice(0, 200)).trim();
}
