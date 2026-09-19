import Link from "next/link";
import { MagnifyingGlassIcon } from "@heroicons/react/16/solid";
import { getAtlas, type AtlasPoint } from "@/lib/atlas/queries";
import {
  BACKGROUND,
  COLOR_MODES,
  FOCUS,
  MONTH_RAMP,
  RING,
  SERIES,
  monthPosition,
  monthWindow,
  type ColorMode,
  type Swatch,
} from "@/lib/atlas/palette";
import { search, type SearchResult } from "@/lib/search";
import { categoryColor } from "@/components/icons";
import { SectionHeading } from "@/components/ui";
import { AtlasMap, type AtlasMapCluster, type AtlasMapPoint } from "@/components/atlas/AtlasMap";

export const dynamic = "force-dynamic";

const MODES: Record<ColorMode, { label: string; tip: string }> = {
  cluster: { label: "Cluster", tip: "The regions k-means found on the map, each named by an LLM" },
  category: { label: "Category", tip: "One project category at a time, the rest in grey" },
  month: { label: "Month", tip: "When the work happened: older is darker" },
  project: { label: "Project", tip: "One project at a time, the rest in grey" },
};

const KIND_LABEL = { session: "Session", project: "Project", knowledge: "Knowledge" } as const;
const HIGHLIGHT_LIMIT = 60;

type Params = { q?: string; color?: string; project?: string; category?: string; cluster?: string };

function hrefOf(p: AtlasPoint): string | null {
  if (p.kind === "session") return `/sessions/${p.id}`;
  if (p.kind === "project") return p.project_slug ? `/projects/${p.project_slug}` : null;
  return p.project_slug ? `/projects/${p.project_slug}` : null; // a doc has no page: open its project
}

function subOf(p: AtlasPoint): string {
  const parts: string[] = [KIND_LABEL[p.kind]];
  if (p.kind === "project") {
    if (p.category) parts.push(p.category);
    if (p.date) parts.push(`last session ${p.date}`);
  } else {
    parts.push(p.project_name ?? "whole portfolio");
    if (p.date) parts.push(p.kind === "knowledge" ? `through ${p.date}` : p.date);
  }
  return parts.join(" · ");
}

