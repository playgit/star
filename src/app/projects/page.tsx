import { getProjects, getCategories, getWeeklyActivity, getTechStats, type ProjectSort } from "@/lib/queries";
import { ProjectCard } from "@/components/cards";
import { CategoryIcon, categoryColor } from "@/components/icons";
import { MagnifyingGlassIcon, XMarkIcon } from "@heroicons/react/16/solid";
import Link from "next/link";

export const dynamic = "force-dynamic";

const SORTS: { value: ProjectSort; label: string }[] = [
  { value: "activity", label: "Most active" },
  { value: "recent", label: "Recently updated" },
  { value: "oldest", label: "Oldest first" },
  { value: "name", label: "A–Z" },
];

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; tech?: string; forks?: string; sort?: string }>;
}) {
  const params = await searchParams;
  const includeForks = params.forks === "1";
  const sort = SORTS.some((s) => s.value === params.sort) ? (params.sort as ProjectSort) : "activity";
  const projects = getProjects({
    q: params.q,
    category: params.category,
    tech: params.tech,
    includeForks,
    sort,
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
          {params.forks ? <input type="hidden" name="forks" value={params.forks} /> : null}
          {params.sort ? <input type="hidden" name="sort" value={params.sort} /> : null}
          <span className="relative">
            <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <input
              name="q"
              defaultValue={params.q ?? ""}
              placeholder="Search projects…"
              className="w-64 rounded-lg border border-hairline bg-surface-1 py-2 pl-9 pr-3 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-accent/50"
            />
          </span>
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
            icon={<CategoryIcon category={c.category} className="size-3 shrink-0" />}
            color={categoryColor(c.category)}
          />
        ))}
        <span className="mx-2 h-4 w-px bg-hairline" />
        <FilterChip href={qs({ forks: includeForks ? undefined : "1" })} active={includeForks} label="include forks" />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-ink-3">Sort</span>
        {SORTS.map((s) => (
          <FilterChip
            key={s.value}
            href={qs({ sort: s.value === "activity" ? undefined : s.value })}
            active={sort === s.value}
            label={s.label}
          />
        ))}
      </div>

      {params.tech ? (
        <div className="text-sm text-ink-2">
          Filtering by tech <span className="font-medium text-accent">{params.tech}</span>{" "}
          <Link href={qs({ tech: undefined })} className="inline-flex items-center gap-1 text-ink-3 hover:text-ink">
            <XMarkIcon className="size-3" aria-hidden="true" />
            clear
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

function FilterChip({
  href,
  active,
  label,
  icon,
  color,
}: {
  href: string;
  active: boolean;
  label: string;
  icon?: React.ReactNode;
  color?: { fg: string; bg: string };
}) {
  return (
    <Link
      href={href}
      style={active && color ? { color: color.fg, backgroundColor: color.bg } : undefined}
      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 transition-colors ${
        active
          ? `font-medium ${color ? "" : "bg-accent-soft text-accent"}`
          : "border border-hairline bg-surface-1 text-ink-2 hover:text-ink"
      }`}
    >
      {icon && color && !active ? <span style={{ color: color.fg }} className="inline-flex">{icon}</span> : icon}
      {label}
    </Link>
  );
}
