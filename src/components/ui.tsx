import Link from "next/link";

export function StatTile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded-xl border border-hairline bg-surface-1 px-5 py-4">
      <div className="text-3xl font-semibold tracking-tight text-ink">{value}</div>
      <div className="mt-1 text-[13px] text-ink-3">
        {label}
        {sub ? <span className="text-ink-3/70"> · {sub}</span> : null}
      </div>
    </div>
  );
}

export function TechChip({ tech, link = true }: { tech: string; link?: boolean }) {
  const inner = (
    <span className="inline-flex items-center rounded-full border border-hairline bg-surface-2 px-2.5 py-0.5 text-xs text-ink-2 transition-colors hover:border-accent/40 hover:text-ink">
      {tech}
    </span>
  );
  return link ? <Link href={`/projects?tech=${encodeURIComponent(tech)}`}>{inner}</Link> : inner;
}

export function CategoryBadge({ category }: { category: string | null }) {
  if (!category) return null;
  return (
    <span className="inline-flex items-center rounded-md bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
      {category}
    </span>
  );
}

export function SectionHeading({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-baseline justify-between">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-3">{title}</h2>
      {action}
    </div>
  );
}
