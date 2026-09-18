/**
 * "Similar sessions" and "Similar projects": the items whose card vectors sit nearest to this
 * one's. similarItems (src/lib/search.ts) reads the vectors from the DB, so this makes no
 * network call. It renders nothing when there is no vector index or when the item is newer
 * than the index: a DB without vectors shows the page without the block.
 */
import Link from "next/link";
import { hasVecIndex, vecAvailable } from "@/lib/db";
import { similarItems, type UnifiedHit } from "@/lib/search";
import { Badge, SessionItem } from "./cards";
import { CategoryBadge, SectionHeading } from "./ui";
import { MarkdownInline } from "./markdown";

// "Unrelated" is measured on this corpus: the median cosine similarity of random pairs of card
// vectors is 0.35 for sessions and 0.44 for projects. A session's nearest neighbour: 0.72.
const TIPS = {
  session: "Cosine similarity of the two sessions' embeddings (unrelated ones score ≈ 35%)",
  project: "Cosine similarity of the two projects' embeddings (unrelated ones score ≈ 45%)",
} as const;

function Similarity({ hit, tip }: { hit: UnifiedHit; tip: string }) {
  const d = hit.provenance.distance;
  if (d === null) return null;
  return (
    <Badge tip={tip} end>
      {Math.round((1 - d) * 100)}%
    </Badge>
  );
}

export function SimilarBlock({ kind, id, limit = 6 }: { kind: "session" | "project"; id: number; limit?: number }) {
  if (!vecAvailable() || !hasVecIndex()) return null;
  const hits = similarItems(kind, id, { limit });
  if (!hits.length) return null;
  const heading = (
    <SectionHeading
      title={kind === "session" ? "Similar sessions" : "Similar projects"}
      action={<span className="text-xs text-ink-3">closest in meaning</span>}
    />
  );

  if (kind === "session") {
    return (
      <section>
        {heading}
        <div className="rounded-xl border border-hairline bg-surface-1 p-2">
          {hits.map((h) =>
            h.kind === "session" ? (
              <SessionItem key={h.id} session={h.row} showProject aside={<Similarity hit={h} tip={TIPS.session} />} />
            ) : null
          )}
        </div>
      </section>
    );
  }

  return (
    <section>
      {heading}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {hits.map((h) =>
          h.kind === "project" ? (
            <Link
              key={h.id}
              href={`/projects/${h.slug}`}
              className="group flex flex-col gap-2 rounded-xl border border-hairline bg-surface-1 p-4 transition-colors hover:border-accent/40 hover:bg-surface-2"
            >
              <div className="flex items-center gap-2">
                <span className="truncate text-[14px] font-semibold text-ink group-hover:text-accent">{h.row.name}</span>
                {h.row.is_fork ? <span className="shrink-0 text-[10px] uppercase tracking-wide text-ink-3">fork</span> : null}
                <span className="ml-auto flex shrink-0 items-center gap-2">
                  <CategoryBadge category={h.row.category} />
                  <Similarity hit={h} tip={TIPS.project} />
                </span>
              </div>
              <p className="line-clamp-2 text-[13px] leading-relaxed text-ink-2">
                <MarkdownInline>{h.row.tagline ?? h.row.description ?? "—"}</MarkdownInline>
              </p>
            </Link>
          ) : null
        )}
      </div>
    </section>
  );
}
