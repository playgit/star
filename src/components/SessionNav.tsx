import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/16/solid";
import type { SessionNeighbour } from "@/lib/queries";

/**
 * Prev/next through the global session sequence — the same (date DESC, id DESC) order as the
 * home page's "Latest work" list, so arriving from there and stepping forward continues the
 * run the reader was already in. Direction follows the day page: older left, newer right.
 */
export function SessionNav({
  older,
  newer,
  projectSlug,
  projectName,
}: {
  older?: SessionNeighbour;
  newer?: SessionNeighbour;
  projectSlug: string;
  projectName: string;
}) {
  return (
    <nav className="flex items-center justify-between gap-4 text-xs text-ink-3">
      {older ? (
        <Link
          href={`/sessions/${older.id}`}
          className="inline-flex min-w-0 items-center gap-1 hover:text-ink"
          title={older.title ?? undefined}
        >
          <ChevronLeftIcon className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {older.date} · {older.project_slug}
          </span>
        </Link>
      ) : (
        <span className="inline-flex items-center gap-1 opacity-40">
          <ChevronLeftIcon className="size-4 shrink-0" aria-hidden="true" />
          Oldest
        </span>
      )}

      <Link href={`/projects/${projectSlug}`} className="shrink-0 hover:text-ink">
        {projectName}
      </Link>

      {newer ? (
        <Link
          href={`/sessions/${newer.id}`}
          className="inline-flex min-w-0 items-center gap-1 hover:text-ink"
          title={newer.title ?? undefined}
        >
          <span className="truncate">
            {newer.date} · {newer.project_slug}
          </span>
          <ChevronRightIcon className="size-4 shrink-0" aria-hidden="true" />
        </Link>
      ) : (
        <span className="inline-flex items-center gap-1 opacity-40">
          Newest
          <ChevronRightIcon className="size-4 shrink-0" aria-hidden="true" />
        </span>
      )}
    </nav>
  );
}
