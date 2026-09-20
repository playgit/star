/**
 * Hybrid search: BM25 over chunk text (`chunks_fts`) and nearest-neighbour search over chunk
 * vectors (`vec_chunks`), fused with reciprocal-rank fusion (RRF) and grouped back to the
 * sessions, projects and knowledge docs the chunks came from.
 *
 * Every hit carries its provenance: its rank in each list, the fused score, the matching
 * section and the matched text. /search shows these as badges, which is how you see *why*
 * something ranked. See docs/lab/02-hybrid-search-and-rrf.md.
 *
 * Search degrades instead of failing. If sqlite-vec didn't load, the index is empty or the
 * embedding endpoint can't be reached, a semantic or hybrid search runs as a keyword search and
 * says so in `notice`.
 */
import { getDb, hasVecIndex, vecAvailable } from "./db";
import { ftsQuery, ftsTerms, getProject, getProjectById, getSession, type ProjectRow, type SessionRow } from "./queries";
import { getKnowledgeById, type KnowledgeRow } from "./copilot/knowledge";
import { leadText, stripHeader, type ChunkKind } from "./chunking";
import { stripMarkdown } from "./md-sections";
import { EmbedUnavailableError, embedQuery, fromBlob, toBlob } from "./llm/embed";

export type SearchMode = "keyword" | "semantic" | "hybrid";
export type HitKind = ChunkKind;

export const SEARCH_MODES: readonly SearchMode[] = ["hybrid", "semantic", "keyword"];
export const HIT_KINDS: readonly HitKind[] = ["session", "project", "knowledge"];

/**
 * RRF's k (Cormack et al. 2009). It damps the top ranks: at k = 60, first place is worth 1/61
 * against second's 1/62 — nearly the same, so a chunk that is mediocre in *both* lists outscores
 * one that is first in a single list. k = 10 sharpens that: 1/11 against 1/12.
 *
 * Was 60 until 2026-09-20. `.planning/hostname-redaction` Session 3 measured k = 10 together with
 * `DEFAULT_WEIGHTS` against the 45-question set and adopted both under the rule fixed in advance
 * (`.planning/embeddings-graph-lora/TRACKER.md`): hybrid recall@5 +0.13 [+0.05, +0.22],
 * hybrid+graph +0.09 [+0.01, +0.17], with no regression in recall@10 or MRR on either. Each knob
 * *alone* failed that rule — see `eval/results/2026-09-20-rrf10-w13.json`.
 */
export const RRF_K = 10;
/**
 * Per-list RRF weights: the vector leg counts 3× the BM25 leg (w/(k + rank)). Adopted with
 * RRF_K = 10 in the same measurement. BM25 still decides ties the vectors can't see (an exact
 * identifier, a commit hash) and is still the whole answer when Wanda is unreachable — one list
 * fused with itself is unaffected by its weight.
 */
export const DEFAULT_WEIGHTS: Record<"bm25" | "vec", number> = { bm25: 1, vec: 3 };
/** How many chunks each leg (BM25, vector) contributes before fusion. A different 60 from RRF_K. */
export const DEFAULT_DEPTH = 60;
export const DEFAULT_LIMIT = 20;
/** vec0 refuses a larger k. */
const MAX_K = 4096;

/** One chunk as a retrieval leg returns it. */
export interface ChunkHit {
  chunk_id: number;
  kind: HitKind;
  ref_id: number; // the parent session / project / knowledge row
  project_id: number | null;
  section: string;
  bm25?: number; // FTS5's score: negative, lower is better
  distance?: number; // cosine distance from the query, 1 − similarity
}

/** Why a hit ranked: taken from its best chunk. */
export interface Provenance {
  bm25_rank: number | null; // 1-based rank in the keyword list; null if the chunk wasn't in it
  vec_rank: number | null; // 1-based rank in the vector list
  rrf_score: number | null; // the fused score; set only when two lists were fused (hybrid)
  chunk_id: number;
  section: string;
  seq: number; // part number when the section was split for length
  distance: number | null;
  snippet: string; // the matched words in <mark>…</mark>, or the chunk's opening when no word matched
}

