/**
 * Name normalisation, canonical keys, quote verification and the extraction validator for the
 * knowledge graph. Pure: no DB, no network. `scripts/lab/kg-norm-check.ts` is its test. See
 * docs/lab/06-knowledge-graphs.md.
 */
import {
  ENTITY_TYPES,
  LLM_RELS,
  PROJECT_SCOPED,
  REL_PAIRS,
  REPLACEABLE,
  relAllows,
  type DroppedRelation,
  type EntityDropReason,
  type EntityType,
  type LlmRel,
  type NodeType,
  type RawEntity,
  type RelationDropReason,
  type StoredExtraction,
  type VerifiedRelation,
} from "./types";
import { findLeaks, redactText } from "../redact";
import { findPeopleLeaks, type CompiledPeople } from "../redact-people";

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

// --- privacy ----------------------------------------------------------------------------------

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/i;
/**
 * `user@host` (which covers emails and `user:password@host`): an @ right after a word
 * character. Not an npm scope or a decorator (`@scope/pkg`, `@theme`: the @ opens the token)
 * and not a package version (`pkg@1.2`, `chrome@stable`).
 */
const USER_AT_HOST_RE = /[a-z0-9._%+-]@(?!\d)(?!(?:latest|stable|next|beta|alpha|canary|rc)\b)[a-z0-9-]/i;
/**
 * Credential-shaped tokens: OpenAI-style keys, JWTs, GitHub/Slack tokens, AWS key ids, Hugging
 * Face tokens (even a truncated `hf_MefH…` one; the capital keeps `hf_transfer` out).
 */
