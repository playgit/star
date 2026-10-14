import Link from "next/link";
import { getStats, getDailyCounts, getProjects, getRecentSessions, getWeeklyActivity } from "@/lib/queries";
import { ContributionGraph } from "@/components/ContributionGraph";
import { StatTile, SectionHeading } from "@/components/ui";
import { ProjectCard, SessionItem } from "@/components/cards";
import { InfiniteSessions } from "@/components/InfiniteSessions";
import { BoltIcon, CalendarDaysIcon, ClockIcon, CpuChipIcon, RectangleStackIcon } from "@heroicons/react/24/outline";
import { ArrowRightIcon, PlayIcon } from "@heroicons/react/16/solid";

export const dynamic = "force-dynamic";

/** Rows per page of "Latest work" — the first page is server-rendered, the rest stream in on scroll. */
const LATEST_PAGE = 20;

export default function Overview() {
  const stats = getStats();
  const counts = getDailyCounts();
  const top = getProjects({ sort: "recent" }).filter((p) => p.session_count > 0).slice(0, 6);
  const recent = getRecentSessions(LATEST_PAGE);

  const months = monthSpan(stats.first, stats.last);

  return (
    <div className="flex flex-col gap-10">
      <section className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Everything I’ve worked on <span className="text-ink-2">(that’s tracked in git)</span></h1>
          <p className="mt-1 text-[14px] text-ink-2">
            {stats.sessions} logged work sessions across {stats.projects} projects, {stats.first} → {stats.last}.
          </p>
        </div>
        {/* The in-app tour (src/showcase/): the link starts it, and the runtime takes it off the URL. */}
        <Link
          href="/?showcase=star-pitch"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-hairline bg-surface-1 px-3.5 py-1.5 text-sm text-ink-2 transition-colors hover:border-accent/40 hover:bg-surface-2 hover:text-ink"
        >
          <PlayIcon className="size-4 text-accent" aria-hidden="true" />
          Take the tour
        </Link>
      </section>

      <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile label="projects" value={stats.projects} sub={`${stats.active_projects} with session logs`} icon={<RectangleStackIcon />} />
        <StatTile label="work sessions" value={stats.sessions} icon={<BoltIcon />} />
        <StatTile label="active days" value={stats.active_days} icon={<CalendarDaysIcon />} />
        <StatTile label="months of work" value={months} icon={<ClockIcon />} />
        <StatTile label="technologies" value={stats.technologies} icon={<CpuChipIcon />} />
      </section>

      <section className="rounded-xl border border-hairline bg-surface-1 p-5">
        <SectionHeading title="Contribution graph" action={<span className="text-xs text-ink-3">last 12 months · click a day to drill in</span>} />
        <ContributionGraph counts={counts} from={stats.first} to={stats.last} maxWeeks={53} />
      </section>

      <section>
        <SectionHeading
          title="Most recent projects"
          action={
            <Link href="/projects?sort=recent" className="inline-flex items-center gap-1 text-xs text-accent hover:underline">
              all projects
              <ArrowRightIcon className="size-3" aria-hidden="true" />
            </Link>
          }
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {top.map((p) => (
            <ProjectCard key={p.slug} project={p} spark={getWeeklyActivity(p.id)} />
          ))}
        </div>
      </section>

      <section>
        <SectionHeading title="Latest work" />
        <div className="rounded-xl border border-hairline bg-surface-1 p-2">
          <InfiniteSessions initialCount={recent.length} pageSize={LATEST_PAGE}>
            {recent.map((s) => (
              <SessionItem key={s.id} session={s} showProject />
            ))}
          </InfiniteSessions>
        </div>
      </section>
    </div>
  );
}

function monthSpan(first: string, last: string): number {
  if (!first || !last) return 0;
  const a = new Date(first);
  const b = new Date(last);
  return Math.max(1, (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() + 1);
}