interface HitBase {
  id: number;
  slug: string | null;
  title: string;
  date: string | null;
  project_slug: string | null;
  project_name: string | null;
  headline: string | null;
  provenance: Provenance;
}

export type UnifiedHit =
  | (HitBase & { kind: "session"; row: SessionRow })
  | (HitBase & { kind: "project"; row: ProjectRow })
  | (HitBase & { kind: "knowledge"; row: KnowledgeRow });

export interface SearchOpts {
  kinds?: HitKind[]; // default: all three
  project?: string; // a project slug; knowledge docs about no single project drop out
  depth?: number; // chunks per leg before fusion (default 60)
  limit?: number; // parents returned (default 20)
  rrfK?: number; // RRF's k (default RRF_K = 10); the lab and the eval turn this knob
  weights?: Partial<Record<"bm25" | "vec", number>>; // per-list RRF weights (default DEFAULT_WEIGHTS); the eval's --weights
  queryVector?: Float32Array; // a precomputed query embedding (the eval's cache): no embedding call is made
  signal?: AbortSignal; // aborts the query embedding
}

export interface SearchTimings {
  embed_ms?: number;
  bm25_ms?: number;
  vec_ms?: number;
  total_ms: number;
}

export interface SearchResult {
  mode: SearchMode; // what was asked for
  effectiveMode: SearchMode; // what ran: "keyword" when semantic search was unavailable
  hits: UnifiedHit[];
  notice?: string;
  timings: SearchTimings;
}

const NOTICE_NO_INDEX =
  "Semantic search is unavailable on this server (vector index not loaded) — showing keyword results.";
const NOTICE_UNREACHABLE =
  "Semantic search is unavailable right now (embedding service unreachable) — showing keyword results.";
const NOTICE_VEC_FAILED = "Semantic search failed (see the server log) — showing keyword results.";

const ms = (since: number) => Math.round((performance.now() - since) * 10) / 10;

function validK(n: number): number {
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_K) throw new RangeError(`k must be an integer from 1 to ${MAX_K}, got ${n}`);
  return n;
}

interface Filter {
  kinds: HitKind[];
  projectId?: number;
  depth: number;
}

/** Options → SQL-ready filters, or null when the project slug names no project (nothing can match). */
function resolveFilter(opts: SearchOpts): Filter | null {
  const kinds = opts.kinds?.length ? HIT_KINDS.filter((k) => opts.kinds!.includes(k)) : [...HIT_KINDS];
  const depth = validK(opts.depth ?? DEFAULT_DEPTH);
  if (!opts.project) return { kinds, depth };
  const project = getProject(opts.project);
  return project ? { kinds, depth, projectId: project.id } : null;
}

// --- the two legs ------------------------------------------------------------------------------

/**
 * The keyword leg: BM25 over every chunk, with the terms ORed. A chunk needs only one of the
 * words, and ranking favours rare words and the section column (weight 3 against the text's 1).
 * A chunk-level AND would demand every word inside one section, which a question rarely manages.
 */
export function keywordChunkSearch(q: string, opts: SearchOpts = {}): ChunkHit[] {
  const f = resolveFilter(opts);
  if (!f || !f.kinds.length || !ftsTerms(q).length) return [];
  const params: (string | number)[] = [ftsQuery(q, "or"), ...f.kinds];
  let where = `chunks_fts MATCH ? AND c.kind IN (${f.kinds.map(() => "?").join(", ")})`;
  if (f.projectId !== undefined) {
    where += " AND c.project_id = ?";
    params.push(f.projectId);
  }
  return getDb()
    .prepare(
      `SELECT c.id AS chunk_id, c.kind, c.ref_id, c.project_id, c.section,
              bm25(chunks_fts, 1.0, 3.0) AS bm25
       FROM chunks_fts JOIN chunks c ON c.id = chunks_fts.rowid
       WHERE ${where}
       ORDER BY bm25, c.id LIMIT ?`
    )
    .all(...params, f.depth) as ChunkHit[];
}

interface VecRow {
  chunk_id: number;
  ref_id: number;
  project_id: number;
  section: string;
  distance: number;
}

