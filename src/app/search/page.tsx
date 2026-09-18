import Link from "next/link";
import { MagnifyingGlassIcon } from "@heroicons/react/16/solid";
import { getProjects } from "@/lib/queries";
import { HIT_KINDS, SEARCH_MODES, search, type HitKind, type SearchMode, type SearchResult } from "@/lib/search";
import { SearchHitRow } from "@/components/cards";

export const dynamic = "force-dynamic";

const MODES: Record<SearchMode, { label: string; tip: string }> = {
  hybrid: { label: "Hybrid", tip: "Keyword and semantic rankings, fused with RRF" },
  semantic: { label: "Semantic", tip: "The chunks nearest your query in meaning" },
  keyword: { label: "Keyword", tip: "BM25: the chunks that best match your words" },
};

const KINDS: Record<"all" | HitKind, string> = {
  all: "All",
  session: "Sessions",
  project: "Projects",
  knowledge: "Knowledge",
};

const RESULT_LIMIT = 30;

type Params = { q?: string; project?: string; mode?: string; kind?: string };

export default async function SearchPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const project = params.project || undefined;
  const mode = SEARCH_MODES.find((m) => m === params.mode) ?? "hybrid";
  const kind = HIT_KINDS.find((k) => k === params.kind) ?? "all";
  const result = q
    ? await search(q, mode, { project, kinds: kind === "all" ? undefined : [kind], limit: RESULT_LIMIT })
    : null;
  const projects = getProjects({ includeForks: true }).filter((p) => p.session_count > 0);

  // Links that change one parameter and keep the rest (plain GET, no client JS).
  const href = (patch: Partial<Params>) => {
    const merged: Params = { q: q || undefined, project, mode: mode === "hybrid" ? undefined : mode, kind: kind === "all" ? undefined : kind, ...patch };
    const entries = Object.entries(merged).filter((e): e is [string, string] => Boolean(e[1]));
    return entries.length ? `/search?${new URLSearchParams(entries)}` : "/search";
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Search</h1>
        <p className="mt-1 text-sm text-ink-2">
          Every session, project and knowledge doc, searched by keyword and by meaning. The badges on each result show
          why it ranked.
        </p>
      </header>

      <form action="/search" method="get" className="flex gap-2">
        {mode !== "hybrid" ? <input type="hidden" name="mode" value={mode} /> : null}
        {kind !== "all" ? <input type="hidden" name="kind" value={kind} /> : null}
        <input
          name="q"
          defaultValue={q}
          autoFocus
          placeholder="e.g. how did I handle diarization, LDAP login, why sqlite…"
          className="flex-1 rounded-lg border border-hairline bg-surface-1 px-4 py-2.5 text-[15px] text-ink outline-none placeholder:text-ink-3 focus:border-accent/50"
        />
        <select
          name="project"
          defaultValue={project ?? ""}
          className="rounded-lg border border-hairline bg-surface-1 px-3 py-2.5 text-sm text-ink-2 outline-none focus:border-accent/50"
        >
          <option value="">all projects</option>
          {projects.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.slug}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          <MagnifyingGlassIcon className="size-4" aria-hidden="true" />
          Search
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-1 rounded-lg border border-hairline bg-surface-1 p-1" role="group" aria-label="Search mode">
          {SEARCH_MODES.map((m) => (
            <Link
              key={m}
              href={href({ mode: m === "hybrid" ? undefined : m })}
              data-tip={MODES[m].tip}
              aria-current={m === mode ? "page" : undefined}
              className={`tip rounded-md px-3 py-1 transition-colors ${
                m === mode ? "bg-accent-soft font-medium text-accent" : "text-ink-2 hover:text-ink"
              }`}
            >
              {MODES[m].label}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Result kind">
          {(["all", ...HIT_KINDS] as const).map((k) => (
            <Link
              key={k}
              href={href({ kind: k === "all" ? undefined : k })}
              aria-current={k === kind ? "page" : undefined}
              className={`rounded-full px-3 py-1 transition-colors ${
                k === kind ? "bg-accent-soft font-medium text-accent" : "border border-hairline bg-surface-1 text-ink-2 hover:text-ink"
              }`}
            >
              {KINDS[k]}
            </Link>
          ))}
        </div>
      </div>

      {result ? (
        <>
          <div className="flex flex-col gap-1">
            <p className="text-xs text-ink-3">
              <span className="text-ink-2">
                {result.hits.length} result{result.hits.length === 1 ? "" : "s"} · {result.effectiveMode}
              </span>{" "}
              for <span className="text-ink-2">“{q}”</span>
              {project ? ` in ${project}` : ""}
              <span className="text-ink-3"> · {timings(result)}</span>
            </p>
            {result.notice ? <p className="text-xs text-ink-3">{result.notice}</p> : null}
          </div>
          <div className="rounded-xl border border-hairline bg-surface-1 p-2">
            {result.hits.map((h) => (
              <SearchHitRow key={`${h.kind}:${h.id}`} hit={h} mode={result.effectiveMode} />
            ))}
            {!result.hits.length ? (
              <p className="py-10 text-center text-sm text-ink-3">Nothing found — try other words, or another mode.</p>
            ) : null}
          </div>
        </>
      ) : (
        <p className="py-8 text-center text-sm text-ink-3">
          Ask in your own words, or type a term. Hybrid combines both kinds of search.
        </p>
      )}
    </div>
  );
}

function timings(r: SearchResult): string {
  const t = r.timings;
  const parts = [
    t.embed_ms !== undefined ? `embed ${Math.round(t.embed_ms)} ms` : null,
    t.bm25_ms !== undefined ? `BM25 ${Math.round(t.bm25_ms)} ms` : null,
    t.vec_ms !== undefined ? `vector ${Math.round(t.vec_ms)} ms` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : `${Math.round(t.total_ms)} ms`;
}
