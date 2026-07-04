import Link from "next/link";
import { getTechStats } from "@/lib/queries";
import { SectionHeading } from "@/components/ui";

export const dynamic = "force-dynamic";

export default function TechPage() {
  const stats = getTechStats();
  const maxSessions = Math.max(...stats.map((s) => s.sessions), 1);

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Technologies</h1>
        <p className="mt-1 text-sm text-ink-2">
          Every technology detected across projects and session logs (forks excluded). Click through to the projects using it.
        </p>
      </header>

      <section className="rounded-xl border border-hairline bg-surface-1 p-5">
        <SectionHeading title={`${stats.length} technologies · by session mentions`} />
        <div className="flex flex-col gap-1.5">
          {stats.map((t) => (
            <Link
              key={t.tech}
              href={`/projects?tech=${encodeURIComponent(t.tech)}`}
              className="group grid grid-cols-[160px_1fr_auto] items-center gap-3 rounded-md px-2 py-1 transition-colors hover:bg-surface-2"
            >
              <span className="truncate text-[13px] text-ink group-hover:text-accent">{t.tech}</span>
              <span className="h-4 overflow-hidden rounded-sm bg-surface-2">
                <span
                  className="block h-full rounded-sm"
                  style={{
                    width: `${Math.max((t.sessions / maxSessions) * 100, 1.5)}%`,
                    background: "var(--cell-2)",
                  }}
                />
              </span>
              <span className="whitespace-nowrap text-right font-mono text-[11px] text-ink-3">
                {t.sessions} sessions · {t.projects} projects
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