/**
 * The vector leg: the chunks nearest to `queryVec` by cosine distance. `kind` is vec0's
 * partition key, and a partition key can only be matched with `=`, so there is one KNN per
 * requested kind, merged by distance. That gives the same top `depth` as a single KNN over
 * every kind would. `k` goes into the SQL as a validated literal.
 */
export function vectorSearch(
  queryVec: Float32Array,
  opts: SearchOpts & { isCard?: boolean; excludeChunkId?: number } = {}
): ChunkHit[] {
  const f = resolveFilter(opts);
  if (!f) return [];
  const k = validK(f.depth + (opts.excludeChunkId === undefined ? 0 : 1));
  const stmt = getDb().prepare(
    `SELECT chunk_id, ref_id, project_id, section, distance FROM vec_chunks
     WHERE embedding MATCH ? AND k = ${k} AND kind = ?${f.projectId === undefined ? "" : " AND project_id = ?"}${
       opts.isCard ? " AND is_card = 1" : ""
     }
     ORDER BY distance`
  );
  const blob = toBlob(queryVec);
  const hits: ChunkHit[] = [];
  for (const kind of f.kinds) {
    const rows = (f.projectId === undefined ? stmt.all(blob, kind) : stmt.all(blob, kind, f.projectId)) as VecRow[];
    for (const r of rows) {
      if (r.chunk_id === opts.excludeChunkId) continue;
      hits.push({
        chunk_id: r.chunk_id,
        kind,
        ref_id: r.ref_id,
        project_id: r.project_id || null, // vec0 metadata can't be NULL: "no project" is stored as 0
        section: r.section,
        distance: r.distance,
      });
    }
  }
  return hits.sort((a, b) => a.distance! - b.distance! || a.chunk_id - b.chunk_id).slice(0, f.depth);
}

// --- fusion and grouping -----------------------------------------------------------------------

/** A chunk after fusion: its summed score, its 1-based rank in each list that had it, and the merged hit. */
export interface FusedChunk {
  score: number;
  ranks: Record<string, number>; // list name → rank, e.g. { bm25: 3, vec: 1 }
  hit: ChunkHit;
}

/**
 * Reciprocal-rank fusion: score(chunk) = Σ 1/(k + rank) over the lists the chunk appears in.
 * Only positions count, never raw scores, so BM25 (unbounded, lower is better) and cosine
 * distance (0–2) combine without calibrating one against the other. Lists are named ({ bm25,
 * vec }), and the names become the keys of `ranks`. `weights` scales a list's contributions
 * (w/(k + rank)); a list without one weighs 1.
 */
export function rrfFuse(
  lists: Record<string, ChunkHit[]>,
  k = RRF_K,
  weights: Partial<Record<string, number>> = {}
): Map<number, FusedChunk> {
  if (!Number.isFinite(k) || k < 0) throw new RangeError(`RRF k must be a number ≥ 0, got ${k}`);
  const fused = new Map<number, FusedChunk>();
  for (const [name, list] of Object.entries(lists)) {
    const w = weights[name] ?? 1;
    if (!Number.isFinite(w) || w < 0) throw new RangeError(`RRF weight for ${name} must be a number ≥ 0, got ${w}`);
    list.forEach((hit, i) => {
      let f = fused.get(hit.chunk_id);
      if (!f) {
        f = { score: 0, ranks: {}, hit: { ...hit } };
        fused.set(hit.chunk_id, f);
      }
      if (f.ranks[name] !== undefined) return; // a list names each chunk once
      f.ranks[name] = i + 1;
      f.score += w / (k + i + 1);
      f.hit.bm25 ??= hit.bm25;
      f.hit.distance ??= hit.distance;
    });
  }
  return fused;
}

const bestRank = (f: FusedChunk) => Math.min(...Object.values(f.ranks));

/** Higher score first; ties go to the better single rank, then to the lower chunk id, so results are stable. */
function compareFused(a: FusedChunk, b: FusedChunk): number {
  return b.score - a.score || bestRank(a) - bestRank(b) || a.hit.chunk_id - b.hit.chunk_id;
}

/**
 * Chunks → parents. A parent (a session, project or knowledge doc) scores as its best chunk,
 * and that chunk supplies the provenance. Parents are hydrated in score order until `limit` are
 * found. One whose row has gone (ingest ran, embed hasn't yet) is skipped.
 */
