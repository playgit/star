import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdjacentSessions, getSession } from "@/lib/queries";
import { SessionNav } from "@/components/SessionNav";
import { SimilarBlock } from "@/components/Similar";
import { SectionHeading, TechChip } from "@/components/ui";
import { Markdown, MarkdownInline } from "@/components/markdown";
import { parseJsonArray } from "@/components/cards";
import { RegisterEntity } from "@/components/copilot/RegisterEntity";
import { AskButton } from "@/components/copilot/AskButton";
import { CalendarDaysIcon, HashtagIcon } from "@heroicons/react/16/solid";

export const dynamic = "force-dynamic";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = getSession(Number(id));
  if (!session) notFound();

  const { older, newer } = getAdjacentSessions(session.date, session.id);
  const bullets = parseJsonArray(session.value_bullets);
  const tech = parseJsonArray(session.tech);
  const changes = (() => {
    try {
      return JSON.parse(session.changes) as { path: string; description: string }[];
    } catch {
      return [];
    }
  })();

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      <RegisterEntity kind="session" id={session.id} name={session.title ?? `Session ${session.id}`} />
      <nav className="text-xs text-ink-3">
        <Link href="/projects" className="hover:text-ink">
          Projects
        </Link>{" "}
        /{" "}
        <Link href={`/projects/${session.project_slug}`} className="hover:text-ink">
          {session.project_name}
        </Link>{" "}
        / <span className="text-ink-2">{session.date}</span>
      </nav>

      <SessionNav
        older={older}
        newer={newer}
        projectSlug={session.project_slug ?? ""}
        projectName={session.project_name ?? "Project"}
      />

      <header>
        <div className="flex items-center gap-3 text-xs text-ink-3">
          <span className="inline-flex items-center gap-1 font-mono">
            <CalendarDaysIcon className="size-3 shrink-0" aria-hidden="true" />
            {session.date}
          </span>
          {session.branch ? <span className="font-mono">⎇ {session.branch}</span> : null}
          {session.commit_hash ? (
            <span className="inline-flex items-center gap-1 font-mono">
              <HashtagIcon className="size-3 shrink-0" aria-hidden="true" />
              {session.commit_hash.slice(0, 10)}
            </span>
          ) : null}
          {session.source === "git" ? (
            <span className="rounded border border-hairline px-1.5 uppercase tracking-wide">derived from git history</span>
          ) : null}
        </div>
        <div className="mt-2 flex items-start gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            <MarkdownInline>{session.title}</MarkdownInline>
          </h1>
          <span className="mt-1.5">
            <AskButton prompt={`Summarise session ${session.id} ("${session.title}") on ${session.date}.`} label="Ask about this session" />
          </span>
        </div>
        {session.headline ? <p className="mt-2 text-[15px] text-accent">{session.headline}</p> : null}
      </header>

      {bullets.length ? (
        <section className="rounded-xl border border-hairline bg-surface-1 p-5">
          <SectionHeading title="Delivered" />
          <ul className="flex flex-col gap-2">
            {bullets.map((b, i) => (
              <li key={i} className="flex gap-2.5 text-[14px] leading-relaxed text-ink-2">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
                <MarkdownInline>{b}</MarkdownInline>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {session.summary ? (
        <section>
          <SectionHeading title="Session summary" />
          <Markdown className="text-[14px] leading-relaxed">{session.summary}</Markdown>
        </section>
      ) : null}

      {changes.length ? (
        <section>
          <SectionHeading title={`Changes (${changes.length})`} />
          <div className="overflow-x-auto rounded-xl border border-hairline bg-surface-1">
            <table className="w-full text-[13px]">
              <tbody>
                {changes.map((c, i) => (
                  <tr key={i} className="border-b border-hairline last:border-0">
                    <td className="whitespace-nowrap px-4 py-2 align-top font-mono text-xs text-ink-3">{c.path}</td>
                    <td className="px-4 py-2 text-ink-2">
                      <MarkdownInline>{c.description}</MarkdownInline>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {session.decisions ? (
        <section>
          <SectionHeading title="Decisions & rationale" />
          <Markdown className="text-[14px] leading-relaxed">{session.decisions}</Markdown>
        </section>
      ) : null}

      {session.remaining_work ? (
        <section>
          <SectionHeading title="Remaining work" />
          <Markdown className="text-[14px] leading-relaxed">{session.remaining_work}</Markdown>
        </section>
      ) : null}

      <SimilarBlock kind="session" id={session.id} />

      <div className="border-t border-hairline pt-4">
        <SessionNav
          older={older}
          newer={newer}
          projectSlug={session.project_slug ?? ""}
          projectName={session.project_name ?? "Project"}
        />
      </div>

      <footer className="flex flex-wrap items-center gap-3 border-t border-hairline pt-4 text-xs text-ink-3">
        <span className="font-mono">{session.file_path}</span>
        <span>·</span>
        {tech.map((t) => (
          <TechChip key={t} tech={t} />
        ))}
      </footer>
    </div>
  );
}
