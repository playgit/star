import { getProjects, getCategories, getWeeklyActivity, getTechStats } from "@/lib/queries";
import { ProjectCard } from "@/components/cards";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; tech?: string; forks?: string; sort?: string }>;
}) {
  const params = await searchParams;
  const includeForks = params.forks === "1";
  const projects = getProjects({
    q: params.q,
    category: params.category,
    tech: params.tech,
    includeForks,
    sort: (params.sort as "activity" | "recent" | "name") ?? "activity",
  });
  const categories = getCategories();
  const topTech = getTechStats().slice(0, 12);

  const qs = (patch: Record<string, string | undefined>) => {
    const merged: Record<string, string> = {};
    for (const [k, v] of Object.entries({ ...params, ...patch })) if (v) merged[k] = v;
    const s = new URLSearchParams(merged).toString();
    return s ? `/projects?${s}` : "/projects";
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Projects</h1>
        <form action="/projects" method="get" className="flex items-center gap-2">
          {params.category ? <input type="hidden" name="category" value={params.category} /> : null}
          {params.tech ? <input type="hidden" name="tech" value={params.tech} /> : null}
          <input
            name="q"
            defaultValue={params.q ?? ""}
            placeholder="Search projects…"
            className="w-64 rounded-lg border border-hairline bg-surface-1 px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-accent/50"
          />
        </form>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <FilterChip href={qs({ category: undefined })} active={!params.category} label="All categories" />
        {categories.map((c) => (
          <FilterChip
            key={c.category}
            href={qs({ category: c.category })}
            active={params.category === c.category}
            label={`${c.category} (${c.n})`}
          />
        ))}
        <span className="mx-2 h-4 w-px bg-hairline" />
        <FilterChip href={qs({ forks: includeForks ? undefined : "1" })} active={includeForks} label="include forks" />
      </div>

      {params.tech ? (
        <div className="text-sm text-ink-2">
          Filtering by tech <span className="font-medium text-accent">{params.tech}</span>{" "}
          <Link href={qs({ tech: undefined })} className="text-ink-3 hover:text-ink">
            ✕ clear
          </Link>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {topTech.map((t) => (
            <Link
              key={t.tech}
              href={qs({ tech: t.tech })}
              className="rounded-full border border-hairline bg-surface-1 px-2.5 py-0.5 text-[11px] text-ink-3 transition-colors hover:border-accent/40 hover:text-ink"
            >
              {t.tech}
            </Link>
          ))}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((p) => (
          <ProjectCard key={p.slug} project={p} spark={p.session_count > 0 ? getWeeklyActivity(p.id) : undefined} />
        ))}
      </div>
      {!projects.length ? <p className="py-12 text-center text-sm text-ink-3">No projects match.</p> : null}
    </div>
  );
}

function FilterChip({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      className={`rounded-full px-3 py-1 transition-colors ${
        active ? "bg-accent-soft font-medium text-accent" : "border border-hairline bg-surface-1 text-ink-2 hover:text-ink"
      }`}
    >
      {label}
    </Link>
  );
}