export function groupToParents(
  fused: Map<number, FusedChunk>,
  limit: number,
  opts: { terms?: string[]; fused?: boolean } = {}
): UnifiedHit[] {
  const best = new Map<string, FusedChunk>();
  for (const f of fused.values()) {
    const key = `${f.hit.kind}:${f.hit.ref_id}`;
    const cur = best.get(key);
    if (!cur || compareFused(f, cur) < 0) best.set(key, f);
  }
  const hits: UnifiedHit[] = [];
  for (const f of [...best.values()].sort(compareFused)) {
    if (hits.length >= limit) break;
    const hit = hydrate(f, opts.terms ?? [], opts.fused ?? false);
    if (hit) hits.push(hit);
  }
  return hits;
}

function hydrate(f: FusedChunk, terms: string[], fused: boolean): UnifiedHit | null {
  const { hit } = f;
  const chunk = getDb().prepare(`SELECT seq, text FROM chunks WHERE id = ?`).get(hit.chunk_id) as
    | { seq: number; text: string }
    | undefined;
  if (!chunk) return null;
  const body = stripMarkdown(stripHeader(chunk.text));
  const provenance: Provenance = {
    bm25_rank: f.ranks.bm25 ?? null,
    vec_rank: f.ranks.vec ?? null,
    rrf_score: fused ? f.score : null,
    chunk_id: hit.chunk_id,
    section: hit.section,
    seq: chunk.seq,
    distance: hit.distance ?? null,
    snippet: (f.ranks.bm25 !== undefined ? highlightSnippet(body, terms) : null) ?? leadText(body, 200),
  };

  if (hit.kind === "session") {
    const s = getSession(hit.ref_id);
    if (!s) return null;
    return {
      kind: "session",
      id: s.id,
      slug: s.slug,
      title: s.title ?? s.slug ?? "Untitled session",
      date: s.date,
      project_slug: s.project_slug ?? null,
      project_name: s.project_name ?? null,
      headline: s.headline,
      provenance,
      row: s,
    };
  }
  if (hit.kind === "project") {
    const p = getProjectById(hit.ref_id);
    if (!p) return null;
    return {
      kind: "project",
      id: p.id,
      slug: p.slug,
      title: p.name,
      date: p.last_session,
      project_slug: p.slug,
      project_name: p.name,
      headline: p.tagline,
      provenance,
      row: p,
    };
  }
  const k = getKnowledgeById(hit.ref_id);
  if (!k) return null;
  return {
    kind: "knowledge",
    id: k.id,
    slug: k.slug,
    title: k.title,
    date: k.sessions_through,
    project_slug: k.project_slug,
    project_name: k.project_slug ? (getProject(k.project_slug)?.name ?? null) : null,
    headline: null,
    provenance,
    row: k,
  };
}

// --- snippets ----------------------------------------------------------------------------------

// FTS5's default tokenizer (unicode61) makes tokens of runs of letters, digits and private-use
// characters, folds case and strips diacritics. The highlighter does the same, so it marks the
// words BM25 matched (with the query's prefix semantics: "postgres" marks "PostgreSQL").
const TOKEN = /[\p{L}\p{N}\p{Co}]+/gu;
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();

/** Too common to be worth a highlight. BM25 still counts them, at close to zero weight. */
const STOPWORDS = new Set(
  (
    "an and are as at be but by can did do does for from had has have how if in into is it its " +
    "me my no not of on or our over so than that the their them then there these they this to " +
    "was we were what when where which who why will with you your"
  ).split(" ")
);

const SNIPPET_WORDS = 28;

/**
 * FTS5's snippet() returns NULL on a contentless table (chunks_fts is one), so the keyword
 * snippet is built here: the `words`-token window of `text` holding the most distinct query
 * terms, with each match in <mark>…</mark>. Pass plain text (markdown stripped): a mark
 * inserted inside `**bold**` would leave stray asterisks behind. Returns null when no term
 * appears, for instance when BM25 matched only the context header.
 */