const SECRET_RE =
  /\b(?:sk-[A-Za-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]{15,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|hf_(?=[a-z0-9]*[A-Z])[A-Za-z0-9]{6,})/;

/**
 * Does `s` carry an email, a `user@host`, a credential-shaped token — or a private hostname?
 *
 * The host check is defence in depth (.planning/hostname-redaction PLAN §3): `scripts/ingest.ts`
 * redacts before the text ever reaches the DB, and `scripts/extract-graph.ts` quotes that stored
 * text, so with the seams in place this should never fire. It is here because the alternative
 * failure is silent — a model that invents `kampoc.gsq.internal` in an entity *name* would
 * otherwise be trusted. Only `private` counts: a vendor domain is neutralised at ingest, not a
 * reason to throw away an entity.
 *
 * With `people` (the compiled list, .planning/name-redaction PLAN §2), a listed name or handle
 * counts too — the same defence in depth for names. Without it, behaviour is unchanged.
 */
export function hasPersonalData(s: string, people?: CompiledPeople): boolean {
  if (EMAIL_RE.test(s) || USER_AT_HOST_RE.test(s) || SECRET_RE.test(s)) return true;
  if (people && findPeopleLeaks(s, people).length) return true;
  return findLeaks(s).some((l) => l.cls === "private");
}

/** Lowercase words, apostrophes split off ("Kam's" gives "kam" and "s"). */
const plainWords = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

// --- the extraction validator -----------------------------------------------------------------

/** The limits the prompt and the JSON schema state; the validator enforces them again. */
export const EXTRACTION_LIMITS = {
  entities: 12,
  relations: 15,
  nameMin: 2,
  nameMax: 80,
  descriptionMax: 200,
  quoteMin: 10,
  quoteMax: 220,
} as const;

export interface ValidationContext {
  /** The text the model was shown, by field (title, headline, summary, …). Quotes must come from it. */
  source: Record<string, string>;
  /** The session's project. An endpoint naming it (by name or slug) is that Project. */
  project: { name: string; slug: string };
  /** Words that are people (the git authors' email local-parts): a name containing one is dropped. */
  people?: readonly string[];
  /**
   * The compiled people list (scripts/lib/redactor.ts). A name, description or quote holding a
   * listed name is treated as private, and the stored `dropped[]` records are redacted with it.
   */
  peopleRule?: CompiledPeople;
  /** `ban` in config/kg-overrides.json: names (or `Type:name`) never to store. */
  ban?: readonly string[];
}

const str = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** Markdown and wrapping quotes off a name; an npm scope's @ too (`@scope/pkg` → `scope/pkg`). */
function cleanName(v: unknown): string {
  return str(v)
    .replace(/[`*]/g, "")
    .replace(/^["'“‘]+|["'”’]+$/g, "")
    .replace(/^@(?=[\w.-]+\/)/, "")
    .trim();
}

function coerceType(v: unknown): EntityType | undefined {
  const t = str(v).replace(/[\s_-]/g, "").toLowerCase();
  return ENTITY_TYPES.find((x) => x.toLowerCase() === t);
}

function coerceRel(v: unknown): LlmRel | undefined {
  const r = str(v).toUpperCase().replace(/[\s-]+/g, "_");
  return LLM_RELS.find((x) => x === r);
}

/** The one type REL_PAIRS allows at this end of `rel`, if there is exactly one. */
function inferType(rel: LlmRel, side: "src" | "dst", other?: EntityType): EntityType | undefined {
  const p = REL_PAIRS[rel];
  if (p === "any") return undefined;
  if (p === "same") return other && REPLACEABLE.includes(other) ? other : undefined;
  const allowed = side === "src" ? p.src : p.dst;
  return allowed.length === 1 ? allowed[0] : undefined;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Check one model reply against the session it came from and keep only what the text supports.
 * In order:
 *
 * 1. Arrays are cut to the limits (12 entities, 15 relations); names outside 2–80 chars or with
 *    a type outside the vocabulary are dropped, and so is a second entity with the same normName.
 * 2. Privacy: an entity whose name holds an email, a `user@host`, a credential-shaped token, a
 *    person's word (`people`) or a `ban` entry is dropped, with every relation touching it and
 *    every relation whose quote holds personal data. These are counted, never stored. A
 *    description with personal data is blanked.
 * 3. Each relation's quote must pass `verifyQuote` against `source` (the field is recorded).
 * 4. Its endpoints must name an entity of the reply by normName. The project's name or slug
 *    makes a Project; otherwise, when `REL_PAIRS` leaves one possible type, the entity is created
 *    with it; else the relation is dropped. Self-loops and exact repeats are dropped.
 * 5. A (src, dst) type pair the relation doesn't allow is kept as RELATES_TO (`downgraded`).
 * 6. An entity survives if a kept relation uses it, its name is in the text (by normName), or
 *    it is a Decision or a Problem (those are paraphrased by nature).
 *
 * Throws only when `reply` isn't an object; everything else is dropped and counted.
 */
export function validateExtraction(reply: unknown, ctx: ValidationContext): StoredExtraction {
  if (!reply || typeof reply !== "object" || Array.isArray(reply)) throw new Error("the reply is not a JSON object");
  const L = EXTRACTION_LIMITS;
  const obj = reply as { entities?: unknown; relations?: unknown };
  const rawEntities = (Array.isArray(obj.entities) ? obj.entities : []) as Record<string, unknown>[];
  const rawRelations = (Array.isArray(obj.relations) ? obj.relations : []) as Record<string, unknown>[];
  const people = ctx.people ?? [];
  const ban = ctx.ban ?? [];
  const rule = ctx.peopleRule;
  const personal = (s: string) => hasPersonalData(s, rule);

  const droppedEntities: Partial<Record<EntityDropReason, number>> = {};
  const droppedRelations: Partial<Record<RelationDropReason, number>> = {};
  const dropE = (why: EntityDropReason) => (droppedEntities[why] = (droppedEntities[why] ?? 0) + 1);
  const dropped: DroppedRelation[] = [];
  const dropR = (why: RelationDropReason, r?: Omit<DroppedRelation, "why">) => {
    droppedRelations[why] = (droppedRelations[why] ?? 0) + 1;
    // A privacy drop is counted only; every other reason keeps the relation for debugging, and
    // that record is *stored* in kg_raw.json. A "quote" drop is a quote the model got wrong —
    // which is exactly the case where it is not a substring of the redacted source, so it can
    // carry text the source no longer holds. Redact what gets stored.
    if (r && why !== "privacy") {
      dropped.push({
        ...r,
        src: redactText(r.src, { people: rule }),
        rel: redactText(r.rel, { people: rule }),
        dst: redactText(r.dst, { people: rule }),
        quote: redactText(r.quote, { people: rule }).slice(0, 300), // redact, then clip: a cut name would slip the rule
        why,
      });
    }
  };

  const isBanned = (name: string, type?: EntityType) => {
    const k = normName(name);
    return ban.some((b) => {
      const m = b.match(/^([A-Za-z]+):(.+)$/);
      if (m && (ENTITY_TYPES as readonly string[]).includes(m[1])) return m[1] === type && normName(m[2]) === k;
      return normName(b) === k;
    });
  };
  const isPrivateName = (name: string, type?: EntityType) =>
    personal(name) || plainWords(name).some((w) => people.includes(w)) || isBanned(name, type);

  // 1–2. entities
  if (rawEntities.length > L.entities) droppedEntities.limit = rawEntities.length - L.entities;
  const byKey = new Map<string, RawEntity>();
  const privateKeys = new Set<string>();
  for (const e of rawEntities.slice(0, L.entities)) {
    const name = cleanName(e?.name);
    const type = coerceType(e?.type);
    const key = normName(name);
    if (!type || !key || name.length < L.nameMin || name.length > L.nameMax) {
      dropE("invalid");
      continue;
    }
    if (isPrivateName(name, type)) {
      privateKeys.add(key);
      dropE("privacy");
      continue;
    }
    if (byKey.has(key)) {
      dropE("duplicate");
      continue;
    }
    let description = str(e?.description).slice(0, L.descriptionMax);
    if (personal(description) || plainWords(description).some((w) => people.includes(w))) description = "";
    byKey.set(key, { name, type, description });
  }

  // 3–5. relations
  if (rawRelations.length > L.relations) droppedRelations.limit = rawRelations.length - L.relations;
  const projectKeys = new Set([normName(ctx.project.name), normName(ctx.project.slug)].filter(Boolean));
  const relations: VerifiedRelation[] = [];
  const used = new Set<string>();
  const seen = new Set<string>();
  let downgraded = 0;
  let created = 0;
  for (const r of rawRelations.slice(0, L.relations)) {
    const src = cleanName(r?.src);
    const dst = cleanName(r?.dst);
    const quote = str(r?.quote);
    const relText = str(r?.rel).slice(0, 40);
    const sKey = normName(src);
    const dKey = normName(dst);
    if (privateKeys.has(sKey) || privateKeys.has(dKey) || isPrivateName(src) || isPrivateName(dst) || personal(quote)) {
      dropR("privacy");
      continue;
    }
    const shown = { src, rel: relText, dst, quote };
    if (!sKey || !dKey) {
      dropR("invalid", shown);
      continue;
    }
    const check = quote.length >= L.quoteMin ? verifyQuote(quote, ctx.source) : { ok: false, score: 0 };
    if (!check.ok) {
      dropR("quote", { ...shown, score: Math.round(check.score * 100) / 100 });
      continue;
    }

    const coerced = coerceRel(r?.rel);
    let rel: LlmRel = coerced ?? "RELATES_TO";
    if (!coerced) downgraded++; // a word outside the vocabulary (only possible without the schema)
    const known = (key: string): RawEntity | undefined => {
      const hit = byKey.get(key);
      if (hit) return hit;
      if (projectKeys.has(key)) return { name: ctx.project.name, type: "Project", description: "" };
      return undefined;
    };
    let s = known(sKey);
    let d = known(dKey);
    const make = (name: string, side: "src" | "dst", other?: EntityType): RawEntity | undefined => {
      const type = inferType(rel, side, other);
      if (!type || name.length < L.nameMin || name.length > L.nameMax || isPrivateName(name, type)) return undefined;
      return { name, type, description: "" };
    };
    if (!s) s = make(src, "src", d?.type);
    if (!d) d = make(dst, "dst", s?.type);
    if (!s || !d) {
      dropR("endpoint", shown);
      continue;
    }
    for (const [key, ent] of [
      [sKey, s],
      [dKey, d],
    ] as const) {
      if (!byKey.has(key)) {
        byKey.set(key, ent);
        if (!projectKeys.has(key)) created++;
      }
    }
    if (s === d || normName(s.name) === normName(d.name)) {
      dropR("self", shown);
      continue;
    }
    let was: LlmRel | undefined;
    if (!relAllows(rel, s.type, d.type)) {
      was = rel;
      rel = "RELATES_TO";
      downgraded++;
    }
    const sig = `${normName(s.name)}|${rel}|${normName(d.name)}|${normQuoteText(quote)}`;
    if (seen.has(sig)) {
      dropR("duplicate", shown);
      continue;
    }
    seen.add(sig);
    used.add(sKey).add(dKey);
    relations.push({ src: s.name, rel, dst: d.name, quote, field: check.field ?? "", ...(was ? { was } : {}) });
  }

  // 6. entities that earned their place
  const text = Object.values(ctx.source).join("\n");
  const plain = normName(text);
  const asComponent = normName(text, "Component");
  const inText = (e: RawEntity) => {
    const k = normName(e.name, e.type);
    return k.length > 0 && new RegExp(`(?<![a-z0-9])${escapeRe(k)}(?![a-z0-9])`).test(e.type === "Component" ? asComponent : plain);
  };
  const entities: RawEntity[] = [];
  for (const [key, e] of byKey) {
    if (used.has(key) || e.type === "Decision" || e.type === "Problem" || inText(e)) entities.push(e);
    else dropE("unanchored");
  }

  return {
    entities,
    relations,
    dropped,
    stats: {
      entitiesIn: rawEntities.length,
      relationsIn: rawRelations.length,
      entitiesKept: entities.length,
      relationsKept: relations.length,
      droppedRelations,
      droppedEntities,
      downgraded,
      created,
    },
  };
}
