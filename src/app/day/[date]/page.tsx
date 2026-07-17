import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/16/solid";
import { notFound } from "next/navigation";
import { getSessionsOnDate } from "@/lib/queries";
import { SessionItem } from "@/components/cards";
import { RegisterEntity } from "@/components/copilot/RegisterEntity";
import { AskButton } from "@/components/copilot/AskButton";

export const dynamic = "force-dynamic";

export default async function DayPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();
  const sessions = getSessionsOnDate(date);

  const prev = shift(date, -1);
  const next = shift(date, 1);
  const weekday = new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <RegisterEntity kind="day" id={date} name={date} />
      <nav className="flex items-center justify-between text-xs text-ink-3">
        <Link href={`/day/${prev}`} className="inline-flex items-center gap-1 hover:text-ink">
          <ChevronLeftIcon className="size-4" aria-hidden="true" />
          {prev}
        </Link>
        <Link href="/" className="hover:text-ink">
          Overview
        </Link>
        <Link href={`/day/${next}`} className="inline-flex items-center gap-1 hover:text-ink">
          {next}
          <ChevronRightIcon className="size-4" aria-hidden="true" />
        </Link>
      </nav>

      <header>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{weekday}</h1>
          <AskButton prompt={`What did I work on on ${date}?`} label="Ask about this day" />
        </div>
        <p className="mt-1 text-sm text-ink-2">
          {sessions.length} session{sessions.length === 1 ? "" : "s"} across{" "}
          {new Set(sessions.map((s) => s.project_slug)).size} project(s)
        </p>
      </header>

      {sessions.length ? (
        <div className="rounded-xl border border-hairline bg-surface-1 p-2">
          {sessions.map((s) => (
            <SessionItem key={s.id} session={s} showProject />
          ))}
        </div>
      ) : (
        <p className="py-12 text-center text-sm text-ink-3">No sessions logged on this day.</p>
      )}
    </div>
  );
}

function shift(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