export function highlightSnippet(text: string, terms: string[], words = SNIPPET_WORDS): string | null {
  const needles = [...new Set(terms.flatMap((t) => fold(t).match(TOKEN) ?? []))].filter(
    (n) => n.length > 1 && !STOPWORDS.has(n)
  );
  if (!needles.length) return null;
  const tokens = [...text.matchAll(TOKEN)].map((m) => {
    const folded = fold(m[0]);
    return { start: m.index, end: m.index + m[0].length, term: needles.findIndex((n) => folded.startsWith(n)) };
  });
  const matches = tokens.flatMap((t, i) => (t.term >= 0 ? [i] : []));
  if (!matches.length) return null;

  // Slide a window from each match: most distinct terms wins, then most matches, then the earliest.
  let best = { from: matches[0], last: matches[0], distinct: 0, count: 0 };
  for (const from of matches) {
    const inside = matches.filter((i) => i >= from && i < from + words);
    const distinct = new Set(inside.map((i) => tokens[i].term)).size;
    if (distinct > best.distinct || (distinct === best.distinct && inside.length > best.count)) {
      best = { from, last: inside[inside.length - 1], distinct, count: inside.length };
    }
  }
  // Centre the matched span in the window, so the snippet opens with a little context.
  const span = best.last - best.from + 1;
  const start = Math.max(0, Math.min(best.from - Math.floor((words - span) / 2), tokens.length - words));
  const end = Math.min(tokens.length, start + words);

  let out = start > 0 ? "…" : "";
  let pos = start > 0 ? tokens[start].start : 0;
  for (let i = start; i < end; i++) {
    const t = tokens[i];
    const word = text.slice(t.start, t.end);
    out += text.slice(pos, t.start) + (t.term >= 0 ? `<mark>${word}</mark>` : word);
    pos = t.end;
  }
  out += end < tokens.length ? " …" : text.slice(pos);
  return out.replace(/\s+/g, " ").trim();
}

