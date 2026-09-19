/**
 * Entity resolution: the LLM's per-session entities and relations (`kg_raw`, Session 8) become one
 * set of nodes, aliases and evidenced edges, and every merge decision is recorded so it can be
 * inspected and tuned. Pure: no DB and no network. scripts/build-graph.ts reads the rows, injects a
 * cached embedder and writes the result. See docs/lab/07-entity-resolution.md.
 *
 *   1. seeds       the identities LLM names resolve onto: every Project (slug, name, name parts, group,
 *                  knowledge link texts), every TECH_LABEL (the label and the KEYWORD_TECH surfaces
 *                  that spell it) and the config's ExternalSystem seeds
 *   2. types       ban and retype overrides. A Project-typed name that isn't a catalog project becomes an
 *                  ExternalSystem. A name that is a catalog project's slug or name becomes that Project,
 *                  whatever it was typed. A name typed Technology, ExternalSystem or Concept gets one
 *                  type: its seed's, else the majority's
 *   3. keys        canonicalKey → seed alias → compact fold ("NodeIntakePage" = "Node Intake page") →
 *                  tech-map ("PostgreSQL 16" → PostgreSQL; "Playwright" stays itself, linked to its
 *                  category label Testing) → merge overrides → plural fold
 *   4. units       exact-key union-find: each group of keys is a unit with one name and description
 *   5. embeddings  "{type}: {name} — {description}" per unit, the top-10 neighbours inside a type (and a
 *                  project, for Component/Decision/Problem). A pair merges when its cosine reaches
 *                  THRESHOLD[type] and the lexical guard passes, and no cluster grows past 12 units
 *   6. edges       relation endpoints mapped through the aliases, self-loops dropped, one edge per
 *                  (src, rel, dst) with evidence = distinct sessions, and every quote kept as a mention
 */
import { canonicalKey, normName, normQuoteText } from "./norm";
import {
  ENTITY_TYPES,
  PROJECT_SCOPED,
  type EdgeSource,
  type EntityType,
  type LlmRel,
  type NodeType,
  type Rel,
  type StoredExtraction,
} from "./types";

// --- knobs --------------------------------------------------------------------------------------

/** The types the embedding merge works on. Projects never merge by similarity (two "Summit"s are two projects). */
export const MERGE_TYPES = ["Technology", "ExternalSystem", "Component", "Concept", "Problem", "Decision"] as const;
export type MergeType = (typeof MERGE_TYPES)[number];

/**
 * The cosine a pair must reach to merge, per type (env KG_THRESHOLD_<TYPE>, flag --threshold-<type>).
 * Session 9 judged every merge and moved two of the plan's values:
 *   Concept 0.85 → 0.86. Both wrong Concept merges sat below 0.86 ("KV cache profiling" joined
 *     "KV cache pool" at 0.858).
 *   Component 0.86 → 0.88. Component merges are about 87% right at any threshold from 0.86 to 0.90,
 *     because the errors are siblings ("Create Node modal" / "Edit Node modal") that embed close at any
 *     level. 0.88 halves the wrong ones (6 → 3) and gives up 18 right ones, on the view that a wrong
 *     merge is silent while a missed one only leaves a duplicate.
 * The ladder is in docs/lab/07-entity-resolution.md.
 */
export const DEFAULT_THRESHOLDS: Record<MergeType, number> = {
  Technology: 0.92,
  ExternalSystem: 0.88,
  Component: 0.88,
  Concept: 0.86,
  Problem: 0.88,
  Decision: 0.9,
};

/** What gets embedded per unit: the name, "Type: name", or "Type: name — description". */
export type EmbedRecipe = "name" | "name+type" | "full";
export const EMBED_RECIPES: readonly EmbedRecipe[] = ["name", "name+type", "full"];

export interface ResolveParams {
  thresholds: Record<MergeType, number>;
  /** Require shared surface (tokens, containment, a long shared word) and agreeing numbers before a merge. */
  lexicalGuard: boolean;
  /**
   * Never merge two clusters that one session names both of: the model saw both in the same text and
   * listed them apart (ClubStore / PgClubStore, "Services we provide" / "Services we consume").
   */
  cooccurGuard: boolean;
  embedRecipe: EmbedRecipe;
  /** Key Component/Decision/Problem by project ("the API" of one project is not another's). */
  projectScope: boolean;
  /** Map a Technology name onto a TECH_LABEL when it spells the label plus a version or a generic word. */
  techMap: boolean;
  /** Also map a label's *members* onto it (Playwright → Testing, Traefik → Reverse Proxy): tech-map taken literally. */
  techMapMembers: boolean;
  /** Keep embedding candidates apart and join them with SAME_AS edges (weight = cosine) instead of merging. */
  linkNotMerge: boolean;
  /** Off = no embedding step at all (offline). */
  embedMerge: boolean;
  /** Neighbours per unit that become merge candidates. */
  topK: number;
  /** The most units one embedding cluster may hold (a guard against chains of merges). */
  maxClusterUnits: number;
}

export const DEFAULT_PARAMS: ResolveParams = {
  thresholds: { ...DEFAULT_THRESHOLDS },
  lexicalGuard: true,
  cooccurGuard: true,
  embedRecipe: "full",
  projectScope: true,
  techMap: true,
  techMapMembers: false,
  linkNotMerge: false,
  embedMerge: true,
  topK: 10,
  maxClusterUnits: 12,
};

/** Embeds texts, one unit-length vector per text, in order. Injected, so resolution itself never touches the network. */
export type EmbedFn = (texts: string[]) => Promise<Float32Array[]>;

/** Joins the parts of a composite map key; no name or key contains it. */
const SEP = String.fromCharCode(31);

// --- names ----------------------------------------------------------------------------------------

/**
 * normName with the separators squeezed out: "NodeIntakePage" = "Node Intake page", "docker compose" =
 * "docker-compose", "Open WebUI" = "OpenWebUI". A dot between digits stays, so 3.6 is not 36.
 */
export function compactName(s: string, type?: NodeType): string {
  return normName(s, type)
    .replace(/(?<!\d)\.|\.(?!\d)/g, "")
    .replace(/[\s_/-]+/g, "");
}

const STOPWORDS = new Set(["a", "an", "the", "of", "to", "for", "in", "on", "and", "or", "with", "via", "by", "from", "as", "at", "is", "into"]);

