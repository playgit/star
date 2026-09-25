import fs from "fs";
import { ArrowDownTrayIcon } from "@heroicons/react/24/outline";
import { DB_PATH } from "@/lib/db";
import { getExportSummary } from "@/lib/export";

export const dynamic = "force-dynamic";

// Deliberately unlisted: no NAV entry and not linked from anywhere. Reach it by URL.
export const metadata = { title: "Export — Star", robots: { index: false, follow: false } };

function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(0)} MB`;
}

function DownloadCard({
  href,
  title,
  detail,
  children,
}: {
  href: string;
  title: string;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-hairline bg-surface-1 p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          <p className="mt-0.5 font-mono text-[11px] text-ink-3">{detail}</p>
        </div>
        <a
          href={href}
          download
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-accent-soft px-3 py-1.5 text-sm text-accent transition-colors hover:bg-surface-2"
        >
          <ArrowDownTrayIcon className="size-4" aria-hidden="true" />
          Download
        </a>
      </div>
      <div className="text-sm text-ink-2">{children}</div>
    </section>
  );
}

export default function ExportPage() {
  const s = getExportSummary();
  let dbSize = "";
  try {
    dbSize = ` · ~${mb(fs.statSync(DB_PATH).size)}`;
  } catch {}

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Export</h1>
        <p className="mt-1 text-sm text-ink-2">
          Everything Star holds, as of the last sync ({s.lastIngest ?? "unknown"}). Sessions from{" "}
          {s.firstDate ?? "?"} to {s.lastDate ?? "?"}. The text is redacted, exactly as the dashboard shows it.
        </p>
      </header>

      <DownloadCard
        href="/api/export/zip"
        title="Readable archive"
        detail={`.zip · ${s.sessions} sessions · ${s.projects} projects · ${s.knowledge} knowledge docs`}
      >
        One Markdown file per session log, project and knowledge document, plus every row as JSON in{" "}
        <code>data/</code>. Opens anywhere, with no tooling.
      </DownloadCard>

      <DownloadCard href="/api/export/db" title="Full database" detail={`.sqlite${dbSize}`}>
        The whole <code>star.db</code>: enrichment, search index, embeddings, atlas and knowledge graph. It is a
        consistent, compacted snapshot, and dropping it in as <code>data/star.db</code> restores the dashboard.
        The vector tables need the sqlite-vec extension to query.
      </DownloadCard>
    </div>
  );
}