/** Cut `text` to at most `max` characters, at a word boundary where there is one past halfway. */
function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${space > max / 2 ? cut.slice(0, space) : cut}…`;
}

/**
 * `text` as plain text of at most `max` characters, for a reader who needs the passage rather
 * than a highlight (the copilot's search tools). Markdown is stripped. A longer text is cut to
 * the stretch around the query's words (highlightSnippet's window, unmarked), or to its opening
 * when none of them appears, as in a match on meaning alone.
 */
export function excerpt(text: string, q: string, max: number): string {
  const plain = stripMarkdown(text);
  if (plain.length <= max) return plain;
  const window = highlightSnippet(plain, ftsTerms(q), Math.floor(max / 6));
  return window ? clipText(window.replace(/<\/?mark>/g, ""), max) : leadText(plain, max);
}

/** A chunk's body: its text under the context header, as markdown. "" when the chunk is gone. */
export function chunkBody(chunkId: number): string {
  const row = getDb().prepare(`SELECT text FROM chunks WHERE id = ?`).get(chunkId) as { text: string } | undefined;
  return row ? stripHeader(row.text) : "";
}

// --- entry points --------------------------------------------------------------------------------

/**
 * Search in one of three modes:
 * - keyword: the BM25 leg only;
 * - semantic: embed the query, then the vector leg only;
 * - hybrid: both legs, fused with RRF.
 * All three group chunks to parents the same way, so the modes compare like for like.
 */
export async function search(q: string, mode: SearchMode = "hybrid", opts: SearchOpts = {}): Promise<SearchResult> {
  const t0 = performance.now();
  const query = q.trim();
  const limit = Math.max(1, Math.floor(opts.limit ?? DEFAULT_LIMIT));
  const timings: SearchTimings = { total_ms: 0 };
  const done = (effectiveMode: SearchMode, hits: UnifiedHit[], notice?: string): SearchResult => ({
    mode,
    effectiveMode,
    hits,
    ...(notice ? { notice } : {}),
    timings: { ...timings, total_ms: ms(t0) },
  });
  if (!query) return done(mode, []);
  if (opts.project && !getProject(opts.project)) return done(mode, [], `There is no project "${opts.project}".`);
  const terms = ftsTerms(query);

  let notice: string | undefined;
  let pendingVec: Promise<Float32Array> | undefined;
  if (mode !== "keyword") {
    if (!vecAvailable() || !hasVecIndex()) notice = NOTICE_NO_INDEX;
    else if (opts.queryVector) pendingVec = Promise.resolve(opts.queryVector);
    else {
      const te = performance.now();
      pendingVec = embedQuery(query, { signal: opts.signal }).finally(() => {
        timings.embed_ms = ms(te);
      });
    }
  }

  const runBm25 = () => {
    const tb = performance.now();
    const hits = keywordChunkSearch(query, opts);
    timings.bm25_ms = ms(tb);
    return hits;
  };
  // In hybrid mode BM25 runs while the query embedding is in flight.
  let bm25 = mode === "hybrid" || !pendingVec ? runBm25() : undefined;

  let vec: ChunkHit[] | undefined;
  if (pendingVec) {
    try {
      const queryVec = await pendingVec;
      const tv = performance.now();
      vec = vectorSearch(queryVec, opts);
      timings.vec_ms = ms(tv);
    } catch (e) {
      notice = e instanceof EmbedUnavailableError ? NOTICE_UNREACHABLE : NOTICE_VEC_FAILED;
      console.warn(`[search] ${(e as Error).message} — falling back to keyword search`);
    }
  }

  if (!vec) {
    bm25 ??= runBm25();
    return done("keyword", groupToParents(rrfFuse({ bm25 }), limit, { terms }), notice);
  }
  if (mode === "semantic") return done("semantic", groupToParents(rrfFuse({ vec }), limit, { terms }));
  const fused = rrfFuse({ bm25: bm25!, vec }, opts.rrfK ?? RRF_K, opts.weights ?? DEFAULT_WEIGHTS);
  return done("hybrid", groupToParents(fused, limit, { terms, fused: true }));
}

export interface SimilarOpts {
  limit?: number; // default 6
  /** card: the item's card vector (default). centroid: the normalised mean of all its chunk vectors. */
  strategy?: "card" | "centroid";
  /** Only items from the same project (sessions and project-scoped knowledge docs). */
  sameProject?: boolean;
}

function centroid(vectors: Float32Array[]): Float32Array {
  const out = new Float32Array(vectors[0].length);
  for (const v of vectors) for (let i = 0; i < out.length; i++) out[i] += v[i];
  let sum = 0;
  for (const x of out) sum += x * x;
  const norm = Math.sqrt(sum);
  if (norm > 0) for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

/**
 * The items nearest to one session, project or knowledge doc, compared card to card (one point
 * per item, `is_card = 1`) within its own kind. It reads the item's vectors from the DB, so it
 * makes no network call. Returns [] when there is no vector index or the item isn't embedded yet.
 */
export function similarItems(kind: HitKind, id: number, opts: SimilarOpts = {}): UnifiedHit[] {
  if (!vecAvailable() || !hasVecIndex()) return [];
  const limit = Math.max(1, Math.floor(opts.limit ?? 6));
  const db = getDb();
  const chunks = db
    .prepare(`SELECT id, project_id, is_card FROM chunks WHERE kind = ? AND ref_id = ? AND embedded_at IS NOT NULL`)
    .all(kind, id) as { id: number; project_id: number | null; is_card: number }[];
  const card = chunks.find((c) => c.is_card);
  if (!card) return [];

  const readVec = db.prepare(`SELECT embedding FROM vec_chunks WHERE chunk_id = ?`);
  const vectorOf = (chunkId: number) => {
    const r = readVec.get(chunkId) as { embedding: Uint8Array } | undefined;
    return r ? fromBlob(r.embedding) : null;
  };
  const vectors = (opts.strategy === "centroid" ? chunks.map((c) => vectorOf(c.id)) : [vectorOf(card.id)]).filter(
    (v): v is Float32Array => v !== null
  );
  if (!vectors.length) return [];
  const queryVec = vectors.length === 1 ? vectors[0] : centroid(vectors);

  const scope = opts.sameProject && kind !== "project" && card.project_id ? getProjectById(card.project_id)?.slug : undefined;
  const hits = vectorSearch(queryVec, { kinds: [kind], project: scope, depth: limit, isCard: true, excludeChunkId: card.id });
  return groupToParents(rrfFuse({ vec: hits }), limit);
}
