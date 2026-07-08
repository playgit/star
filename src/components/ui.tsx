import Link from "next/link";
import { CategoryIcon, categoryColor } from "./icons";

export function StatTile({
  label,
  value,
  sub,
  icon,
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-hairline bg-surface-1 px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="text-3xl font-semibold tracking-tight text-ink">{value}</div>
        {icon ? <span className="mt-1 text-ink-3 [&>svg]:size-5">{icon}</span> : null}
      </div>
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
  const { fg, bg } = categoryColor(category);
  return (
    <span
      title={category}
      aria-label={category}
      style={{ color: fg, backgroundColor: bg }}
      className="inline-flex shrink-0 items-center justify-center rounded-md p-1.5"
    >
      <CategoryIcon category={category} className="size-3.5 shrink-0" />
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
