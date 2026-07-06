import { searchSessions, getProjects } from "@/lib/queries";
import { SessionItem } from "@/components/cards";
import { MagnifyingGlassIcon } from "@heroicons/react/16/solid";

export const dynamic = "force-dynamic";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; project?: string }>;
}) {
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const hits = q ? searchSessions(q, { project: params.project }) : [];
  const projects = getProjects({ includeForks: true }).filter((p) => p.session_count > 0);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Search</h1>
        <p className="mt-1 text-sm text-ink-2">Full-text search across every session summary, deliverable, and headline.</p>
      </header>

      <form action="/search" method="get" className="flex gap-2">
        <input
          name="q"
          defaultValue={q}
          autoFocus
          placeholder="e.g. diarization, save/load, LDAP, dashboard…"
          className="flex-1 rounded-lg border border-hairline bg-surface-1 px-4 py-2.5 text-[15px] text-ink outline-none placeholder:text-ink-3 focus:border-accent/50"
        />
        <select
          name="project"
          defaultValue={params.project ?? ""}
          className="rounded-lg border border-hairline bg-surface-1 px-3 py-2.5 text-sm text-ink-2 outline-none focus:border-accent/50"
        >
          <option value="">all projects</option>
          {projects.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.slug}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          <MagnifyingGlassIcon className="size-4" aria-hidden="true" />
          Search
        </button>
      </form>

      {q ? (
        <>
          <p className="text-xs text-ink-3">
            {hits.length} result{hits.length === 1 ? "" : "s"} for <span className="text-ink-2">“{q}”</span>
            {params.project ? ` in ${params.project}` : ""}
          </p>
          <div className="rounded-xl border border-hairline bg-surface-1 p-2">
            {hits.map((s) => (
              <SessionItem key={s.id} session={s} showProject />
            ))}
            {!hits.length ? <p className="py-10 text-center text-sm text-ink-3">Nothing found — try a broader term.</p> : null}
          </div>
        </>
      ) : (
        <p className="py-8 text-center text-sm text-ink-3">Type a term to search every logged session.</p>
      )}
    </div>
  );
}
