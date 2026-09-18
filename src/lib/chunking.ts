/**
 * Chunking for the embedding index. This turns sessions, projects and knowledge docs into the
 * pieces that scripts/embed.ts embeds and src/lib/search.ts (Session 3) retrieves.
 *
 * Every chunk is a one-line context header, a blank line, then the body:
 *
 *   Star (star) · Embeddings foundations + canary deploy · 2026-09-18 — Decisions
 *
 *   - **The text partition key works, so the planned DDL stands** …
 *
 * The header travels with every section, so a "Decisions" chunk still says which project and
 * session it came from. A bare section, embedded on its own, would lose that context. Each
 * parent also gets exactly one card chunk (`is_card = 1`) that stands for the whole thing:
 * similar-items and the atlas use it.
 *
 * Pure: no DB and no env. scripts/lib/chunk-source.ts feeds it rows, and the caller parses
 * EMBED_SECTIONS (parseSectionFilter).
 */
import { createHash } from "crypto";
import { splitSections } from "./md-sections";
import type { ProjectRow, SessionRow } from "./queries";

export type ChunkKind = "session" | "project" | "knowledge";

export interface ChunkSpec {
  kind: ChunkKind;
  ref_id: number; // the parent row's id
  project_id: number | null; // owning project; null for a knowledge doc about no one project
  section: string; // "card" | "summary" | … | "intro" | a `## ` heading
  seq: number; // part number within a section that was split for length
  is_card: 0 | 1;
  text: string; // header + blank line + body: exactly what gets embedded
  date: string | null;
}

/** Hard cap on a chunk's full text, header included. Sections longer than this are split. */
export const MAX_CHUNK_CHARS = 3000;

/** The session sections, in chunk order. EMBED_SECTIONS picks a subset of these. */
export const SESSION_SECTIONS = ["card", "summary", "decisions", "next", "changes"] as const;
export type SessionSection = (typeof SESSION_SECTIONS)[number];

const SESSION_SECTION_TITLES: Record<Exclude<SessionSection, "card">, string> = {
  summary: "Summary",
  decisions: "Decisions",
  next: "Remaining work & resumption",
  changes: "Changes",
};

/** Only this many entries of a session's change list are embedded. */
const MAX_CHANGES = 40;

/**
 * Parse an EMBED_SECTIONS value ("card,summary"). An empty or missing value selects every
 * section, and an unknown name throws, because a typo would otherwise drop sections from the
 * index without saying so.
 */
export function parseSectionFilter(raw: string | undefined): Set<SessionSection> {
  if (!raw?.trim()) return new Set(SESSION_SECTIONS);
  const names = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const bad = names.filter((n) => !(SESSION_SECTIONS as readonly string[]).includes(n));
  if (bad.length) {
    throw new Error(`EMBED_SECTIONS: unknown section(s) ${bad.join(", ")} (valid: ${SESSION_SECTIONS.join(", ")})`);
  }
  return new Set(names as SessionSection[]);
}

export function textHash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** A rough token count (~4 characters per token for English prose). Used to size requests, not to bill them. */
export function tokenEstimate(text: string): number {
  return Math.ceil(text.length / 4);
}

