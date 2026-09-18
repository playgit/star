/**
 * Search from the terminal (`npm run search -- "query"`), printing each hit's provenance: its
 * rank in the keyword (BM25) and vector lists, the cosine similarity, the fused RRF score and
 * the section that matched. It runs the same src/lib/search.ts as /search. Companion to
 * docs/lab/02-hybrid-search-and-rrf.md.
 *
 * Usage: npm run search -- "query" [--mode hybrid|keyword|semantic] [--kind session|project|knowledge]
 *                                  [--project slug] [--limit N] [--depth N] [--rrf-k K]
 *        npm run search -- --similar ID [--kind K] [--strategy card|centroid] [--same-project] [--limit N]
 * Semantic and hybrid modes embed the query through Wanda (VPN + COPILOT_API_KEY in .env.local);
 * without it they fall back to keyword and say so. --similar reads vectors from the DB only.
 */
import { loadLocalEnv } from "./lib/env";
import { getProject } from "../src/lib/queries";
import {
  HIT_KINDS,
  SEARCH_MODES,
  search,
  similarItems,
  type HitKind,
  type SearchMode,
  type SearchResult,
  type UnifiedHit,
} from "../src/lib/search";

loadLocalEnv();

const USAGE = `Usage: npm run search -- "query" [--mode hybrid|keyword|semantic] [--kind session|project|knowledge] [--project slug] [--limit N] [--depth N] [--rrf-k K]
       npm run search -- --similar ID [--kind session|project|knowledge] [--strategy card|centroid] [--same-project] [--limit N]`;

function fail(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const opts = {
    query: "",
    mode: "hybrid" as SearchMode,
    kind: undefined as HitKind | undefined,
    project: undefined as string | undefined,
    limit: undefined as number | undefined,
    depth: undefined as number | undefined,
    rrfK: undefined as number | undefined,
    similar: undefined as number | undefined,
    strategy: "card" as "card" | "centroid",
    sameProject: false,
  };
  const int = (flag: string, v: string | undefined) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < 1) fail(`${flag} needs a positive integer, got "${v ?? ""}"`);
    return n;
  };
  const oneOf = <T extends string>(flag: string, v: string | undefined, allowed: readonly T[]): T => {
    if (!allowed.includes(v as T)) fail(`${flag} must be one of ${allowed.join(", ")}`);
    return v as T;
  };
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--mode") opts.mode = oneOf(a, argv[++i], SEARCH_MODES);
    else if (a === "--kind") opts.kind = oneOf(a, argv[++i], HIT_KINDS);
    else if (a === "--project") opts.project = argv[++i] || fail("--project needs a slug");
    else if (a === "--limit") opts.limit = int(a, argv[++i]);
    else if (a === "--depth") opts.depth = int(a, argv[++i]);
    else if (a === "--rrf-k") {
      const v = argv[++i];
      opts.rrfK = Number(v);
      if (v === undefined || v === "" || !Number.isFinite(opts.rrfK) || opts.rrfK < 0) fail(`--rrf-k needs a number ≥ 0, got "${v ?? ""}"`);
    }
    else if (a === "--similar") opts.similar = int(a, argv[++i]);
    else if (a === "--strategy") opts.strategy = oneOf(a, argv[++i], ["card", "centroid"] as const);
    else if (a === "--same-project") opts.sameProject = true;
    else if (a === "--help" || a === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else if (a.startsWith("--")) fail(`Unknown argument "${a}"`);
    else words.push(a);
  }
  opts.query = words.join(" ").trim();
  if (opts.similar === undefined && !opts.query) fail("Give a query, or --similar ID.");
  if (opts.similar !== undefined && opts.query) fail("--similar takes no query.");
  if (opts.project && !getProject(opts.project)) fail(`There is no project "${opts.project}".`);
  return opts;
}

const cell = (s: string, width: number) => (s.length > width ? `${s.slice(0, width - 1)}…` : s.padEnd(width));
const num = (n: number | null, digits: number) => (n === null ? "—" : n.toFixed(digits));

function printTable(hits: UnifiedHit[]) {
  if (!hits.length) {
    console.log("  (no results)");
    return;
  }
  console.log(`  ${"#".padStart(2)}  ${cell("kind", 9)} ${"id".padStart(5)}  ${cell("title", 46)} ${"bm25#".padStart(5)} ${"vec#".padStart(4)} ${"sim".padStart(5)} ${"rrf".padStart(6)}  section`);
  hits.forEach((h, i) => {
    const p = h.provenance;
    const title = h.kind === "session" && h.project_slug ? `${h.project_slug} · ${h.title}` : h.title;
    const section = p.seq > 0 ? `${p.section} #${p.seq + 1}` : p.section;
    console.log(
      `  ${String(i + 1).padStart(2)}  ${cell(h.kind, 9)} ${String(h.id).padStart(5)}  ${cell(title.replace(/\s+/g, " "), 46)} ` +
        `${(p.bm25_rank === null ? "—" : String(p.bm25_rank)).padStart(5)} ${(p.vec_rank === null ? "—" : String(p.vec_rank)).padStart(4)} ` +
        `${num(p.distance === null ? null : 1 - p.distance, 3).padStart(5)} ${num(p.rrf_score, 4).padStart(6)}  ${section}`
    );
  });
}

function timingLine(r: SearchResult): string {
  const t = r.timings;
  const parts = [
    t.embed_ms !== undefined ? `embed ${t.embed_ms} ms` : null,
    t.bm25_ms !== undefined ? `bm25 ${t.bm25_ms} ms` : null,
    t.vec_ms !== undefined ? `vec ${t.vec_ms} ms` : null,
    `total ${t.total_ms} ms`,
  ];
  return parts.filter(Boolean).join(" · ");
}

(async () => {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.similar !== undefined) {
    const kind = opts.kind ?? "session";
    const hits = similarItems(kind, opts.similar, { limit: opts.limit, strategy: opts.strategy, sameProject: opts.sameProject });
    console.log(`\nSimilar to ${kind} ${opts.similar} · ${opts.strategy}${opts.sameProject ? " · same project" : ""} · ${hits.length} results`);
    printTable(hits);
    console.log();
    return;
  }

  const r = await search(opts.query, opts.mode, {
    kinds: opts.kind ? [opts.kind] : undefined,
    project: opts.project,
    limit: opts.limit,
    depth: opts.depth,
    rrfK: opts.rrfK,
  });
  const scope = [opts.kind, opts.project && `project ${opts.project}`, opts.rrfK !== undefined && `rrf-k ${opts.rrfK}`]
    .filter(Boolean)
    .join(", ");
  const ran = r.effectiveMode === r.mode ? r.mode : `${r.mode} → ran as ${r.effectiveMode}`;
  console.log(`\n"${opts.query}" · ${ran}${scope ? ` · ${scope}` : ""} · ${r.hits.length} results · ${timingLine(r)}`);
  if (r.notice) console.log(`  ! ${r.notice}`);
  printTable(r.hits);
  console.log();
})().catch((e) => {
  console.error(`search failed: ${(e as Error).message}`);
  process.exit(1);
});