/** A name's words for the lexical guard: normName split on anything but letters, digits, + and #, stopwords out. */
export function nameTokens(s: string): string[] {
  return normName(s)
    .split(/[^a-z0-9+#]+/)
    .filter((t) => t && !STOPWORDS.has(t));
}

const numbersIn = (s: string) => new Set(normName(s).match(/\d+(?:\.\d+)*/g) ?? []);
const isSubset = <T>(a: Set<T>, b: Set<T>) => [...a].every((x) => b.has(x));

export type GuardVerdict = "ok" | "lexical" | "numbers";

/** "X-compatible …", "X-style …", "X-like …": names that say they are *not* X. */
const HEDGE_RE = /^(.+?)[\s-](?:compatible|style|like|inspired|clone|flavou?red)\b/;
const hedgedOn = (hedged: string, base: string) => {
  const m = normName(hedged).match(HEDGE_RE);
  return !!m && compactName(m[1]) === compactName(base);
};

/**
 * The lexical guard. Two names may merge only if they share some surface: a token Jaccard ≥ 0.2, or
 * one compact name contains the other (≥ 3 chars), or a shared word of ≥ 5 chars. An "X-compatible"
 * or "X-style" name never joins X ("OpenAI-compatible endpoint" is not OpenAI). Their numbers must
 * also agree, one set inside the other: "Qwen3.8-27B-FP8" may join "qwen3.8-27b", but "Qwen3.6-27B"
 * may not join "Qwen3.8-27B" however close their vectors are.
 */
export function lexicalGuard(a: string, b: string): GuardVerdict {
  if (hedgedOn(a, b) || hedgedOn(b, a)) return "lexical";
  const ta = new Set(nameTokens(a));
  const tb = new Set(nameTokens(b));
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  const union = ta.size + tb.size - shared;
  const jaccard = union ? shared / union : 0;
  const ca = compactName(a);
  const cb = compactName(b);
  const contains = (ca.length >= 3 && cb.includes(ca)) || (cb.length >= 3 && ca.includes(cb));
  const longWord = [...ta].some((t) => t.length >= 5 && tb.has(t));
  if (!(jaccard >= 0.2 || contains || longWord)) return "lexical";
  const na = numbersIn(a);
  const nb = numbersIn(b);
  if (!isSubset(na, nb) && !isSubset(nb, na)) return "numbers";
  return "ok";
}

/**
 * A display name without an `@`: an npm scope or a leading handle loses it (`@dnd-kit` → `dnd-kit`,
 * `@crunch/content` → `crunch/content`), a version pin becomes a space (`xlsx@0.18.5` → `xlsx 0.18.5`)
 * and a lone one is spelled out (`at-sign`). Emails never get this far: the extraction validator drops them.
 */
export function cleanDisplayName(s: string): string {
  return s
    .replace(/(^|[^\w@])@(?=[\w.-])/g, "$1")
    .replace(/(\w)@(?=\d)/g, "$1 ")
    .replace(/@/g, "at-sign")
    .replace(/\s+/g, " ")
    .trim();
}

// --- technology labels ------------------------------------------------------------------------------

/**
 * Does `surface` spell `label` itself (postgres → PostgreSQL, tailwindcss → Tailwind, minio → S3/MinIO),
 * rather than name a member of it (playwright → Testing, traefik → Reverse Proxy, paddleocr → OCR)? One
 * compact form a prefix of the other, or one word set inside the other.
 */
export function isTechVariant(surface: string, label: string): boolean {
  const a = compactName(surface);
  const b = compactName(label);
  if (!a || !b) return false;
  if (a === b || a.startsWith(b) || b.startsWith(a)) return true;
  const ta = new Set(normName(surface).split(/[^a-z0-9+#]+/).filter(Boolean));
  const tb = new Set(normName(label).split(/[^a-z0-9+#]+/).filter(Boolean));
  return isSubset(ta, tb) || isSubset(tb, ta);
}

/** Words that don't change which technology a name is: versions, image tags and generic nouns. */
const TECH_NOISE = new Set([
  "x", "lts", "latest", "stable", "alpine", "slim", "js", "ui", "app", "api", "cli", "sdk", "lib", "library",
  "framework", "runtime", "server", "service", "client", "db", "database", "engine", "image", "container",
  "containers", "cluster", "instance", "version",
]);
const isNoiseToken = (t: string) => TECH_NOISE.has(t) || /^v?\d+(?:\.(?:\d+|x))*[a-z]?$/.test(t);
const LIST_RE = /[,;&+/|]|\band\b|\bor\b/i;

export type TechMapKind = "variant" | "member" | "list" | "none";

/**
 * What KEYWORD_TECH says about a Technology name. One label, spelled as the label plus nothing but
 * noise ("PostgreSQL 16", "node:24-alpine", "shadcn/ui"): `variant`, an alias of the label. One or more
 * labels otherwise: `member`, its own node linked to the labels (a category such as Testing, or a
 * library of React). Two or more labels in a list-shaped name ("React + TypeScript"): `list`, dropped.
 */
export function techMap(
  name: string,
  keywordTech: readonly (readonly [RegExp, string])[]
): { kind: TechMapKind; labels: string[] } {
  const hits = new Map<string, string>(); // label → the text its regex matched
  for (const [re, label] of keywordTech) {
    if (hits.has(label)) continue;
    const m = re.exec(name); // tech.ts regexes aren't global, so exec keeps no state
    if (m) hits.set(label, m[0]);
  }
  const labels = [...hits.keys()].sort();
  if (labels.length === 0) return { kind: "none", labels };
  if (labels.length > 1) return { kind: LIST_RE.test(name) ? "list" : "member", labels };
  const match = hits.get(labels[0])!;
  const residual = normName(name.replace(match, " "))
    .split(/[^a-z0-9.+#]+/)
    .filter(Boolean);
  return { kind: isTechVariant(match, labels[0]) && residual.every(isNoiseToken) ? "variant" : "member", labels };
}

/**
 * The literal strings a KEYWORD_TECH regex matches, as far as they can be listed: `\b` dropped,
 * `\.` a dot, `.` a space, `x?` and `(a|b)?` both ways, `(a|b)` each way. `/\bnext\.?js\b/`
 * gives "next.js" and "nextjs"; `/\bargo ?cd\b/` gives "argo cd" and "argocd".
 */
export function regexSurfaces(re: RegExp): string[] {
  const src = re.source;
  let i = 0;
  const product = (a: string[], b: string[]) => a.flatMap((x) => b.map((y) => x + y)).slice(0, 32);

  function alternation(): string[] {
    const out: string[] = [];
    for (;;) {
      out.push(...sequence());
      if (src[i] === "|") {
        i++;
        continue;
      }
      return out;
    }
  }

  function sequence(): string[] {
    let acc = [""];
    while (i < src.length && src[i] !== "|" && src[i] !== ")") {
      let item: string[];
      const c = src[i];
      if (c === "\\") {
        const e = src[i + 1];
        i += 2;
        item = e === "b" ? [""] : e === "s" ? [" "] : [e];
      } else if (c === "(") {
        i++;
        if (src.startsWith("?:", i)) i += 2;
        item = alternation();
        i++; // ')'
      } else if (c === ".") {
        i++;
        item = [" "];
      } else {
        i++;
        item = [c];
      }
      if (src[i] === "?") {
        i++;
        item = [...item, ""];
      }
      acc = product(acc, item);
    }
    return acc;
  }

  return [...new Set(alternation().map((s) => s.replace(/\s+/g, " ").trim()))].filter((s) => s.length >= 2);
}

// --- seeds ----------------------------------------------------------------------------------------

/** An identity LLM names can resolve onto. */
export interface SeedNode {
  key: string;
  type: EntityType;
  name: string;
  description: string | null;
  projectId: number | null;
}

/** A surface that resolves to a seed. Lower tier wins a contested key; a tie between two nodes drops it. */
export interface AliasCandidate {
  key: string;
  nodeKey: string;
  surface: string;
  tier: number;
  n: number;
}
export type SeedAlias = AliasCandidate;

/** Alias tiers, strongest first (per type: projects and technologies never compete for a key). */
export const TIER = { slug: 0, name: 1, namePart: 2, group: 3, link: 4, label: 0, keyword: 1, seed: 0 } as const;

/**
 * Shorter names a project goes by, read off its catalog name: the head before " — ", " - ", ": ",
 * " / " or " (" ("Capacity Crunch" of "Capacity Crunch - playable walkthrough demo"), a one-word tail
 * after a dash or slash ("FasterPPT" of "pptx-harness — FasterPPT"), a one- or two-word parenthetical
 * ("pdfmd", "pokeriment" of "(codename: pokeriment)") and the name without a trailing version.
 */
export function projectNameParts(name: string): string[] {
  const clean = name.replace(/\s+/g, " ").trim();
  const out = new Set<string>();
  const unversioned = clean.replace(/\s+v?\d+(?:\.\d+)+$/i, "").trim();
  if (unversioned !== clean) out.add(unversioned);
  const sep = clean.match(/\s[—–-]\s|:\s|\s\/\s|\s\(/);
  if (sep && sep.index !== undefined) {
    out.add(clean.slice(0, sep.index).trim());
    if (!sep[0].includes("(") && !sep[0].includes(":")) {
      const tail = clean
        .slice(sep.index + sep[0].length)
        .replace(/\s*\(.*$/, "")
        .trim();
      if (tail && !/\s/.test(tail)) out.add(tail);
    }
  }
  for (const m of clean.matchAll(/\(([^)]*)\)/g)) {
    const inner = m[1].replace(/^\s*(?:codename:|formerly)\s*/i, "").trim();
    if (inner && inner.split(/\s+/).length <= 2 && !/[+,&]/.test(inner)) out.add(inner);
  }
  return [...out].filter((p) => p.length >= 3 && normName(p) !== normName(clean));
}

/** A project's alias candidates: slug, name, name parts, group, and the link texts knowledge docs use for it. */
export function projectAliasCandidates(
  p: { slug: string; name: string; groupSlug: string | null },
  nodeKey: string,
  linkTexts: ReadonlyMap<string, number> = new Map()
): AliasCandidate[] {
  const c = (surface: string, tier: number, n = 1): AliasCandidate => ({
    key: canonicalKey("Project", surface),
    nodeKey,
    surface,
    tier,
    n,
  });
  const out = [c(p.slug, TIER.slug), c(p.name, TIER.name), ...projectNameParts(p.name).map((s) => c(s, TIER.namePart))];
  if (p.groupSlug) out.push(c(p.groupSlug, TIER.group));
  for (const [text, n] of [...linkTexts].sort((a, b) => a[0].localeCompare(b[0]))) out.push(c(text, TIER.link, n));
  return out.filter((a) => !a.key.endsWith(":")); // normalised to nothing (an emoji, say)
}

/**
 * A tech label's alias candidates: the label, and each KEYWORD_TECH surface that spells it
 * (`isTechVariant`). A surface that names a member of the label (playwright for Testing) is not an
 * alias: it becomes its own node when an LLM names it.
 */
export function techAliasCandidates(label: string, nodeKey: string, keywordSurfaces: readonly string[]): AliasCandidate[] {
  const out: AliasCandidate[] = [{ key: canonicalKey("Technology", label), nodeKey, surface: label, tier: TIER.label, n: 1 }];
  for (const s of keywordSurfaces) {
    if (isTechVariant(s, label)) out.push({ key: canonicalKey("Technology", s), nodeKey, surface: s, tier: TIER.keyword, n: 1 });
  }
  return out.filter((a) => !a.key.endsWith(":"));
}

/** The winning alias per key: the lowest tier; two nodes tied at that tier drop the key (reported). */
export function pickAliases(cands: readonly AliasCandidate[]): {
  aliases: Map<string, SeedAlias>;
  ambiguous: { key: string; nodeKeys: string[] }[];
} {
  const byKey = new Map<string, AliasCandidate[]>();
  for (const c of cands) byKey.set(c.key, [...(byKey.get(c.key) ?? []), c]);
  const aliases = new Map<string, SeedAlias>();
  const ambiguous: { key: string; nodeKeys: string[] }[] = [];
  for (const [key, list] of [...byKey].sort((a, b) => a[0].localeCompare(b[0]))) {
    const top = Math.min(...list.map((c) => c.tier));
    const winners = list.filter((c) => c.tier === top);
    const nodeKeys = [...new Set(winners.map((c) => c.nodeKey))];
    if (nodeKeys.length > 1) {
      ambiguous.push({ key, nodeKeys });
      continue;
    }
    const n = list.filter((c) => c.nodeKey === nodeKeys[0]).reduce((sum, c) => sum + c.n, 0);
    aliases.set(key, { key, nodeKey: nodeKeys[0], surface: winners[0].surface, tier: top, n });
  }
  return { aliases, ambiguous };
}

// --- input and output -----------------------------------------------------------------------------

export interface ProjectRef {
  id: number;
  slug: string;
  name: string;
  sessionCount: number;
}

export interface SessionExtraction {
  sessionId: number;
  projectId: number;
  date: string | null;
  extraction: StoredExtraction;
}

/** config/kg-overrides.json, the parts resolution reads. References are "Type:name" (or "Type:slug/name" for a project-scoped type). */
export interface ResolveOverrides {
  /** [from, to]: `from` joins `to`'s node, even across types. */
  merge: string[][];
  /**
   * A reference that stays its own node through every heuristic merge (compact fold, tech-map, plural
   * fold, embeddings), or a group whose members an embedding merge never joins.
   */
  split: (string | string[])[];
  /** "name" or "Type:name" → the type it should have. */
  retype: Record<string, string>;
  /** "name" or "Type:name": dropped, with every relation that touches it. */
  ban: string[];
}

export interface ResolveInput {
  seeds: SeedNode[];
  /** The winning seed aliases (`pickAliases`), by alias key. */
  aliases: ReadonlyMap<string, SeedAlias>;
  projects: ProjectRef[];
  sessions: SessionExtraction[];
  overrides: ResolveOverrides;
  keywordTech: readonly (readonly [RegExp, string])[];
}

export interface ResolvedNode {
  key: string;
  type: EntityType;
  name: string;
  description: string | null;
  projectId: number | null;
  /** A seed identity (the deterministic layer builds it, or naming it materialised it). */
  seed: boolean;
  /** Sessions whose extraction names it, sorted. */
  sessions: number[];
  /** Entity occurrences across those sessions. */
  mentions: number;
  firstSeen: string | null;
  lastSeen: string | null;
  /** Exact-key groups (units) merged into it. */
  units: number;
}

export interface ResolvedAlias {
  key: string;
  nodeKey: string;
  surface: string;
  /** 'seed' (an existing seed alias seen again) | 'exact' | 'compact' | 'tech-map' | 'retype' | 'override' | 'plural' | 'embed:<cos>' */
  how: string;
  n: number;
}

export interface EdgeMention {
  sessionId: number;
  quote: string;
  field: string;
}

export interface ResolvedEdge {
  src: string;
  dst: string;
  rel: Rel;
  source: EdgeSource;
  weight: number;
  /** Distinct evidencing sessions, sorted. */
  sessions: number[];
  mentions: EdgeMention[];
  firstSeen: string | null;
  lastSeen: string | null;
}

export interface UnitSummary {
  key: string;
  name: string;
  description: string;
  occurrences: number;
  projectId: number | null;
  seed: boolean;
}

export type PairOutcome = "merged" | "linked" | "below" | "lexical" | "numbers" | "cooccur" | "size" | "seeds" | "split" | "same";

/** One candidate pair of the embedding step and what was decided. */
export interface PairDecision {
  type: MergeType;
  a: UnitSummary;
  b: UnitSummary;
  cos: number;
  threshold: number;
  outcome: PairOutcome;
  /** Sessions whose extraction names both units. */
  shared: number;
  /** For a merge: the unit that joined (its key becomes an 'embed:<cos>' alias) and the one it joined. */
  absorbed?: string;
  into?: string;
}

export interface Counted {
  name: string;
  n: number;
}

export interface ResolveReport {
  sessions: number;
  occurrences: number;
  relations: number;
  banned: number;
  /** Project-typed names that aren't catalog projects, now ExternalSystems. */
  unknownProjects: Counted[];
  /** Names typed something else that are a catalog project's slug or name. */
  toProject: (Counted & { from: EntityType; project: string })[];
  /** Names the LLM typed several ways across Technology / ExternalSystem / Concept, given one type. */
  consensus: (Counted & { from: EntityType; to: EntityType })[];
  retypeOverrides: number;
  techVariants: (Counted & { label: string })[];
  techMembers: (Counted & { labels: string[] })[];
  techLists: (Counted & { labels: string[] })[];
  compactFolds: (Counted & { into: string })[];
  pluralFolds: (Counted & { into: string })[];
  overrides: { applied: number; missing: string[] };
  /** Units per type after the exact steps, and nodes per type at the end. */
  units: Record<string, number>;
  nodes: Record<string, number>;
  /** New Technology nodes (not a label): candidates for KEYWORD_TECH. */
  newTech: Counted[];
  embed: {
    texts: number;
    byType: Record<string, { units: number; pairs: number; outcomes: Partial<Record<PairOutcome, number>> }>;
  };
  pairs: PairDecision[];
  relationsDropped: { endpoint: number; selfLoopExact: number; selfLoopEmbed: number };
  /** Relations whose two ends an embedding merge made one node: the loudest over-merge signal. */
  selfLoops: { src: string; rel: string; dst: string; node: string; sessionId: number }[];
  edges: { llm: number; relationsKept: number; mentions: number; sessionMentions: number; techLinks: number; sameAs: number };
}

export interface Resolution {
  nodes: ResolvedNode[];
  aliases: ResolvedAlias[];
  edges: ResolvedEdge[];
  /** One row per (node, session) where the session's extraction names the node. */
  nodeMentions: { nodeKey: string; sessionId: number }[];
  report: ResolveReport;
}

// --- helpers --------------------------------------------------------------------------------------

class UnionFind {
  private parent = new Map<string, string>();
  add(k: string): void {
    if (!this.parent.has(k)) this.parent.set(k, k);
  }
  has(k: string): boolean {
    return this.parent.has(k);
  }
  find(k: string): string {
    this.add(k);
    let r = k;
    while (this.parent.get(r) !== r) r = this.parent.get(r)!;
    let c = k;
    while (c !== r) {
      const next = this.parent.get(c)!;
      this.parent.set(c, r);
      c = next;
    }
    return r;
  }
  /** Joins b's set to a's. */
  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }
  keys(): string[] {
    return [...this.parent.keys()];
  }
}

const typeOfKey = (key: string) => key.slice(0, key.indexOf(":")) as EntityType;
const bump = <K>(m: Map<K, number>, k: K, by = 1) => m.set(k, (m.get(k) ?? 0) + by);
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
};
const byCount = <T extends { n: number; name: string }>(a: T, b: T) => b.n - a.n || a.name.localeCompare(b.name);
const tally = (m: Map<string, number>) =>
  Object.fromEntries([...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
const minMax = (dates: (string | null)[]) => {
  const ds = dates.filter((d): d is string => !!d).sort();
  return { first: ds[0] ?? null, last: ds[ds.length - 1] ?? null };
};
/** The most frequent string; ties go to the shorter, then the alphabetically first. */
function mostFrequent(counts: Map<string, number>): string {
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]))[0][0];
}

/**
 * A node's display name: the spelling most used, counted across its casings and separators first
 * ("matching v2 review page" ×1 + "Matching v2 review page" ×1 outvote "frontend review page" ×1),
 * then its most frequent exact form.
 */
function displayName(counts: Map<string, number>): string {
  const groups = new Map<string, Map<string, number>>();
  for (const [surface, n] of counts) {
    const k = compactName(surface);
    groups.set(k, (groups.get(k) ?? new Map<string, number>()).set(surface, n));
  }
  const ranked = [...groups.values()].map((g) => ({ n: [...g.values()].reduce((a, b) => a + b, 0), name: mostFrequent(g) }));
  return ranked.sort((a, b) => b.n - a.n || a.name.length - b.name.length || a.name.localeCompare(b.name))[0].name;
}

const GLOBAL_TYPES: readonly EntityType[] = ["Technology", "ExternalSystem", "Concept"];
const isMergeType = (t: EntityType): t is MergeType => (MERGE_TYPES as readonly string[]).includes(t);

// --- resolution -----------------------------------------------------------------------------------

interface Occ {
  sessionId: number;
  projectId: number;
  slug: string;
  date: string | null;
  surface: string;
  llmType: EntityType;
  type: EntityType;
  description: string;
  /** Retyped by an override: no rule changes its type again. */
  pinned: boolean;
  /** The Project node chosen for it in step 2, when it is (or became) a Project. */
  project?: string;
  key: string;
  dropped?: "ban" | "list";
  memberOf?: string[];
}

interface RelOcc {
  sessionId: number;
  date: string | null;
  src: number; // occurrence indexes
  dst: number;
  rel: LlmRel;
  quote: string;
  field: string;
}

interface Unit {
  index: number;
  rep: string; // the key the unit is known by
  keys: string[];
  occs: number[];
  type: EntityType;
  projectId: number | null;
  seed: SeedNode | undefined;
  preferred: boolean; // a merge override's target
  name: string;
  description: string;
}

/** Everything the steps share. */
interface Ctx {
  input: ResolveInput;
  params: ResolveParams;
  occs: Occ[];
  rels: RelOcc[];
  /** Relations each occurrence is an end of. */
  relCount: number[];
  projectKey: Map<number, string>;
  seeds: SeedIndex;
  report: ResolveReport;
}

export async function resolveGraph(
  input: ResolveInput,
  params: ResolveParams = DEFAULT_PARAMS,
  embed?: EmbedFn
): Promise<Resolution> {
  const report: ResolveReport = {
    sessions: input.sessions.length,
    occurrences: 0,
    relations: 0,
    banned: 0,
    unknownProjects: [],
    toProject: [],
    consensus: [],
    retypeOverrides: 0,
    techVariants: [],
    techMembers: [],
    techLists: [],
    compactFolds: [],
    pluralFolds: [],
    overrides: { applied: 0, missing: [] },
    units: {},
    nodes: {},
    newTech: [],
    embed: { texts: 0, byType: {} },
    pairs: [],
    relationsDropped: { endpoint: 0, selfLoopExact: 0, selfLoopEmbed: 0 },
    selfLoops: [],
    edges: { llm: 0, relationsKept: 0, mentions: 0, sessionMentions: 0, techLinks: 0, sameAs: 0 },
  };
  const ctx: Ctx = {
    input,
    params,
    occs: [],
    rels: [],
    relCount: [],
    projectKey: new Map(input.projects.map((p) => [p.id, canonicalKey("Project", p.slug)])),
    seeds: seedIndex(input),
    report,
  };
  readOccurrences(ctx);
  resolveTypes(ctx);
  const exact = exactKeys(ctx);
  const units = buildUnits(ctx, exact);
  const clusters = await embeddingMerge(ctx, units, embed);
  return assemble(ctx, exact, units, clusters);
}

// 0. every entity and relation of every session, in session order
function readOccurrences(ctx: Ctx): void {
  const slugOf = new Map(ctx.input.projects.map((p) => [p.id, p.slug]));
  for (const s of [...ctx.input.sessions].sort((a, b) => a.sessionId - b.sessionId)) {
    const byName = new Map<string, number>();
    for (const e of s.extraction.entities) {
      byName.set(normName(e.name), ctx.occs.length);
      ctx.occs.push({
        sessionId: s.sessionId,
        projectId: s.projectId,
        slug: slugOf.get(s.projectId) ?? String(s.projectId),
        date: s.date,
        surface: e.name,
        llmType: e.type,
        type: e.type,
        description: e.description ?? "",
        pinned: false,
        key: "",
      });
    }
    for (const r of s.extraction.relations) {
      const src = byName.get(normName(r.src));
      const dst = byName.get(normName(r.dst));
      if (src === undefined || dst === undefined) {
        ctx.report.relationsDropped.endpoint++;
        continue;
      }
      ctx.rels.push({ sessionId: s.sessionId, date: s.date, src, dst, rel: r.rel, quote: r.quote, field: r.field });
    }
  }
  ctx.relCount = ctx.occs.map(() => 0);
  for (const r of ctx.rels) {
    ctx.relCount[r.src]++;
    ctx.relCount[r.dst]++;
  }
  ctx.report.occurrences = ctx.occs.length;
  ctx.report.relations = ctx.rels.length + ctx.report.relationsDropped.endpoint;
}

/** Does "name" or "Type:name" name this entity? */
function matchesRef(ref: string, name: string, type: EntityType): boolean {
  const m = ref.match(/^([A-Za-z]+):(.+)$/);
  if (m && (ENTITY_TYPES as readonly string[]).includes(m[1])) return m[1] === type && normName(m[2]) === normName(name);
  return normName(ref) === normName(name);
}

/** The key a "Type:name" / "Type:slug/name" reference stands for. */
function refKey(ref: string): string | undefined {
  const m = ref.match(/^([A-Za-z]+):(.+)$/);
  if (!m || !(ENTITY_TYPES as readonly string[]).includes(m[1])) return undefined;
  const type = m[1] as EntityType;
  if (PROJECT_SCOPED.includes(type)) {
    const slash = m[2].indexOf("/");
    if (slash < 1) return undefined;
    return canonicalKey(type, m[2].slice(slash + 1), m[2].slice(0, slash));
  }
  return canonicalKey(type, m[2]);
}

interface SeedIndex {
  /** The seed a name of this type resolves to: its exact alias key, else a compact form only one node claims. */
  lookup(type: EntityType, surface: string): { nodeKey: string; how: "seed" | "compact" } | undefined;
}

function seedIndex(input: ResolveInput): SeedIndex {
  const compact = new Map<string, string | null>(); // "Type:compact" → node key (null: two nodes claim it)
  for (const a of input.aliases.values()) {
    const type = typeOfKey(a.key);
    const ck = `${type}:${compactName(a.surface, type)}`;
    const prev = compact.get(ck);
    compact.set(ck, prev === undefined || prev === a.nodeKey ? a.nodeKey : null);
  }
  return {
    lookup(type, surface) {
      if (PROJECT_SCOPED.includes(type)) return undefined; // scoped types have no seeds
      const exact = input.aliases.get(canonicalKey(type, surface));
      if (exact) return { nodeKey: exact.nodeKey, how: "seed" };
      const c = compact.get(`${type}:${compactName(surface, type)}`);
      return c ? { nodeKey: c, how: "compact" } : undefined;
    },
  };
}

// 2. types: ban, retype, catalog projects, one type per name
function resolveTypes(ctx: Ctx): void {
  const { input, occs, report, seeds } = ctx;
  const { ban, retype } = input.overrides;
  // a name in a session that is its own project's slug or name means that project, even when another
  // project shares the name (three are called "CLAUDE.md") or a slug says otherwise ("Astrolabe" is
  // astrolabe-demo's name and the empty astrolabe's slug): the validator's rule. A name part
  // ("Pluto" of "Pluto — Tech Stack Vote") only counts when no seed alias claims the name.
  const ownFull = new Map(input.projects.map((p) => [p.id, new Set([p.slug, p.name].map((s) => compactName(s)))]));
  const ownParts = new Map(input.projects.map((p) => [p.id, new Set(projectNameParts(p.name).map((s) => compactName(s)))]));
  // what any other name may mean by a project: a winning alias of its own project up to name parts,
  // or another project's slug or full name (tiers 0–1) when that project has sessions
  const sessionsOf = new Map(input.projects.map((p) => [ctx.projectKey.get(p.id)!, p.sessionCount]));
  const ownAliases = new Map<string, Set<string>>(); // project key → compact surfaces
  const strong = new Map<string, string | null>();
  for (const a of input.aliases.values()) {
    if (typeOfKey(a.key) !== "Project") continue;
    const ck = compactName(a.surface);
    if (a.tier <= TIER.namePart) ownAliases.set(a.nodeKey, (ownAliases.get(a.nodeKey) ?? new Set()).add(ck));
    if (a.tier > TIER.name || !sessionsOf.get(a.nodeKey)) continue;
    const prev = strong.get(ck);
    strong.set(ck, prev === undefined || prev === a.nodeKey ? a.nodeKey : null);
  }
  // a Project-typed name a merge override sends to a seed stays a Project for the override to place
  const overridden = new Set(
    input.overrides.merge
      .filter(([, to]) => {
        const tk = to ? refKey(to) : undefined;
        return !!tk && input.aliases.has(tk);
      })
      .map(([from]) => (from ? refKey(from) : undefined))
      .filter((k): k is string => !!k)
  );

  const unknown = new Map<string, number>();
  const toProject = new Map<string, { from: EntityType; project: string; n: number }>();
  for (const o of occs) {
    if (ban.some((b) => matchesRef(b, o.surface, o.type))) {
      o.dropped = "ban";
      report.banned++;
      continue;
    }
    const rt = Object.entries(retype).find(([ref]) => matchesRef(ref, o.surface, o.type));
    if (rt && (ENTITY_TYPES as readonly string[]).includes(rt[1])) {
      o.type = rt[1] as EntityType;
      o.pinned = true;
      report.retypeOverrides++;
    }
    if (o.type === "Decision" || o.type === "Problem") continue;
    const own = ctx.projectKey.get(o.projectId)!;
    const c = compactName(o.surface);
    const isOwn = ownFull.get(o.projectId)?.has(c);
    if (o.type === "Project") {
      const seed = seeds.lookup("Project", o.surface);
      if (isOwn) o.project = own;
      else if (seed) o.project = seed.nodeKey;
      else if (ownParts.get(o.projectId)?.has(c)) o.project = own;
      else if (!overridden.has(canonicalKey("Project", o.surface))) {
        o.type = "ExternalSystem";
        bump(unknown, o.surface);
      }
      continue;
    }
    if (o.pinned || seeds.lookup(o.type, o.surface)) continue; // a seed of its own type wins (wanda-gpu-2 stays an ExternalSystem)
    const target = isOwn || ownAliases.get(own)?.has(c) ? own : strong.get(c);
    if (!target) continue;
    const k = `${o.type}${SEP}${o.surface}`;
    const prev = toProject.get(k);
    toProject.set(k, { from: o.type, project: target, n: (prev?.n ?? 0) + 1 });
    o.type = "Project";
    o.project = target;
  }
  report.unknownProjects = [...unknown].map(([name, n]) => ({ name, n })).sort(byCount);
  report.toProject = [...toProject].map(([k, v]) => ({ name: k.split(SEP)[1], ...v })).sort(byCount);

  // one type per name across Technology / ExternalSystem / Concept: a seed's type, else the majority
  const groups = new Map<string, number[]>();
  occs.forEach((o, i) => {
    if (!o.dropped && !o.pinned && GLOBAL_TYPES.includes(o.type)) push(groups, compactName(o.surface), i);
  });
  const moved = new Map<string, { from: EntityType; to: EntityType; n: number }>();
  for (const idx of groups.values()) {
    const votes = new Map<EntityType, number>();
    for (const i of idx) bump(votes, occs[i].type);
    if (votes.size < 2) continue;
    const seeded = [...votes.keys()].filter((t) => idx.some((i) => occs[i].type === t && seeds.lookup(t, occs[i].surface)));
    const winner = (seeded.length ? seeded : [...votes.keys()]).sort(
      (a, b) => votes.get(b)! - votes.get(a)! || GLOBAL_TYPES.indexOf(a) - GLOBAL_TYPES.indexOf(b)
    )[0];
    for (const i of idx) {
      const o = occs[i];
      if (o.type === winner) continue;
      const k = `${o.type}${SEP}${winner}${SEP}${o.surface}`;
      const prev = moved.get(k);
      moved.set(k, { from: o.type, to: winner, n: (prev?.n ?? 0) + 1 });
      o.type = winner;
    }
  }
  report.consensus = [...moved].map(([k, v]) => ({ name: k.split(SEP)[2], ...v })).sort(byCount);
}

interface Exact {
  uf: UnionFind;
  /** How each key joined its unit (absent for a unit's own key). */
  how: Map<string, string>;
  /** Keys under the type the LLM gave, for names whose type changed: original key → resolved key. */
  retyped: Map<string, string>;
  /** Occurrences per key, and the surfaces seen. */
  keyCount: Map<string, number>;
  surfaces: Map<string, Map<string, number>>;
  preferred: Set<string>;
}

/** canonicalKey, or `Type:name` for a scoped type when project scope is off. */
function keyFor(type: EntityType, name: string, o: Occ, params: ResolveParams): string {
  if (!PROJECT_SCOPED.includes(type)) return canonicalKey(type, name);
  return params.projectScope ? canonicalKey(type, name, o.slug) : `${type}:${normName(name, type)}`;
}

/** The compact form of a key: its type and scope, then the compact name. */
function compactKeyOf(key: string, surface: string): string {
  const type = typeOfKey(key);
  const rest = key.slice(type.length + 1);
  const slash = PROJECT_SCOPED.includes(type) ? rest.indexOf("/") : -1;
  return `${type}:${slash >= 0 ? rest.slice(0, slash + 1) : ""}${compactName(surface, type)}`;
}

// 3. keys: seed aliases, compact fold, tech-map, merge overrides, plural fold
function exactKeys(ctx: Ctx): Exact {
  const { input, params, occs, report, seeds } = ctx;
  const labelKey = new Map(input.seeds.filter((s) => s.type === "Technology").map((s) => [s.name, s.key]));
  const x: Exact = {
    uf: new UnionFind(),
    how: new Map(),
    retyped: new Map(),
    keyCount: new Map(),
    surfaces: new Map(),
    preferred: new Set(),
  };
  const join = (key: string, into: string, how: string) => {
    x.uf.union(into, key);
    if (key !== into && !x.how.has(key)) x.how.set(key, how);
  };
  const variants = new Map<string, number>();
  const members = new Map<string, { labels: string[]; n: number }>();
  const lists = new Map<string, { labels: string[]; n: number }>();
  // a key split on its own stays itself through every heuristic: compact fold, tech-map, plural fold, embeddings
  const alone = new Set(
    input.overrides.split.filter((e): e is string => typeof e === "string").map((r) => refKey(r)).filter((k): k is string => !!k)
  );

  for (const o of occs) {
    if (o.dropped) continue;
    const exactKey = keyFor(o.type, o.surface, o, params);
    let seed = o.type === "Project" ? undefined : seeds.lookup(o.type, o.surface);
    if (seed?.how === "compact" && alone.has(exactKey)) seed = undefined;
    let tm: ReturnType<typeof techMap> | undefined;
    if (!seed && o.type === "Technology" && params.techMap && !alone.has(exactKey)) {
      tm = techMap(o.surface, input.keywordTech);
      if (tm.kind === "list") {
        o.dropped = "list";
        const prev = lists.get(o.surface);
        lists.set(o.surface, { labels: tm.labels, n: (prev?.n ?? 0) + 1 });
        continue;
      }
    }
    let key = exactKey;
    // a project is counted on its own key unless the name is one of its aliases: "Astrolabe" in
    // astrolabe-demo's sessions is the empty astrolabe's slug, and "CLAUDE.md" names three projects
    if (o.project && input.aliases.get(key)?.nodeKey !== o.project) key = o.project;
    o.key = key;
    x.uf.add(key);
    bump(x.keyCount, key);
    const sf = x.surfaces.get(key) ?? new Map<string, number>();
    bump(sf, o.surface);
    x.surfaces.set(key, sf);
    if (o.type !== o.llmType) {
      const orig = keyFor(o.llmType, o.surface, o, params);
      if (!x.retyped.has(orig)) x.retyped.set(orig, key);
    }

    if (o.type === "Project") {
      // step 2 chose the project (a seed alias, the session's own project); else a merge override places it
      if (o.project && key !== o.project) join(key, o.project, input.aliases.has(key) ? "seed" : "compact");
      continue;
    }
    if (seed) {
      join(key, seed.nodeKey, seed.how);
      continue;
    }
    if (!tm) continue;
    if (tm.kind === "variant" || (tm.kind === "member" && params.techMapMembers && tm.labels.length === 1)) {
      const into = labelKey.get(tm.labels[0]);
      if (into) {
        join(key, into, "tech-map");
        bump(variants, `${o.surface}${SEP}${tm.labels[0]}`);
        continue;
      }
    }
    if (tm.kind === "member") {
      o.memberOf = tm.labels;
      const prev = members.get(o.surface);
      members.set(o.surface, { labels: tm.labels, n: (prev?.n ?? 0) + 1 });
    }
  }
  report.techVariants = [...variants].map(([k, n]) => ({ name: k.split(SEP)[0], label: k.split(SEP)[1], n })).sort(byCount);
  report.techMembers = [...members].map(([name, v]) => ({ name, ...v })).sort(byCount);
  report.techLists = [...lists].map(([name, v]) => ({ name, ...v })).sort(byCount);

  const liveKeys = [...x.keyCount.keys()].sort();
  const surfaceOf = (k: string) => mostFrequent(x.surfaces.get(k)!);
  const isSeedSide = (k: string) => x.how.has(k) || input.aliases.has(k) || alone.has(k);

  // compact fold among the keys no seed took: "NodeIntakePage" and "Node Intake page"
  const byCompact = new Map<string, string[]>();
  for (const k of liveKeys) if (!isSeedSide(k) && typeOfKey(k) !== "Project") push(byCompact, compactKeyOf(k, surfaceOf(k)), k);
  const folds: (Counted & { into: string })[] = [];
  for (const group of byCompact.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => x.keyCount.get(b)! - x.keyCount.get(a)! || a.length - b.length || a.localeCompare(b));
    for (const k of group.slice(1)) {
      join(k, group[0], "compact");
      folds.push({ name: surfaceOf(k), into: surfaceOf(group[0]), n: x.keyCount.get(k)! });
    }
  }
  report.compactFolds = folds.sort(byCount);

  // merge overrides: `from` joins `to`'s node, whatever the types
  for (const [from, to] of input.overrides.merge) {
    const fk = from ? refKey(from) : undefined;
    const tk = to ? refKey(to) : undefined;
    const target = tk ? (input.aliases.get(tk)?.nodeKey ?? (x.keyCount.has(tk) ? tk : undefined)) : undefined;
    if (!fk || !target) {
      report.overrides.missing.push(`${from} → ${to} (target not found)`);
      continue;
    }
    if (!x.keyCount.has(fk)) {
      report.overrides.missing.push(`${from} → ${to} (never named)`);
      continue;
    }
    x.uf.add(target);
    x.uf.union(target, fk);
    x.how.set(fk, "override");
    x.preferred.add(target);
    report.overrides.applied++;
  }

  // plural fold: a key ending in "s" whose singular is also a key of the type (and project), or a seed alias
  const compactIndex = new Map<string, string>();
  for (const a of input.aliases.values()) compactIndex.set(compactKeyOf(a.key, a.surface), a.nodeKey);
  for (const k of liveKeys) compactIndex.set(compactKeyOf(k, surfaceOf(k)), k);
  const plurals: (Counted & { into: string })[] = [];
  for (const k of liveKeys) {
    if (typeOfKey(k) === "Project" || alone.has(k)) continue;
    const ck = compactKeyOf(k, surfaceOf(k));
    const name = ck.slice(Math.max(ck.indexOf(":"), ck.indexOf("/")) + 1);
    if (!ck.endsWith("s") || name.length < 4) continue;
    const single = compactIndex.get(ck.slice(0, -1));
    if (!single || alone.has(single) || x.uf.find(single) === x.uf.find(k)) continue;
    // the side that hasn't joined anything yet carries the label
    if (!isSeedSide(k)) join(k, single, "plural");
    else if (x.surfaces.has(single) && !isSeedSide(single)) join(single, k, "plural");
    else x.uf.union(single, k);
    plurals.push({ name: surfaceOf(k), into: x.surfaces.has(single) ? surfaceOf(single) : single, n: x.keyCount.get(k)! });
  }
  report.pluralFolds = plurals.sort(byCount);
  return x;
}

/** The top-3 sessions that mention a unit most (entity + relation ends) give its description: the longest there. */
function describe(ctx: Ctx, occIdx: number[]): string {
  const bySession = new Map<number, number[]>();
  for (const i of occIdx) push(bySession, ctx.occs[i].sessionId, i);
  const top = [...bySession]
    .map(([sid, is]) => ({
      sid,
      score: is.reduce((s, i) => s + 1 + ctx.relCount[i], 0),
      date: ctx.occs[is[0]].date ?? "",
    }))
    .sort((a, b) => b.score - a.score || a.date.localeCompare(b.date) || a.sid - b.sid)
    .slice(0, 3);
  const longest = (ids: number[]) =>
    ids
      .map((i) => ctx.occs[i].description.trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length || a.localeCompare(b))[0];
  return longest(top.flatMap((t) => bySession.get(t.sid)!)) ?? longest(occIdx) ?? "";
}

const mostFrequentProject = (ctx: Ctx, occIdx: number[]): number | null => {
  const counts = new Map<number, number>();
  for (const i of occIdx) bump(counts, ctx.occs[i].projectId);
  return counts.size ? [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0] : null;
};

// 4. units: one per exact-key group (a seed no LLM name reached is a unit too, for the embedding step)
function buildUnits(ctx: Ctx, x: Exact): Unit[] {
  const { input, occs, report } = ctx;
  const seedByKey = new Map(input.seeds.map((s) => [s.key, s]));
  const members = new Map<string, string[]>();
  for (const k of x.uf.keys()) push(members, x.uf.find(k), k);
  const occsByRoot = new Map<string, number[]>();
  occs.forEach((o, i) => {
    if (!o.dropped) push(occsByRoot, x.uf.find(o.key), i);
  });
  for (const s of input.seeds) if (isMergeType(s.type) && !x.uf.has(s.key)) members.set(s.key, [s.key]);

  const units: Unit[] = [];
  for (const [root, keys] of [...members].sort((a, b) => a[0].localeCompare(b[0]))) {
    const occIdx = occsByRoot.get(root) ?? [];
    const seedKeys = keys.filter((k) => seedByKey.has(k)).sort();
    const pref = keys.find((k) => x.preferred.has(k));
    const rep =
      (pref && seedByKey.has(pref) ? pref : seedKeys[0]) ??
      pref ??
      [...keys].sort((a, b) => (x.keyCount.get(b) ?? 0) - (x.keyCount.get(a) ?? 0) || a.length - b.length || a.localeCompare(b))[0];
    const seed = seedByKey.get(rep);
    if (seedKeys.length > 1 && !(pref && seedByKey.has(pref))) {
      throw new Error(`resolve: two seeds met in one exact-key group (${seedKeys.join(", ")}); only a merge override may join them`);
    }
    if (!seed && occIdx.length === 0) continue;
    const type = seed?.type ?? typeOfKey(rep);
    if (type === "Project" && !seed) {
      throw new Error(`resolve: "${rep}" is a Project that isn't in the catalog (a merge override points nowhere?)`);
    }
    const surfaceCounts = new Map<string, number>();
    for (const i of occIdx) bump(surfaceCounts, occs[i].surface);
    units.push({
      index: units.length,
      rep,
      keys,
      occs: occIdx,
      type,
      projectId: seed ? seed.projectId : PROJECT_SCOPED.includes(type) ? mostFrequentProject(ctx, occIdx) : null,
      seed,
      preferred: !!pref,
      name: seed ? seed.name : cleanDisplayName(mostFrequent(surfaceCounts)),
      description: seed?.description || describe(ctx, occIdx),
    });
  }
  report.units = tally(units.reduce((m, u) => bump(m, u.type), new Map<string, number>()));
  return units;
}

function unitText(u: Unit, recipe: EmbedRecipe): string {
  if (recipe === "name") return u.name;
  if (recipe === "name+type" || !u.description) return `${u.type}: ${u.name}`;
  return `${u.type}: ${u.name} — ${u.description}`;
}

const summary = (u: Unit): UnitSummary => ({
  key: u.rep,
  name: u.name,
  description: u.description,
  occurrences: u.occs.length,
  projectId: u.projectId,
  seed: !!u.seed,
});

/** Which of two units a merged cluster is known by: a seed, then an override target, then the most occurrences, then the shorter / first key. */
function better(a: Unit, b: Unit): Unit {
  const sa = [a.seed ? 1 : 0, a.preferred ? 1 : 0, a.occs.length];
  const sb = [b.seed ? 1 : 0, b.preferred ? 1 : 0, b.occs.length];
  for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i] > sb[i] ? a : b;
  if (a.rep.length !== b.rep.length) return a.rep.length < b.rep.length ? a : b;
  return a.rep < b.rep ? a : b;
}

interface Clusters {
  /** Unit index → the index of the unit its cluster is known by. */
  root: (i: number) => number;
  /** How a unit that isn't its cluster's root joined it ('embed:<cos>'). */
  how: Map<number, string>;
  links: { a: number; b: number; cos: number }[];
}

/** Every vector's k most similar others, as unique pairs (dot product: the vectors are unit length). */
function topNeighbours(vecs: Float32Array[], k: number): { i: number; j: number; cos: number }[] {
  const n = vecs.length;
  const best: { j: number; c: number }[][] = Array.from({ length: n }, () => []);
  const keep = (list: { j: number; c: number }[], j: number, c: number) => {
    if (list.length === k && c <= list[k - 1].c) return;
    let p = list.length;
    while (p > 0 && list[p - 1].c < c) p--;
    list.splice(p, 0, { j, c });
    if (list.length > k) list.pop();
  };
  for (let a = 0; a < n; a++) {
    const va = vecs[a];
    for (let b = a + 1; b < n; b++) {
      const vb = vecs[b];
      let s = 0;
      for (let d = 0; d < va.length; d++) s += va[d] * vb[d];
      keep(best[a], b, s);
      keep(best[b], a, s);
    }
  }
  const seen = new Set<number>();
  const out: { i: number; j: number; cos: number }[] = [];
  best.forEach((list, a) => {
    for (const { j, c } of list) {
      const [i, jj] = a < j ? [a, j] : [j, a];
      if (seen.has(i * n + jj)) continue;
      seen.add(i * n + jj);
      out.push({ i, j: jj, cos: c });
    }
  });
  return out;
}

// 5. embedding merge
async function embeddingMerge(ctx: Ctx, units: Unit[], embed?: EmbedFn): Promise<Clusters> {
  const { params, report, input } = ctx;
  const parent = units.map((u) => u.index);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const clusters: Clusters = { root: find, how: new Map(), links: [] };
  if (!params.embedMerge || !embed) return clusters;

  const candidates = units.filter((u) => isMergeType(u.type));
  const texts = candidates.map((u) => unitText(u, params.embedRecipe));
  const unique = [...new Set(texts)];
  const vectors = await embed(unique);
  const byText = new Map(unique.map((t, i) => [t, vectors[i]]));
  report.embed.texts = unique.length;

  // split overrides: keys that never embedding-merge, and groups whose members never merge together
  const unitOfKey = new Map<string, number>();
  for (const u of units) for (const k of u.keys) unitOfKey.set(k, u.index);
  const alone = new Set<number>();
  const groupsOf = units.map(() => new Set<number>());
  input.overrides.split.forEach((entry, g) => {
    const idx = (Array.isArray(entry) ? entry : [entry])
      .map((r) => refKey(r))
      .map((k) => (k ? unitOfKey.get(input.aliases.get(k)?.nodeKey ?? k) : undefined))
      .filter((i): i is number => i !== undefined);
    if (Array.isArray(entry)) idx.forEach((i) => groupsOf[i].add(g));
    else idx.forEach((i) => alone.add(i));
  });
  const size = units.map(() => 1);
  const hasSeed = units.map((u) => !!u.seed);
  // the sessions naming each cluster (a unit's own, until it merges)
  const sessionsOf = units.map((u) => new Set(u.occs.map((i) => ctx.occs[i].sessionId)));
  const shared = (x: Set<number>, y: Set<number>) => {
    let n = 0;
    for (const sid of x.size <= y.size ? x : y) if ((x.size <= y.size ? y : x).has(sid)) n++;
    return n;
  };

  const blocks = new Map<string, Unit[]>();
  for (const u of candidates) {
    const scoped = PROJECT_SCOPED.includes(u.type) && params.projectScope;
    push(blocks, scoped ? `${u.type}|${u.projectId}` : u.type, u);
    const stats = (report.embed.byType[u.type] ??= { units: 0, pairs: 0, outcomes: {} });
    stats.units++;
  }
  const pairs: { a: Unit; b: Unit; cos: number }[] = [];
  for (const block of blocks.values()) {
    if (block.length < 2) continue;
    const vecs = block.map((u) => byText.get(unitText(u, params.embedRecipe))!);
    for (const p of topNeighbours(vecs, params.topK)) pairs.push({ a: block[p.i], b: block[p.j], cos: p.cos });
  }
  pairs.sort((p, q) => q.cos - p.cos || p.a.rep.localeCompare(q.a.rep) || p.b.rep.localeCompare(q.b.rep));

  for (const p of pairs) {
    const type = p.a.type as MergeType;
    const t = params.thresholds[type];
    const stats = report.embed.byType[type];
    stats.pairs++;
    const ra = find(p.a.index);
    const rb = find(p.b.index);
    const guard = p.cos >= t && params.lexicalGuard ? lexicalGuard(p.a.name, p.b.name) : "ok";
    let outcome: PairOutcome;
    let merge: { absorbed: string; into: string } | undefined;
    if (p.cos < t) outcome = "below";
    else if (alone.has(p.a.index) || alone.has(p.b.index) || [...groupsOf[ra]].some((g) => groupsOf[rb].has(g))) outcome = "split";
    else if (guard !== "ok") outcome = guard;
    else if (ra === rb) outcome = "same";
    else if (params.cooccurGuard && shared(sessionsOf[ra], sessionsOf[rb]) > 0) outcome = "cooccur";
    else if (hasSeed[ra] && hasSeed[rb]) outcome = "seeds";
    else if (params.linkNotMerge) {
      outcome = "linked";
      clusters.links.push({ a: p.a.index, b: p.b.index, cos: p.cos });
    } else if (size[ra] + size[rb] > params.maxClusterUnits) outcome = "size";
    else {
      const keep = better(units[ra], units[rb]).index;
      const lose = keep === ra ? rb : ra;
      parent[lose] = keep;
      size[keep] += size[lose];
      hasSeed[keep] = hasSeed[keep] || hasSeed[lose];
      for (const g of groupsOf[lose]) groupsOf[keep].add(g);
      for (const sid of sessionsOf[lose]) sessionsOf[keep].add(sid);
      clusters.how.set(lose, `embed:${p.cos.toFixed(3)}`);
      merge = { absorbed: units[lose].rep, into: units[keep].rep };
      outcome = "merged";
    }
    stats.outcomes[outcome] = (stats.outcomes[outcome] ?? 0) + 1;
    if (outcome !== "same") {
      const both = p.cos >= t - 0.05 ? shared(sessionsOf[p.a.index], sessionsOf[p.b.index]) : 0;
      report.pairs.push({ type, a: summary(p.a), b: summary(p.b), cos: p.cos, threshold: t, outcome, shared: both, ...merge });
    }
  }
  return clusters;
}

interface EdgeAcc extends ResolvedEdge {
  sessionSet: Set<number>;
  quoteSet: Set<string>;
  dates: (string | null)[];
}

// 6. nodes, aliases, edges and mentions
function assemble(ctx: Ctx, x: Exact, units: Unit[], clusters: Clusters): Resolution {
  const { input, occs, rels, report, params } = ctx;
  const unitOfKey = new Map<string, number>();
  for (const u of units) for (const k of u.keys) unitOfKey.set(k, u.index);
  const unitOfOcc = (o: Occ) => (o.dropped ? undefined : unitOfKey.get(o.key));
  const nodeKeyOfUnit = (u: number) => units[clusters.root(u)].rep;
  const labelKey = new Map(input.seeds.filter((s) => s.type === "Technology").map((s) => [s.name, s.key]));
  const linkMembers = params.techMap && !params.techMapMembers;

  // nodes: one per cluster an occurrence reached, and the labels a member links to
  const byRoot = new Map<number, number[]>();
  for (const u of units) push(byRoot, clusters.root(u.index), u.index);
  const linkTargets = new Set<string>();
  if (linkMembers) for (const o of occs) for (const l of o.memberOf ?? []) if (labelKey.has(l)) linkTargets.add(labelKey.get(l)!);
  const nodes = new Map<string, ResolvedNode>();
  for (const [r, us] of [...byRoot].sort((a, b) => units[a[0]].rep.localeCompare(units[b[0]].rep))) {
    const root = units[r];
    const occIdx = us.flatMap((u) => units[u].occs);
    if (occIdx.length === 0 && !linkTargets.has(root.rep)) continue;
    const surfaceCounts = new Map<string, number>();
    for (const i of occIdx) bump(surfaceCounts, occs[i].surface);
    const { first, last } = minMax(occIdx.map((i) => occs[i].date));
    nodes.set(root.rep, {
      key: root.rep,
      type: root.type,
      name: root.seed ? root.seed.name : cleanDisplayName(displayName(surfaceCounts)),
      description: root.seed?.description || (us.length === 1 ? root.description : describe(ctx, occIdx)) || null,
      projectId: root.seed ? root.seed.projectId : PROJECT_SCOPED.includes(root.type) ? mostFrequentProject(ctx, occIdx) : null,
      seed: !!root.seed,
      sessions: [...new Set(occIdx.map((i) => occs[i].sessionId))].sort((a, b) => a - b),
      mentions: occIdx.length,
      firstSeen: first,
      lastSeen: last,
      units: us.length,
    });
  }

  // aliases: every key an occurrence carried, and the LLM's own-type key for names whose type changed
  const aliases: ResolvedAlias[] = [];
  const taken = new Set<string>();
  for (const u of units) {
    const nodeKey = nodeKeyOfUnit(u.index);
    if (!nodes.has(nodeKey)) continue;
    for (const k of [...u.keys].sort()) {
      const n = x.keyCount.get(k) ?? 0;
      if (n === 0) continue; // a seed's own key that no LLM name carried: its seed alias row stands
      // a key without a label of its own was joined *by* the unit's rep (a plural that outnumbers its
      // singular becomes the rep), so it takes the rep's label
      const how = input.aliases.has(k)
        ? "seed"
        : k === nodeKey
          ? "exact"
          : k === u.rep
            ? (clusters.how.get(u.index) ?? "exact")
            : (x.how.get(k) ?? x.how.get(u.rep) ?? "exact");
      aliases.push({ key: k, nodeKey, surface: mostFrequent(x.surfaces.get(k)!), how, n });
      taken.add(k);
    }
  }
  const retypedCount = new Map<string, number>();
  for (const o of occs) if (!o.dropped && o.type !== o.llmType) bump(retypedCount, o.key);
  for (const [orig, resolved] of [...x.retyped].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (taken.has(orig) || input.aliases.has(orig)) continue;
    const u = unitOfKey.get(resolved);
    if (u === undefined || !nodes.has(nodeKeyOfUnit(u))) continue;
    aliases.push({
      key: orig,
      nodeKey: nodeKeyOfUnit(u),
      surface: mostFrequent(x.surfaces.get(resolved)!),
      how: "retype",
      n: retypedCount.get(resolved) ?? 1,
    });
    taken.add(orig);
  }

  // edges: LLM relations, one per (src, rel, dst)
  const edges = new Map<string, EdgeAcc>();
  const edgeFor = (src: string, rel: Rel, dst: string, source: EdgeSource): EdgeAcc => {
    const k = `${src}${SEP}${rel}${SEP}${dst}`;
    let e = edges.get(k);
    if (!e) {
      e = { src, dst, rel, source, weight: 0, sessions: [], mentions: [], firstSeen: null, lastSeen: null, sessionSet: new Set(), quoteSet: new Set(), dates: [] };
      edges.set(k, e);
    }
    return e;
  };
  for (const r of rels) {
    const ua = unitOfOcc(occs[r.src]);
    const ub = unitOfOcc(occs[r.dst]);
    if (ua === undefined || ub === undefined) {
      report.relationsDropped.endpoint++;
      continue;
    }
    const s = nodeKeyOfUnit(ua);
    const d = nodeKeyOfUnit(ub);
    if (s === d) {
      if (ua === ub) report.relationsDropped.selfLoopExact++;
      else {
        report.relationsDropped.selfLoopEmbed++;
        report.selfLoops.push({ src: occs[r.src].surface, rel: r.rel, dst: occs[r.dst].surface, node: s, sessionId: r.sessionId });
      }
      continue;
    }
    const e = edgeFor(s, r.rel, d, "llm");
    report.edges.relationsKept++;
    e.sessionSet.add(r.sessionId);
    e.dates.push(r.date);
    const q = `${r.sessionId}${SEP}${normQuoteText(r.quote)}`;
    if (!e.quoteSet.has(q)) {
      e.quoteSet.add(q);
      e.mentions.push({ sessionId: r.sessionId, quote: r.quote, field: r.field });
    }
  }
  report.edges.llm = edges.size;

  // node mentions, and Session → node MENTIONS (not to the session's own project: IN_PROJECT says that)
  const nodeMentions = new Map<string, { nodeKey: string; sessionId: number; projectId: number; n: number; date: string | null }>();
  for (const o of occs) {
    const u = unitOfOcc(o);
    if (u === undefined) continue;
    const nodeKey = nodeKeyOfUnit(u);
    const k = `${nodeKey}${SEP}${o.sessionId}`;
    const m = nodeMentions.get(k);
    if (m) m.n++;
    else nodeMentions.set(k, { nodeKey, sessionId: o.sessionId, projectId: o.projectId, n: 1, date: o.date });
  }
  for (const m of nodeMentions.values()) {
    if (m.nodeKey === ctx.projectKey.get(m.projectId)) continue;
    const e = edgeFor(canonicalKey("Session", String(m.sessionId)), "MENTIONS", m.nodeKey, "llm");
    e.sessionSet.add(m.sessionId);
    e.dates.push(m.date);
    e.weight = m.n;
    report.edges.sessionMentions++;
  }

  // a category label's members link to it (Playwright → Testing), unless tech-map folded them in
  if (linkMembers) {
    for (const o of occs) {
      const u = unitOfOcc(o);
      if (u === undefined || !o.memberOf) continue;
      const src = nodeKeyOfUnit(u);
      for (const l of o.memberOf) {
        const dst = labelKey.get(l);
        if (!dst || dst === src || !nodes.has(dst)) continue;
        const e = edgeFor(src, "RELATES_TO", dst, "tech");
        if (e.source === "tech" && e.weight === 0) {
          e.weight = 1;
          report.edges.techLinks++;
        }
      }
    }
  }

  // SAME_AS: the candidates --link-not-merge kept apart
  for (const l of clusters.links) {
    const [a, b] = [nodeKeyOfUnit(l.a), nodeKeyOfUnit(l.b)].sort();
    if (a === b || !nodes.has(a) || !nodes.has(b)) continue;
    const e = edgeFor(a, "SAME_AS", b, "embed");
    e.weight = Math.max(e.weight, Math.round(l.cos * 1000) / 1000);
    report.edges.sameAs++;
  }

  const out: ResolvedEdge[] = [];
  for (const e of edges.values()) {
    const { first, last } = minMax(e.dates);
    const sessions = [...e.sessionSet].sort((a, b) => a - b);
    out.push({
      src: e.src,
      dst: e.dst,
      rel: e.rel,
      source: e.source,
      weight: e.source === "llm" && e.rel !== "MENTIONS" ? sessions.length : e.weight,
      sessions,
      mentions: e.mentions,
      firstSeen: first,
      lastSeen: last,
    });
    report.edges.mentions += e.mentions.length;
  }
  out.sort((a, b) => a.src.localeCompare(b.src) || a.rel.localeCompare(b.rel) || a.dst.localeCompare(b.dst));

  const nodeList = [...nodes.values()];
  report.nodes = tally(nodeList.reduce((m, n) => bump(m, n.type), new Map<string, number>()));
  report.newTech = nodeList
    .filter((n) => n.type === "Technology" && !n.seed)
    .map((n) => ({ name: n.name, n: n.sessions.length }))
    .sort(byCount);

  return {
    nodes: nodeList,
    aliases,
    edges: out,
    nodeMentions: [...nodeMentions.values()]
      .map(({ nodeKey, sessionId }) => ({ nodeKey, sessionId }))
      .sort((a, b) => a.nodeKey.localeCompare(b.nodeKey) || a.sessionId - b.sessionId),
    report,
  };
}