/** The body of a chunk: everything after its one-line header. Search shows this as a snippet. */
export function stripHeader(text: string): string {
  const i = text.indexOf("\n\n");
  return i < 0 ? text : text.slice(i + 2);
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** "NexusOS (nexusos)" reads as noise when the name is just the slug, so it collapses to "NexusOS". */
function nameAndSlug(name: string, slug: string): string {
  return name.toLowerCase() === slug.toLowerCase() ? oneLine(name) : `${oneLine(name)} (${slug})`;
}

// Coarsest first: paragraphs, then lines (which keeps markdown list items whole), then sentences.
const SPLITTERS: { re: RegExp; joiner: string }[] = [
  { re: /\n[ \t]*\n/, joiner: "\n\n" },
  { re: /\n/, joiner: "\n" },
  { re: /(?<=[.!?])\s+/, joiner: " " },
];

/** Last resort for a run with no separator in reach: cut at a space if one is past halfway, else mid-word. */
function hardCut(text: string, budget: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > budget) {
    let cut = rest.lastIndexOf(" ", budget);
    if (cut < budget / 2) cut = budget;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

function splitAt(text: string, budget: number, target: number, level: number): string[] {
  if (text.length <= budget) return [text];
  if (level >= SPLITTERS.length) return hardCut(text, budget);
  const { re, joiner } = SPLITTERS[level];
  const units = text
    .split(re)
    .map((u) => u.trimEnd())
    .filter((u) => u.trim());
  if (units.length <= 1) return splitAt(text, budget, target, level + 1);

  const parts: string[] = [];
  let cur = "";
  for (const unit of units.flatMap((u) => (u.length > budget ? splitAt(u, budget, target, level + 1) : [u]))) {
    if (cur && cur.length < target && cur.length + joiner.length + unit.length <= budget) cur += joiner + unit;
    else {
      if (cur) parts.push(cur);
      cur = unit;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

/**
 * Split a body into parts of at most `budget` characters: on blank lines, then line breaks,
 * then sentence ends, then (rarely) mid-run. Parts aim at an even size, so a 4,000-character
 * body becomes two of ~2,000 rather than 2,900 + 1,100: a small tail chunk makes a weak,
 * noisy vector.
 */
export function splitLong(body: string, budget = MAX_CHUNK_CHARS): string[] {
  const text = body.trim();
  if (text.length <= budget) return text ? [text] : [];
  const target = Math.ceil(text.length / Math.ceil(text.length / budget));
  return splitAt(text, budget, target, 0)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** One section → its chunk(s), with the header re-applied to every part and `seq` numbering them. */
function sectionChunks(
  base: Pick<ChunkSpec, "kind" | "ref_id" | "project_id" | "date">,
  section: string,
  header: string,
  body: string,
  isCard: boolean
): ChunkSpec[] {
  const budget = Math.max(MAX_CHUNK_CHARS - header.length - 2, 500);
  return splitLong(body, budget).map((part, seq) => ({
    ...base,
    section,
    seq,
    is_card: isCard && seq === 0 ? 1 : 0,
    text: `${header}\n\n${part}`,
  }));
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * The opening of a markdown text, up to `max` characters, with list and heading markers
 * dropped. It stands in for a missing headline. It is not just the first sentence, because
 * that is often a line like "Session 7 of the X roadmap." that says nothing about the work.
 */
export function leadText(text: string, max = 300): string {
  const para =
    text
      .split(/\n[ \t]*\n/)
      .map((p) =>
        p
          .split("\n")
          .map((l) => l.replace(/^\s*(?:[-*+>]|\d+\.|#+)\s+/, "").trim())
          .join(" ")
          .trim()
      )
      .find(Boolean) ?? "";
  if (para.length <= max) return para;
  const cut = para.slice(0, max);
  const lastEnd = Math.max(...[...cut.matchAll(/[.!?](?=\s)/g)].map((m) => m.index), -1);
  return lastEnd > max / 2 ? cut.slice(0, lastEnd + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}

export type SessionChunkInput = Pick<
  SessionRow,
  | "id"
  | "project_id"
  | "date"
  | "title"
  | "summary"
  | "decisions"
  | "remaining_work"
  | "resumption"
  | "changes"
  | "headline"
  | "value_bullets"
> & { project_slug: string; project_name: string };

/**
 * A session's chunks: the card (headline + value bullets, or the summary's opening when enrich
 * left no headline) plus one chunk per non-empty section. `sections` (from EMBED_SECTIONS)
 * chooses which are produced.
 */
export function sessionChunks(
  s: SessionChunkInput,
  sections: ReadonlySet<SessionSection> = new Set(SESSION_SECTIONS)
): ChunkSpec[] {
  const header = [nameAndSlug(s.project_name, s.project_slug), s.title && oneLine(s.title), s.date]
    .filter(Boolean)
    .join(" · ");
  const base = { kind: "session" as const, ref_id: s.id, project_id: s.project_id, date: s.date };

  const bullets = parseJson<unknown[]>(s.value_bullets, []).filter((b): b is string => typeof b === "string");
  const cardLines = [s.headline?.trim(), ...bullets.map((b) => `- ${oneLine(b)}`)].filter(Boolean);
  const card = cardLines.join("\n") || leadText(s.summary ?? "") || oneLine(s.title ?? "");

  const changes = parseJson<{ path?: string; description?: string }[]>(s.changes, [])
    .slice(0, MAX_CHANGES)
    .map((c) => oneLine(c.description || c.path || ""))
    .filter(Boolean)
    .map((c) => `- ${c}`)
    .join("\n");

  const bodies: Record<SessionSection, string> = {
    card,
    summary: s.summary ?? "",
    decisions: s.decisions ?? "",
    next: [s.remaining_work, s.resumption]
      .map((t) => t?.trim())
      .filter(Boolean)
      .join("\n\n"),
    changes,
  };

  return SESSION_SECTIONS.filter((name) => sections.has(name)).flatMap((name) =>
    name === "card"
      ? sectionChunks(base, "card", header, bodies.card, true)
      : sectionChunks(base, name, `${header} — ${SESSION_SECTION_TITLES[name]}`, bodies[name], false)
  );
}

export type ProjectChunkInput = Pick<
  ProjectRow,
  "id" | "slug" | "name" | "category" | "tagline" | "tech" | "overview" | "description" | "last_session"
> & { readme_excerpt?: string | null };

/** A project's single card: tagline, tech, overview and README description. */
export function projectChunks(p: ProjectChunkInput): ChunkSpec[] {
  const header = [nameAndSlug(p.name, p.slug), p.category].filter(Boolean).join(" · ");
  const tech = parseJson<unknown[]>(p.tech, []).filter((t): t is string => typeof t === "string");
  const description = p.description?.trim();
  const readme = p.readme_excerpt?.trim();
  const body = [
    p.tagline?.trim(),
    tech.length ? `Tech: ${tech.join(", ")}` : "",
    p.overview?.trim(),
    description,
    readme && readme !== description ? readme : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const base = { kind: "project" as const, ref_id: p.id, project_id: p.id, date: p.last_session };
  return sectionChunks(base, "card", header, body || oneLine(p.name), true);
}

export interface KnowledgeChunkInput {
  id: number;
  project_id: number | null;
  kind: string; // overview | project-brief | theme | faq
  title: string;
  project_slug: string | null;
  content: string;
  sessions_through: string | null;
}

export interface KnowledgeSection {
  section: string; // the chunks' section name: "intro", the heading, or "Heading (2)" for a repeat
  heading: string | null; // the heading on one line; null for the intro
  content: string;
}

/**
 * A knowledge doc's non-empty sections under the names its chunks carry: "intro" for any text
 * before the first `## ` heading, then one per heading. `section` is part of a chunk's key, so
 * a heading repeated within one doc gets a suffix: "Notes", "Notes (2)".
 */
export function knowledgeSections(content: string): KnowledgeSection[] {
  const used = new Set<string>();
  const out: KnowledgeSection[] = [];
  for (const { heading, content: body } of splitSections(content)) {
    if (!body) continue;
    const name = heading ? oneLine(heading) : "intro";
    let section = name;
    for (let n = 2; used.has(section); n++) section = `${name} (${n})`;
    used.add(section);
    out.push({ section, heading: heading ? name : null, content: body });
  }
  return out;
}

/** The body of one knowledge-doc section, by the section name its chunks carry (a hit's `provenance.section`). */
export function knowledgeSectionText(content: string, section: string): string | null {
  return knowledgeSections(content).find((s) => s.section === section)?.content ?? null;
}

/** A knowledge doc's chunks: one per section (see knowledgeSections). The first section is the doc's card. */
export function knowledgeChunks(k: KnowledgeChunkInput): ChunkSpec[] {
  const docHeader = `${oneLine(k.title)} (${[k.kind, k.project_slug].filter(Boolean).join(", ")})`;
  const base = { kind: "knowledge" as const, ref_id: k.id, project_id: k.project_id, date: k.sessions_through };
  const out: ChunkSpec[] = [];
  for (const { section, heading, content } of knowledgeSections(k.content)) {
    const header = heading ? `${docHeader} — ${heading}` : docHeader;
    out.push(...sectionChunks(base, section, header, content, out.length === 0));
  }
  return out;
}
