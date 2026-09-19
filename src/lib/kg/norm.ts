/**
 * Name normalisation, canonical keys and quote verification for the knowledge graph. Pure: no
 * DB, no network. `scripts/lab/kg-norm-check.ts` is its test. See docs/lab/06-knowledge-graphs.md.
 */
import { PROJECT_SCOPED, type NodeType } from "./types";

/**
 * The comparable form of an entity name: two surfaces that normalise to the same string are
 * the same entity (exact-key resolution; anything fuzzier is Session 9's job).
 *
 *   NFKC, accents dropped, lowercase → quotes and backticks removed → "x.js" / "x js" → "xjs"
 *   (so Next.js, NextJS and nextjs meet) → a trailing .ts/.tsx/.py removed unless the type is
 *   Component (where the file *is* the name) → anything outside [a-z0-9+#./ -] becomes a space →
 *   whitespace collapsed → a leading "the" / "a" / "an" dropped → trailing dots and hyphens
 *   trimmed.
 */
export function normName(s: string, type?: NodeType): string {
  let t = s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[`'"‘’“”]/g, "")
    .replace(/([a-z0-9])[. ]js\b/g, "$1js");
  if (type !== "Component") t = t.replace(/\.(tsx?|py)\b/g, "");
  t = t
    .replace(/[^a-z0-9+#./ -]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(the|a|an) /, "")
    .replace(/[.\-\s]+$/, "")
    .trim();
  return t;
}

/**
 * The identity a node is stored under (`kg_nodes.canonical_key`, `kg_aliases.alias_key`):
 * `<Type>:<normName>`, or `<Type>:<project slug>/<normName>` for Component, Decision and
 * Problem, whose names only mean something inside one project ("the API", "auth bug").
 */
export function canonicalKey(type: NodeType, name: string, projectSlug?: string | null): string {
  const n = normName(name, type);
  if (PROJECT_SCOPED.includes(type)) {
    if (!projectSlug) throw new Error(`canonicalKey: ${type} "${name}" needs a project slug`);
    return `${type}:${projectSlug.toLowerCase()}/${n}`;
  }
  return `${type}:${n}`;
}

// --- quotes -----------------------------------------------------------------------------------

/**
 * Both sides of a quote check go through this: NFKC, lowercase, typographic quotes and dashes
 * made plain, markdown noise (`` ` * _ # > [ ] ( ) ``) replaced by spaces, whitespace collapsed.
 */
export function normQuoteText(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[`*_#>[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const tokens = (s: string) => s.match(/[a-z0-9+#]+/g) ?? [];

/** Length of the longest common subsequence of two token lists. */
function lcs(a: string[], b: string[]): number {
  let prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return prev[b.length];
}

/** The share of a quote's tokens a verified quote must find, in order, inside one window. */
export const QUOTE_LCS_MIN = 0.8;

/**
 * The best ordered-token match of `quote` anywhere in `text`: the longest common subsequence
 * with any window of `text` about 1.25× the quote's length, over the quote's token count.
 */
export function quoteScore(quote: string, text: string): number {
  const q = tokens(quote);
  const s = tokens(text);
  if (q.length === 0 || s.length === 0) return 0;
  const w = Math.min(s.length, Math.ceil(q.length / QUOTE_LCS_MIN));
  const qset = new Set(q);
  let best = 0;
  for (let start = 0; start + w <= s.length; start++) {
    // a best window can be slid to start on a token the quote uses, except near the end
    if (start > 0 && start + w < s.length && !qset.has(s[start])) continue;
    best = Math.max(best, lcs(q, s.slice(start, start + w)));
    if (best === q.length) break;
  }
  return best / q.length;
}

export interface QuoteCheck {
  ok: boolean;
  /** The field the quote was found in, when the source was given as named fields. */
  field?: string;
  /** 1 for a substring match, else the best ordered-token LCS ratio. */
  score: number;
}

/**
 * Is `quote` really in the source? Both sides are normalised (`normQuoteText`); a substring
 * match passes, and so does an ordered-token LCS ratio ≥ 0.8 inside one window, which forgives
 * a dropped word or markdown the model smoothed away but not a sentence it wrote itself. The
 * source may be one string or named fields (summary, decisions, …); the first field that
 * passes is reported.
 */
export function verifyQuote(
  quote: string,
  source: string | Record<string, string | null | undefined>
): QuoteCheck {
  const q = normQuoteText(quote);
  if (tokens(q).length === 0) return { ok: false, score: 0 };
  const fields = typeof source === "string" ? [["", source] as const] : Object.entries(source);
  let best: QuoteCheck = { ok: false, score: 0 };
  for (const [field, raw] of fields) {
    if (!raw) continue;
    const text = normQuoteText(raw);
    const named = field ? { field } : {};
    if (text.includes(q)) return { ok: true, score: 1, ...named };
    const score = quoteScore(q, text);
    if (score > best.score) best = { ok: score >= QUOTE_LCS_MIN, score, ...named };
  }
  return best.ok ? best : { ok: false, score: best.score };
}
