/**
 * Help corpus loader + BM25 search for the copilot.
 *
 * One source (help_content/*.md) powers both the copilot's search_help tool and
 * (potentially) a Help page. Chunked by `##` section; classic BM25 over an in-memory
 * index built once per process. No embeddings — at documentation scale a hand-rolled
 * BM25 beats the cost and drift of a vector stack.
 */
import fs from "fs";
import path from "path";
import matter from "gray-matter";

export interface HelpChunk {
  doc: string; // doc title
  slug: string;
  section: string; // ## heading (or doc title for the preamble)
  content: string;
}

export interface HelpSearchResult {
  doc: string;
  section: string;
  content: string;
}

const HELP_DIR = path.join(process.cwd(), "help_content");
const RESULT_CAP = 2400; // chars per returned section
const BASICS_CAP = 1800; // chars for the injected primer

// ---- corpus loading -------------------------------------------------------

interface LoadedDoc {
  slug: string;
  title: string;
  order: number;
  inject?: string;
  chunks: HelpChunk[];
  body: string;
}

let corpusCache: LoadedDoc[] | null = null;
let corpusKey = "";

/** Dev only: key the caches on the corpus mtimes so edits to help docs apply without restart. */
function corpusFreshnessKey(): string {
  if (process.env.NODE_ENV === "production") return "prod";
  try {
    return fs
      .readdirSync(HELP_DIR)
      .filter((f) => f.endsWith(".md"))
      .map((f) => `${f}:${fs.statSync(path.join(HELP_DIR, f)).mtimeMs}`)
      .join("|");
  } catch {
    return "no-dir";
  }
}

function splitSections(slug: string, title: string, body: string): HelpChunk[] {
  const chunks: HelpChunk[] = [];
  // Split on `## ` headings, keeping any preamble before the first heading.
  const parts = body.split(/^##\s+/m);
  const preamble = parts.shift()?.trim();
  if (preamble) chunks.push({ doc: title, slug, section: title, content: preamble });
  for (const part of parts) {
    const nl = part.indexOf("\n");
    const heading = (nl === -1 ? part : part.slice(0, nl)).trim();
    const content = (nl === -1 ? "" : part.slice(nl + 1)).trim();
    if (heading) chunks.push({ doc: title, slug, section: heading, content: content || heading });
  }
  return chunks;
}

function loadCorpus(): LoadedDoc[] {
  const key = corpusFreshnessKey();
  if (corpusCache && key === corpusKey) return corpusCache;
  corpusKey = key;
  indexCache = null; // BM25 index derives from the corpus
  let files: string[] = [];
  try {
    files = fs.readdirSync(HELP_DIR).filter((f) => f.endsWith(".md"));
  } catch {
    corpusCache = [];
    return corpusCache;
  }
  const docs: LoadedDoc[] = [];
  for (const file of files) {
    try {
      const raw = fs.readFileSync(path.join(HELP_DIR, file), "utf8");
      const { data, content } = matter(raw);
      const slug: string = data.slug ?? file.replace(/\.md$/, "");
      const title: string = data.title ?? slug;
      docs.push({
        slug,
        title,
        order: typeof data.order === "number" ? data.order : 999,
        inject: data.inject,
        body: content,
        chunks: splitSections(slug, title, content),
      });
    } catch {
      /* skip a malformed doc rather than break the whole corpus */
    }
  }
  docs.sort((a, b) => a.order - b.order);
  corpusCache = docs;
  return corpusCache;
}

// ---- BM25 -----------------------------------------------------------------

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).map((t) =>
    // light suffix stripping so "sessions"/"session" match
    t.replace(/(ing|es|ed|s)$/, "")
  );
}

interface IndexedChunk extends HelpChunk {
  tf: Map<string, number>;
  len: number;
}

interface Bm25Index {
  chunks: IndexedChunk[];
  df: Map<string, number>;
  avgLen: number;
  n: number;
}

let indexCache: Bm25Index | null = null;
const TITLE_WEIGHT = 4; // section + doc titles count several times over body text

function buildIndex(): Bm25Index {
  const corpus = loadCorpus(); // may invalidate indexCache in dev when docs changed
  if (indexCache) return indexCache;
  const chunks: IndexedChunk[] = [];
  const df = new Map<string, number>();
  let totalLen = 0;
  for (const doc of corpus) {
    for (const chunk of doc.chunks) {
      const titleTokens = [...tokenize(chunk.section), ...tokenize(chunk.doc)];
      const bodyTokens = tokenize(chunk.content);
      const tf = new Map<string, number>();
      for (const tok of bodyTokens) tf.set(tok, (tf.get(tok) ?? 0) + 1);
      for (const tok of titleTokens) tf.set(tok, (tf.get(tok) ?? 0) + TITLE_WEIGHT);
      const len = bodyTokens.length + titleTokens.length;
      totalLen += len;
      for (const tok of tf.keys()) df.set(tok, (df.get(tok) ?? 0) + 1);
      chunks.push({ ...chunk, tf, len });
    }
  }
  indexCache = {
    chunks,
    df,
    avgLen: chunks.length ? totalLen / chunks.length : 0,
    n: chunks.length,
  };
  return indexCache;
}

const K1 = 1.5;
const B = 0.75;

/** Top help sections for a query. Returns [] when the corpus is empty. */
export function searchHelp(query: string, limit = 3): HelpSearchResult[] {
  const idx = buildIndex();
  if (!idx.n) return [];
  const qTokens = [...new Set(tokenize(query))];
  if (!qTokens.length) return [];
  const scored = idx.chunks.map((chunk) => {
    let score = 0;
    for (const tok of qTokens) {
      const f = chunk.tf.get(tok);
      if (!f) continue;
      const dfi = idx.df.get(tok) ?? 0;
      const idf = Math.log(1 + (idx.n - dfi + 0.5) / (dfi + 0.5));
      const denom = f + K1 * (1 - B + (B * chunk.len) / (idx.avgLen || 1));
      score += idf * ((f * (K1 + 1)) / denom);
    }
    return { chunk, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => ({
      doc: s.chunk.doc,
      section: s.chunk.section,
      content: s.chunk.content.slice(0, RESULT_CAP),
    }));
}

/** The doc flagged `inject: basics`, rendered verbatim and capped on a paragraph boundary. */
export function getBasicsBlock(): string {
  const corpus = loadCorpus();
  const doc = corpus.find((d) => d.inject === "basics");
  if (!doc) return "";
  const text = doc.body.trim();
  if (text.length <= BASICS_CAP) return text;
  const cut = text.slice(0, BASICS_CAP);
  const lastBreak = cut.lastIndexOf("\n\n");
  return (lastBreak > 0 ? cut.slice(0, lastBreak) : cut).trim();
}