/** The most frequent value of `key` among the points, with each value's count. */
function tally(points: AtlasPoint[], key: (p: AtlasPoint) => string | null): [string, number][] {
  const counts = new Map<string, number>();
  for (const p of points) {
    const v = key(p);
    if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export default async function AtlasPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const atlas = getAtlas();
  if (!atlas) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader />
        <p className="rounded-xl border border-hairline bg-surface-1 px-5 py-10 text-center text-sm text-ink-3">
          No atlas yet. Run <code className="font-mono text-ink-2">npm run atlas</code> on the laptop (it maps the vectors
          that <code className="font-mono text-ink-2">npm run embed</code> made), then push the DB.
        </p>
      </div>
    );
  }
  const { points, clusters, meta, slots } = atlas;

  const q = params.q?.trim() ?? "";
  const mode: ColorMode = COLOR_MODES.find((m) => m === params.color) ?? (params.project ? "project" : params.category ? "category" : "cluster");
  const projects = tally(points, (p) => p.project_slug);
  const projectNames = new Map(points.map((p) => [p.project_slug, p.project_name]));
  const categories = tally(points, (p) => p.category);
  const focusProject = mode === "project" ? (projects.find(([s]) => s === params.project)?.[0] ?? projects[0]?.[0] ?? null) : null;
  const focusCategory =
    mode === "category" ? (categories.find(([c]) => c === params.category)?.[0] ?? categories[0]?.[0] ?? null) : null;
  const clusterParam = params.cluster !== undefined && params.cluster !== "" ? Number(params.cluster) : NaN;
  const focusCluster = !q && clusters.some((c) => c.id === clusterParam) ? clusterParam : null;

  let result: SearchResult | null = null;
  if (q) result = await search(q, "hybrid", { limit: HIGHLIGHT_LIMIT });
  const hits = result ? new Set(result.hits.map((h) => `${h.kind}:${h.id}`)) : null;

  // What each point wears. The server decides and the island only paints, so the legend below and
  // the canvas can't disagree.
  const months = monthWindow(points.map((p) => p.date));
  let swatches: Swatch[];
  let fillOf: (p: AtlasPoint) => number;
  if (mode === "cluster") {
    swatches = SERIES.map((token) => ({ token }));
    fillOf = (p) => slots[p.cluster] ?? 0;
  } else if (mode === "month") {
    swatches = [...months.map((_, i) => ({ ramp: MONTH_RAMP, t: months.length > 1 ? i / (months.length - 1) : 1 })), { token: BACKGROUND }];
    fillOf = (p) => {
      const t = monthPosition(p.date, months);
      return t === null ? months.length : Math.round(t * (months.length - 1));
    };
  } else if (mode === "category") {
    swatches = [{ token: BACKGROUND }, { color: categoryColor(focusCategory).fg }];
    fillOf = (p) => (p.category === focusCategory ? 1 : 0);
  } else {
    swatches = [{ token: BACKGROUND }, { token: FOCUS }];
    fillOf = (p) => (p.project_slug === focusProject ? 1 : 0);
  }
  const focusMode = mode === "category" || mode === "project";

  const mapPoints: AtlasMapPoint[] = points
    .map((p): AtlasMapPoint => {
      const key = `${p.kind}:${p.id}`;
      const hit = hits?.has(key) ?? false;
      return {
        key,
        x: p.x,
        y: p.y,
        cluster: p.cluster,
        title: p.title,
        sub: subOf(p),
        href: hrefOf(p),
        fill: fillOf(p),
        ...(hits ? (hit ? { ring: true } : { dim: true }) : focusCluster !== null && p.cluster !== focusCluster ? { dim: true } : {}),
      };
    })
    // Drawing order: dimmed, then the focus modes' grey background, then the rest, search hits last.
    .map((p, i) => ({ p, i, layer: p.ring ? 3 : p.dim ? 0 : focusMode && p.fill === 0 ? 1 : 2 }))
    .sort((a, b) => a.layer - b.layer || a.i - b.i)
    .map(({ p }) => p);
  const mapClusters: AtlasMapCluster[] = clusters.map((c) => ({ id: c.id, label: c.label, cx: c.cx, cy: c.cy, slot: slots[c.id] ?? 0 }));
  const onMap = hits ? mapPoints.filter((p) => p.ring).length : 0;

  // Links that change one parameter and keep the rest (plain GET, no client JS).
  const href = (patch: Partial<Params>) => {
    const merged: Params = {
      q: q || undefined,
      color: mode === "cluster" ? undefined : mode,
      project: mode === "project" ? (focusProject ?? undefined) : undefined,
      category: mode === "category" ? (focusCategory ?? undefined) : undefined,
      cluster: focusCluster !== null ? String(focusCluster) : undefined,
      ...patch,
    };
    const entries = Object.entries(merged).filter((e): e is [string, string] => Boolean(e[1]));
    return entries.length ? `/atlas?${new URLSearchParams(entries)}` : "/atlas";
  };
  const p = meta.params;
  const count = (fill: number) => mapPoints.filter((pt) => pt.fill === fill).length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader />

      <div className="flex flex-col gap-3">
        <form action="/atlas" method="get" className="flex gap-2">
          {mode !== "cluster" ? <input type="hidden" name="color" value={mode} /> : null}
          {focusProject ? <input type="hidden" name="project" value={focusProject} /> : null}
          {focusCategory ? <input type="hidden" name="category" value={focusCategory} /> : null}
          <input
            name="q"
            defaultValue={q}
            placeholder="Light up the hits for a search, e.g. diarization, LDAP login, poker…"
            className="flex-1 rounded-lg border border-hairline bg-surface-1 px-4 py-2.5 text-[15px] text-ink outline-none placeholder:text-ink-3 focus:border-accent/50"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
          >
            <MagnifyingGlassIcon className="size-4" aria-hidden="true" />
            Highlight
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-1 rounded-lg border border-hairline bg-surface-1 p-1" role="group" aria-label="Colour by">
            <span className="px-2 text-ink-3">Colour by</span>
            {COLOR_MODES.map((m) => (
              <Link
                key={m}
                href={href({ color: m === "cluster" ? undefined : m, project: undefined, category: undefined, cluster: undefined })}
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
          {mode === "project" ? (
            <form action="/atlas" method="get" className="flex items-center gap-2">
              <input type="hidden" name="color" value="project" />
              {q ? <input type="hidden" name="q" value={q} /> : null}
              <select
                name="project"
                defaultValue={focusProject ?? ""}
                aria-label="Project to show"
                className="rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 text-ink-2 outline-none focus:border-accent/50"
              >
                {[...projects].sort((a, b) => a[0].localeCompare(b[0])).map(([slug, n]) => (
                  <option key={slug} value={slug}>
                    {slug} ({n})
                  </option>
                ))}
              </select>
              <button type="submit" className="rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 text-ink-2 hover:text-ink">
                Show
              </button>
            </form>
          ) : null}
        </div>

        {result ? (
          <div className="flex flex-col gap-1 text-xs">
            <p className="text-ink-3">
              <span className="text-ink-2">
                {onMap} of the top {result.hits.length} {result.effectiveMode} hits
              </span>{" "}
              for <span className="text-ink-2">“{q}”</span> are ringed; the rest of the map is dimmed.{" "}
              <Link href={`/search?q=${encodeURIComponent(q)}`} className="text-accent hover:underline">
                See them as a list
              </Link>
              {" · "}
              <Link href={href({ q: undefined })} className="text-accent hover:underline">
                Clear
              </Link>
            </p>
            {result.notice ? <p className="text-ink-3">{result.notice}</p> : null}
          </div>
        ) : null}
      </div>

      <AtlasMap
        points={mapPoints}
        clusters={mapClusters}
        swatches={swatches}
        focusCluster={focusCluster}
        label={`Map of ${points.length} sessions, projects and knowledge docs in ${clusters.length} clusters, coloured by ${mode}. The clusters are listed below.`}
      />
      <noscript>
        <p className="text-xs text-ink-3">The map needs JavaScript. The clusters it shows are listed below.</p>
      </noscript>

      <section className="rounded-xl border border-hairline bg-surface-1 p-5">
        <SectionHeading title={`Legend · ${MODES[mode].label.toLowerCase()}`} />
        {mode === "cluster" ? (
          <p className="text-sm text-ink-2">
            Each colour is a region k-means found on the map, and its name is drawn on it. There are {clusters.length} regions
            and eight hues, so a hue repeats, but never on two regions that touch. The regions are listed below.
            {atlas.colourTier < 2 ? " A few touching regions share hues that are harder to tell apart; the labels tell them apart." : ""}
          </p>
        ) : null}
        {mode === "month" && months.length ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3 text-xs text-ink-3">
              <span>{months[0]}</span>
              <span
                className="h-2.5 w-64 max-w-full rounded-full"
                style={{ background: `linear-gradient(90deg, ${MONTH_RAMP.map((t) => `var(${t})`).join(", ")})` }}
              />
              <span>{months[months.length - 1]}</span>
              <span className="ml-3 inline-flex items-center gap-1.5">
                <Dot color={`var(${BACKGROUND})`} /> no date ({count(months.length)})
              </span>
            </div>
            <p className="text-xs text-ink-3">
              A session&apos;s month, a project&apos;s last session, a knowledge doc&apos;s &ldquo;sessions through&rdquo;. The ramp covers the
              latest {months.length} months; anything older takes the darkest step.
            </p>
          </div>
        ) : null}
        {mode === "category" ? (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-ink-3">
              One category at a time: a scatter can&apos;t keep a dozen colours apart. Pick another below.
            </p>
            <div className="flex flex-wrap gap-2">
              {categories.map(([c, n]) => (
                <Link
                  key={c}
                  href={href({ category: c })}
                  aria-current={c === focusCategory ? "true" : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${
                    c === focusCategory ? "border-accent/40 bg-accent-soft text-ink" : "border-hairline bg-surface-2 text-ink-2 hover:text-ink"
                  }`}
                >
                  <Dot color={c === focusCategory ? categoryColor(c).fg : `var(${BACKGROUND})`} />
                  {c} <span className="text-ink-3">{n}</span>
                </Link>
              ))}
            </div>
          </div>
        ) : null}
        {mode === "project" && focusProject ? (
          <div className="flex flex-wrap items-center gap-4 text-xs text-ink-2">
            <span className="inline-flex items-center gap-1.5">
              <Dot color={`var(${FOCUS})`} />
              <Link href={`/projects/${focusProject}`} className="text-ink hover:text-accent">
                {projectNames.get(focusProject) ?? focusProject}
              </Link>
              <span className="text-ink-3">{count(1)} points</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Dot color={`var(${BACKGROUND})`} /> everything else <span className="text-ink-3">{count(0)}</span>
            </span>
          </div>
        ) : null}
        {hits ? (
          <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-ink-2">
            <span className="inline-block size-3 rounded-full border-2" style={{ borderColor: `var(${RING})` }} /> a search hit for “{q}”
          </p>
        ) : null}
      </section>

      <section>
        <SectionHeading
          title={`${clusters.length} clusters`}
          action={
            focusCluster !== null ? (
              <Link href={href({ cluster: undefined })} className="text-xs text-accent hover:underline">
                Show every cluster
              </Link>
            ) : null
          }
        />
        <div className="grid gap-2 sm:grid-cols-2">
          {clusters.map((c) => {
            const mix = tally(
              points.filter((pt) => pt.cluster === c.id),
              (pt) => pt.project_name
            ).slice(0, 3);
            return (
              <Link
                key={c.id}
                href={href({ color: undefined, project: undefined, category: undefined, cluster: String(c.id), q: undefined })}
                aria-current={c.id === focusCluster ? "true" : undefined}
                className={`flex flex-col gap-1 rounded-xl border px-4 py-3 transition-colors hover:bg-surface-2 ${
                  c.id === focusCluster ? "border-accent/40 bg-surface-2" : "border-hairline bg-surface-1"
                }`}
              >
                <span className="flex items-center gap-2">
                  <Dot color={`var(${SERIES[slots[c.id] ?? 0]})`} />
                  <span className="text-sm font-medium text-ink">{c.label}</span>
                  <span className="ml-auto font-mono text-[11px] text-ink-3">{c.size}</span>
                </span>
                {c.description ? <span className="text-xs text-ink-2">{c.description}</span> : null}
                {mix.length ? (
                  <span className="text-[11px] text-ink-3">{mix.map(([name, n]) => `${name} ${n}`).join(" · ")}</span>
                ) : null}
              </Link>
            );
          })}
        </div>
      </section>

      {p ? (
        <p className="text-[11px] text-ink-3">
          {p.n.toLocaleString("en-GB")} points ({p.level === "card" ? "one per item" : "one per chunk"}) · UMAP with {p.nNeighbors}{" "}
          neighbours, min_dist {p.minDist}, seed {p.seed} · k-means++ ({p.k} clusters) on{" "}
          {p.clusterSpace === "2d" ? "the map" : "the full vectors"} · the map keeps {Math.round(p.neighbourhoodKept * 100)}% of each
          point&apos;s 15 nearest neighbours · labels by {meta.model ?? "?"} · built {meta.generated_at?.slice(0, 16).replace("T", " ")} UTC
        </p>
      ) : null}
    </div>
  );
}

function PageHeader() {
  return (
    <header>
      <h1 className="text-2xl font-semibold tracking-tight text-ink">Atlas</h1>
      <p className="mt-1 text-sm text-ink-2">
        Every session, project and knowledge doc on one map, placed by meaning: things that say similar things sit close
        together. Distances between far-apart regions mean little; neighbourhoods mean a lot.
      </p>
    </header>
  );
}

function Dot({ color }: { color: string }) {
  return <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />;
}
