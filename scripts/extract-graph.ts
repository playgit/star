/**
 * Graph extraction (`npm run graph:extract`). Asks an LLM (Wanda's qwen3.8-27b by default) for the
 * entities and *evidenced* relations in each session, checks the reply against the session's own
 * text (`validateExtraction` in src/lib/kg/norm.ts: every relation needs a verbatim quote) and stores
 * it in `kg_raw`, one row per session. Session 9's `graph:build` resolves those rows into nodes and
 * edges; this script never touches the other kg_* tables.
 *
 * Resumable like enrich and embed: the worklist is the sessions without a kg_raw row for this
 * PROMPT_VERSION, a failed session stays pending for the next run, and a run with nothing pending
 * makes no network call. Bumping PROMPT_VERSION re-extracts every session.
 *
 * Usage: npm run graph:extract [-- --limit N] [--project SLUG] [--since YYYY-MM-DD] [--session ID]
 *          [--sessions ID,ID,...] [--force] [--dry-run] [--stats] [--no-schema] [--url URL]
 *          [--model M] [--concurrency N]
 *   --sessions     a comma-separated id list — the targeted re-extraction after a text change
 *                  (`npm run redact -- --changed-sessions`). Pairs with --force.
 *   --dry-run      print the prompt for one session (the first in the worklist) and exit; no network
 *   --force        re-extract the sessions in scope even when they have a current row
 *   --stats        report over every stored kg_raw row (drop rates, types, tokens) and exit; no network
 *   --no-schema    a plain prompt and a fenced-JSON parse instead of response_format json_schema
 *                  (for LM Studio, which may only be used for prompt iteration: ≤ 25 sessions)
 * Env: KG_LLM_URL KG_LLM_MODEL (override the Wanda defaults), COPILOT_API_KEY (the key)
 */
import fs from "fs";
import path from "path";
import { loadLocalEnv } from "./lib/env";
import { peopleRule, peopleRuleOrExit, redact } from "./lib/redactor";
import { getDb } from "../src/lib/db";
import { chatComplete, parseJsonReply, pool, tidyError, type Endpoint } from "../src/lib/llm/client";
import { EXTRACTION_LIMITS, normName, validateExtraction } from "../src/lib/kg/norm";
import {
  ENTITY_TYPES,
  LLM_RELS,
  REL_PAIRS,
  REPLACEABLE,
  type EntityDropReason,
  type LlmRel,
  type RelationDropReason,
  type StoredExtraction,
} from "../src/lib/kg/types";
import { TECH_LABELS } from "../src/lib/tech";

loadLocalEnv();

/** Stored with every row. Bump it when the prompt or the schema changes: every session re-extracts. */
const PROMPT_VERSION = "kg-v1";
const DEFAULT_URL = "https://wanda-gpu-2.lat.internal.ru.com/v1";
const DEFAULT_MODEL = "qwen3.8-27b";
const TIMEOUT_MS = 180_000; // Wanda's gateway gives up at 200 s
const MAX_TOKENS = 2000;
const TEMPERATURE = 0.1;
/** Per-section character budgets (6,000 in all); what a short section leaves over rolls forward. */
const BUDGETS = [
  ["summary", 3000],
  ["decisions", 2000],
  ["remaining_work", 1000],
] as const;
/** A session with less text than this gets an empty extraction row instead of a request. */
const MIN_INPUT_CHARS = 80;
/** More than this many sessions against a local server is a batch, and batches belong on Wanda. */
const LOCAL_LIMIT = 25;

// --- arguments --------------------------------------------------------------------------------
const USAGE =
  "Usage: npm run graph:extract [-- --limit N] [--project SLUG] [--since YYYY-MM-DD] [--session ID] [--sessions ID,ID,...] [--force] [--dry-run] [--stats] [--no-schema] [--url URL] [--model M] [--concurrency N]";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const opts = {
    limit: Infinity,
    project: undefined as string | undefined,
    since: undefined as string | undefined,
    session: undefined as number | undefined,
    sessions: undefined as number[] | undefined,
    force: false,
    dryRun: false,
    stats: false,
    schema: true,
    url: process.env.KG_LLM_URL || DEFAULT_URL,
    model: process.env.KG_LLM_MODEL || DEFAULT_MODEL,
    concurrency: 8,
  };
  const int = (flag: string, v: string | undefined) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < 1) fail(`${flag} needs a positive integer, got "${v ?? ""}"\n${USAGE}`);
    return n;
  };
  const value = (flag: string, v: string | undefined) => {
    if (!v || v.startsWith("--")) fail(`${flag} needs a value\n${USAGE}`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--limit") opts.limit = int(a, argv[++i]);
    else if (a === "--project") opts.project = value(a, argv[++i]);
    else if (a === "--since") {
      opts.since = value(a, argv[++i]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.since)) fail(`--since needs a YYYY-MM-DD date, got "${opts.since}"`);
    } else if (a === "--session") opts.session = int(a, argv[++i]);
    else if (a === "--sessions") {
      // A whitespace-tolerant list, because the calling shell builds it:
      //   --sessions "$(npm run --silent redact -- --changed-sessions | paste -sd, -)"
      const raw = value(a, argv[++i]);
      const ids = raw
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((x) => {
          const n = Number(x);
          if (!Number.isSafeInteger(n) || n < 1) fail(`--sessions takes positive integer ids, got "${x}"\n${USAGE}`);
          return n;
        });
      if (!ids.length) fail(`--sessions needs at least one id\n${USAGE}`);
      opts.sessions = [...new Set(ids)].sort((x, y) => x - y);
    }
    else if (a === "--force") opts.force = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--stats") opts.stats = true;
    else if (a === "--no-schema") opts.schema = false;
    else if (a === "--url") opts.url = value(a, argv[++i]).replace(/\/+$/, "");
    else if (a === "--model") opts.model = value(a, argv[++i]);
    else if (a === "--concurrency") opts.concurrency = int(a, argv[++i]);
    else if (a === "--help" || a === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else fail(`Unknown argument "${a}"\n${USAGE}`); // a typo must never start a 90-minute batch
  }
  if (opts.dryRun && opts.stats) fail("Pick one of --dry-run and --stats.");
  if (opts.session !== undefined && opts.sessions) fail("Pick one of --session and --sessions.");
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.stats) peopleRuleOrExit(); // before the DB opens; --stats only reads kg_raw
const db = getDb();
const fmt = (n: number) => n.toLocaleString("en-GB");
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "–");

const host = (() => {
  try {
    return new URL(opts.url).host;
  } catch {
    return fail(`--url / KG_LLM_URL is not a URL: "${opts.url}"`);
  }
})();
const isLocal = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?$/.test(host);
const ep: Endpoint = { baseUrl: opts.url, model: opts.model, apiKey: process.env.COPILOT_API_KEY, label: host };

// --- config: who counts as a person, what is banned -------------------------------------------
function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), "config", file), "utf8")) as T;
}
const people = [
  ...new Set(
    (readJson<{ gitAuthors?: string[] }>("portfolio.json").gitAuthors ?? []).map((e) => e.split("@")[0].toLowerCase())
  ),
].filter((w) => w.length >= 2);
const ban = readJson<{ ban?: string[] }>("kg-overrides.json").ban ?? [];

// --- the prompt ---------------------------------------------------------------------------------
const TYPE_LINES: Record<(typeof ENTITY_TYPES)[number], string> = {
  Project:
    'a software project of the portfolio. The current project is given above the log; add another project only when the text names it. e.g. "NexusOS", "TransMeet"',
  Technology:
    'a language, framework, library, database, protocol or developer tool. Prefer the spelling of the known technology labels. e.g. "Next.js", "SQLite", "pyannote", "WebRTC"',
  Component:
    'a named part inside a project: a module, service, script, page, route, table or file area. e.g. "ingest script", "sessions table", "login page", "search.ts"',
  Concept: 'a pattern, technique or idea, not a product. e.g. "hybrid search", "rate limiting", "optimistic UI"',
  Decision: 'a choice that was made, phrased as the choice. e.g. "Use SQLite instead of Postgres", "Keep the parser frozen"',
  Problem: 'a bug, blocker, failure mode or risk. e.g. "WAL file on read-only mount", "OAuth redirect loop"',
  ExternalSystem:
    'a system, machine, service or API outside the project that it talks to or runs on. e.g. "LM Studio", "GitHub", "devserver", "Microsoft Graph API"',
};

const REL_LINES: Record<LlmRel, string> = {
  USES: "is built with or runs on",
  PART_OF: "is a part of",
  DEPENDS_ON: "needs, calls or cannot work without",
  DECIDED: "made this choice",
  REPLACED_BY: "was replaced by (the old one is src, the new one dst)",
  BLOCKED_BY: "was blocked or broken by",
  FIXED_BY: "was fixed or avoided by",
  RELATES_TO: "a link none of the above fits; use it rarely",
};

/** "Project|Component → Technology|ExternalSystem", from the same table the validator checks. */
function pairText(rel: LlmRel): string {
  const p = REL_PAIRS[rel];
  if (p === "any") return "any → any";
  if (p === "same") return `${REPLACEABLE.join("|")} → the same type`;
  return `${p.src.join("|")} → ${p.dst.join("|")}`;
}

const L = EXTRACTION_LIMITS;
const SYSTEM = `You extract a knowledge graph from ONE work-session log of a software project. Reply with ONLY a JSON object {"entities": [...], "relations": [...]}: no prose, no markdown fences.

Entity types:
${ENTITY_TYPES.map((t) => `- ${t}: ${TYPE_LINES[t]}`).join("\n")}

NEVER extract people, personal names, emails, usernames, credentials, passwords, API keys or tokens: not as entities, not in descriptions.

Relations (src → dst, with the types each may join):
${LLM_RELS.map((r) => `- ${r} (${pairText(r)}): ${REL_LINES[r]}`).join("\n")}

Rules:
1. Names are 1–5-word noun phrases that keep the casing the text uses. When the current project is an endpoint, use its name exactly as given.
2. A relation's src and dst must be names from your "entities" list.
3. Every relation MUST include "quote": a verbatim substring of the session log, ${L.quoteMin}–200 characters, copied character for character, that shows the relation. A relation without a real quote is discarded, so never invent, merge or paraphrase a quote.
4. At most ${L.entities} entities and ${L.relations} relations. Prefer what shaped the architecture, the direction or a fix; skip trivia such as file edits, test counts and commit hashes.
5. "description": one factual sentence of at most 160 characters, no markdown.`;

/**
 * Without a schema the object shape has to be said in words: left to guess, the model names the
 * relation "type" instead of "rel", and every relation falls through to RELATES_TO. The schema
 * carries the shape in the default mode, so the kg-v1 prompt itself doesn't include this.
 */
const SHAPE = `Reply in exactly this shape: {"entities": [{"name": "…", "type": "<entity type>", "description": "…"}], "relations": [{"src": "<entity name>", "rel": "<relation>", "dst": "<entity name>", "quote": "<verbatim text>"}]}`;
const systemPrompt = () => (opts.schema ? SYSTEM : `${SYSTEM}\n\n${SHAPE}`);

const SCHEMA = {
  type: "object",
  properties: {
    entities: {
      type: "array",
      maxItems: L.entities,
      items: {
        type: "object",
        properties: {
          name: { type: "string", minLength: L.nameMin, maxLength: L.nameMax },
          type: { type: "string", enum: [...ENTITY_TYPES] },
          description: { type: "string", maxLength: L.descriptionMax },
        },
        required: ["name", "type", "description"],
        additionalProperties: false,
      },
    },
    relations: {
      type: "array",
      maxItems: L.relations,
      items: {
        type: "object",
        properties: {
          src: { type: "string", minLength: L.nameMin, maxLength: L.nameMax },
          rel: { type: "string", enum: [...LLM_RELS] },
          dst: { type: "string", minLength: L.nameMin, maxLength: L.nameMax },
          quote: { type: "string", minLength: L.quoteMin, maxLength: L.quoteMax },
        },
        required: ["src", "rel", "dst", "quote"],
        additionalProperties: false,
      },
    },
  },
  required: ["entities", "relations"],
  additionalProperties: false,
};
const RESPONSE_FORMAT = { type: "json_schema", json_schema: { name: "kg_extraction", strict: true, schema: SCHEMA } };

// --- input assembly -------------------------------------------------------------------------------
interface SessionRow {
  id: number;
  date: string | null;
  title: string | null;
  headline: string | null;
  summary: string | null;
  decisions: string | null;
  remaining_work: string | null;
  project_name: string;
  project_slug: string;
}

type Field = (typeof BUDGETS)[number][0];

/** Cut `text` to at most `max` chars, ending on a line or sentence break when one is near the end. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const floor = Math.floor(max * 0.8);
  const line = cut.lastIndexOf("\n");
  if (line >= floor) return cut.slice(0, line).trimEnd();
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (sentence >= floor) return cut.slice(0, sentence + 1);
  const space = cut.lastIndexOf(" ");
  return (space >= floor ? cut.slice(0, space) : cut).trimEnd();
}

interface Input {
  /** What the model sees and the quotes are checked against, by field. */
  source: Record<"title" | "headline" | Field, string>;
  /** Session text sent (headline + the three sections). */
  chars: number;
  clipped: Field[];
}

/**
 * The headline in full, then summary ≤ 3,000, decisions ≤ 2,000 and remaining work ≤ 1,000 chars.
 * A section shorter than its budget passes the rest forward; whatever is left at the end goes back
 * to any section that was cut, in order.
 */
function assembleInput(s: SessionRow): Input {
  // The seam (.planning/name-redaction PLAN §2): every field is redacted before it is clipped, sent
  // and used as the quote source, so a stored quote is a verbatim substring of the redacted text.
  // The DB is already clean, so this is defence in depth and a no-op on clean text.
  const full = Object.fromEntries(BUDGETS.map(([f]) => [f, redact((s[f] ?? "").trim())])) as Record<Field, string>;
  const out = {} as Record<Field, string>;
  let carry = 0;
  for (const [f, budget] of BUDGETS) {
    out[f] = clip(full[f], budget + carry);
    carry = budget + carry - out[f].length;
  }
  for (const [f] of BUDGETS) {
    if (carry <= 0) break;
    if (out[f].length < full[f].length) {
      const grown = clip(full[f], out[f].length + carry);
      carry -= grown.length - out[f].length;
      out[f] = grown;
    }
  }
  const headline = redact((s.headline ?? "").trim());
  return {
    source: { title: redact((s.title ?? "").trim()), headline, ...out },
    chars: headline.length + BUDGETS.reduce((n, [f]) => n + out[f].length, 0),
    clipped: BUDGETS.map(([f]) => f).filter((f) => out[f].length < full[f].length),
  };
}

function userMessage(s: SessionRow, input: Input): string {
  const x = input.source;
  return [
    `Current project: ${redact(s.project_name)} (slug: ${s.project_slug})`,
    `Known technology labels (prefer these spellings): ${TECH_LABELS.join(", ")}`,
    `Date: ${s.date ?? "unknown"}`,
    `Title: ${x.title || "(none)"}`,
    `Headline: ${x.headline || "(none)"}`,
    "",
    "## Summary",
    x.summary || "(none)",
    "",
    "## Decisions",
    x.decisions || "(none)",
    "",
    "## Remaining work",
    x.remaining_work || "(none)",
  ].join("\n");
}

// --- worklist -----------------------------------------------------------------------------------------
function scope(): { where: string; params: (string | number)[] } {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (opts.project) {
    const p = db.prepare(`SELECT id FROM projects WHERE slug = ?`).get(opts.project) as { id: number } | undefined;
    if (!p) {
      const near = (
        db
          .prepare(`SELECT slug FROM projects WHERE slug LIKE ? OR name LIKE ? ORDER BY session_count DESC LIMIT 5`)
          .all(`%${opts.project.slice(0, 4)}%`, `%${opts.project.slice(0, 4)}%`) as { slug: string }[]
      ).map((r) => r.slug);
      const why = opts.project === "star" ? " Star doesn't index itself (skipEntries in config/portfolio.json)." : "";
      fail(`There is no project "${opts.project}".${why}${near.length ? ` Close: ${near.join(", ")}.` : ""}`);
    }
    where.push(`s.project_id = ?`);
    params.push(p.id);
  }
  if (opts.since) {
    where.push(`s.date >= ?`);
    params.push(opts.since);
  }
  if (opts.session !== undefined) {
    where.push(`s.id = ?`);
    params.push(opts.session);
  }
  if (opts.sessions) {
    where.push(`s.id IN (${opts.sessions.map(() => "?").join(",")})`);
    params.push(...opts.sessions);
  }
  return { where: where.map((w) => ` AND ${w}`).join(""), params };
}

function worklist(force: boolean): SessionRow[] {
  const { where, params } = scope();
  const pending = force ? "" : " AND r.session_id IS NULL";
  return db
    .prepare(
      `SELECT s.id, s.date, s.title, s.headline, s.summary, s.decisions, s.remaining_work,
              p.name AS project_name, p.slug AS project_slug
       FROM sessions s
       JOIN projects p ON p.id = s.project_id
       LEFT JOIN kg_raw r ON r.session_id = s.id AND r.prompt_version = ?
       WHERE 1 = 1${pending}${where}
       ORDER BY s.date, s.id`
    )
    .all(PROMPT_VERSION, ...params) as SessionRow[];
}

// --- storing ---------------------------------------------------------------------------------------------
const EMPTY: StoredExtraction = {
  entities: [],
  relations: [],
  dropped: [],
  stats: {
    entitiesIn: 0,
    relationsIn: 0,
    entitiesKept: 0,
    relationsKept: 0,
    droppedRelations: {},
    droppedEntities: {},
    downgraded: 0,
    created: 0,
  },
};

const upsert = db.prepare(
  `INSERT INTO kg_raw (session_id, prompt_version, model, json, input_chars, prompt_tokens, completion_tokens, dropped_relations, extracted_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
   ON CONFLICT(session_id) DO UPDATE SET
     prompt_version = excluded.prompt_version, model = excluded.model, json = excluded.json,
     input_chars = excluded.input_chars, prompt_tokens = excluded.prompt_tokens,
     completion_tokens = excluded.completion_tokens, dropped_relations = excluded.dropped_relations,
     extracted_at = excluded.extracted_at`
);

interface Outcome {
  x: StoredExtraction;
  promptTokens: number;
  completionTokens: number;
}

/** Parse a reply: strict JSON first (what json_schema produces), then the fenced/prose fallback. */
function parseReply(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    return parseJsonReply<unknown>(content);
  }
}

/** One session: ask, parse (a cut-off reply is re-asked once at twice the budget), validate, store. */
async function extractOne(s: SessionRow): Promise<Outcome | "skipped"> {
  const input = assembleInput(s);
  if (input.chars < MIN_INPUT_CHARS) {
    upsert.run(s.id, PROMPT_VERSION, null, JSON.stringify(EMPTY), input.chars, 0, 0, 0);
    return "skipped";
  }
  const user = userMessage(s, input);
  let promptTokens = 0;
  let completionTokens = 0;
  let reply: unknown;
  for (let attempt = 1; ; attempt++) {
    const r = await chatComplete(ep, systemPrompt(), user, MAX_TOKENS * attempt, {
      temperature: TEMPERATURE,
      timeoutMs: TIMEOUT_MS,
      disableThinking: true,
      attempts: 3,
      extra: opts.schema ? { response_format: RESPONSE_FORMAT } : undefined,
    });
    promptTokens += r.usage?.prompt_tokens ?? 0;
    completionTokens += r.usage?.completion_tokens ?? 0;
    try {
      reply = parseReply(r.content);
      break;
    } catch (e) {
      if (attempt >= 2) throw new Error(`unparseable reply (finish_reason ${r.finishReason}): ${(e as Error).message}`);
    }
  }
  const x = validateExtraction(reply, {
    source: input.source,
    project: { name: redact(s.project_name), slug: s.project_slug },
    people,
    peopleRule: peopleRule(),
    ban,
  });
  upsert.run(
    s.id,
    PROMPT_VERSION,
    ep.model,
    JSON.stringify(x),
    input.chars,
    promptTokens,
    completionTokens,
    x.stats.droppedRelations.quote ?? 0
  );
  return { x, promptTokens, completionTokens };
}

// --- reporting -------------------------------------------------------------------------------------------
const LABEL_KEYS = new Set(TECH_LABELS.map((l) => normName(l)));

function add<K extends string>(into: Partial<Record<K, number>>, from: Partial<Record<K, number>>) {
  for (const [k, v] of Object.entries(from) as [K, number][]) into[k] = (into[k] ?? 0) + v;
}

const top = (m: Map<string, number>, n: number) =>
  [...m.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([k, v]) => `${k} ${v}`)
    .join(", ");

/** Drop counts, the quote-drop rate, what the model produces most, and token totals. */
function report(xs: StoredExtraction[], tokens: { prompt: number; completion: number }) {
  const dr: Partial<Record<RelationDropReason, number>> = {};
  const de: Partial<Record<EntityDropReason, number>> = {};
  let relIn = 0;
  let relKept = 0;
  let entIn = 0;
  let entKept = 0;
  let downgraded = 0;
  let created = 0;
  const types = new Map<string, number>();
  const rels = new Map<string, number>();
  const fields = new Map<string, number>();
  const downgrades = new Map<string, number>();
  const unknownTech = new Map<string, number>();
  let tech = 0;
  let techKnown = 0;
  for (const x of xs) {
    relIn += x.stats.relationsIn;
    relKept += x.stats.relationsKept;
    entIn += x.stats.entitiesIn;
    entKept += x.stats.entitiesKept;
    downgraded += x.stats.downgraded;
    created += x.stats.created;
    add(dr, x.stats.droppedRelations);
    add(de, x.stats.droppedEntities);
    for (const e of x.entities) {
      types.set(e.type, (types.get(e.type) ?? 0) + 1);
      if (e.type === "Technology") {
        tech++;
        if (LABEL_KEYS.has(normName(e.name))) techKnown++;
        else unknownTech.set(e.name, (unknownTech.get(e.name) ?? 0) + 1);
      }
    }
    const typeOf = new Map(x.entities.map((e) => [e.name, e.type]));
    for (const r of x.relations) {
      rels.set(r.rel, (rels.get(r.rel) ?? 0) + 1);
      fields.set(r.field, (fields.get(r.field) ?? 0) + 1);
      if (r.was) {
        const k = `${r.was} ${typeOf.get(r.src)}→${typeOf.get(r.dst)}`;
        downgrades.set(k, (downgrades.get(k) ?? 0) + 1);
      }
    }
  }
  const checked = relIn - (dr.limit ?? 0);
  const fmtDrops = (d: Partial<Record<string, number>>) =>
    Object.entries(d)
      .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
      .map(([k, v]) => `${k} ${v}`)
      .join(", ") || "none";
  console.log(
    `Relations: ${fmt(relIn)} proposed, ${fmt(relKept)} kept (${pct(relKept, relIn)}). ` +
      `Quote-drop rate ${pct(dr.quote ?? 0, checked)} (${fmt(dr.quote ?? 0)} of ${fmt(checked)}).`
  );
  console.log(`  dropped: ${fmtDrops(dr)}`);
  console.log(`  downgraded to RELATES_TO: ${downgraded}${downgrades.size ? ` (${top(downgrades, 6)})` : ""}`);
  console.log(`  by rel: ${top(rels, 10)}`);
  console.log(`  quotes found in: ${top(fields, 6)}`);
  console.log(`Entities: ${fmt(entIn)} proposed, ${fmt(entKept)} kept (${created} made from relation endpoints).`);
  console.log(`  dropped: ${fmtDrops(de)}`);
  console.log(`  by type: ${top(types, 10)}`);
  console.log(
    `  Technology names on a known label: ${pct(techKnown, tech)} (${techKnown}/${tech}); others: ${top(unknownTech, 12) || "none"}`
  );
  console.log(
    `Tokens: ${fmt(tokens.prompt)} prompt + ${fmt(tokens.completion)} completion` +
      (xs.length ? ` (${fmt(Math.round(tokens.prompt / xs.length))} + ${fmt(Math.round(tokens.completion / xs.length))} per session)` : "")
  );
}

function statsReport() {
  const rows = db
    .prepare(`SELECT json, prompt_tokens, completion_tokens, model FROM kg_raw WHERE prompt_version = ?`)
    .all(PROMPT_VERSION) as { json: string; prompt_tokens: number | null; completion_tokens: number | null; model: string | null }[];
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM sessions`).get() as { n: number }).n;
  const other = (db.prepare(`SELECT COUNT(*) AS n FROM kg_raw WHERE prompt_version != ?`).get(PROMPT_VERSION) as { n: number }).n;
  console.log(
    `kg_raw: ${fmt(rows.length)} of ${fmt(total)} sessions extracted with ${PROMPT_VERSION}` +
      `${other ? ` (${other} rows from an older prompt)` : ""}; ${rows.filter((r) => r.model === null).length} too short to ask.`
  );
  report(
    rows.map((r) => JSON.parse(r.json) as StoredExtraction),
    rows.reduce((t, r) => ({ prompt: t.prompt + (r.prompt_tokens ?? 0), completion: t.completion + (r.completion_tokens ?? 0) }), {
      prompt: 0,
      completion: 0,
    })
  );
}

// --- preflight -------------------------------------------------------------------------------------------
async function preflight() {
  if (!isLocal && !ep.apiKey) fail(`COPILOT_API_KEY is not set (.env.local): ${host} needs a key.`);
  try {
    const res = await fetch(`${ep.baseUrl}/models`, {
      headers: ep.apiKey ? { Authorization: `Bearer ${ep.apiKey}` } : {},
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const hint = res.status === 401 || res.status === 403 ? " Check COPILOT_API_KEY in .env.local." : "";
      fail(`${host} answered ${res.status} to GET /models: ${tidyError(await res.text())}.${hint}`);
    }
    const ids = ((await res.json()) as { data?: { id: string }[] }).data?.map((m) => m.id) ?? [];
    if (ids.length && !ids.includes(ep.model)) console.warn(`[warn] ${host} doesn't list ${ep.model} (it lists ${ids.join(", ")}).`);
  } catch (e) {
    const { code, message } = (e as { cause?: { code?: string; message?: string } }).cause ?? {};
    const cause = code ?? message ?? (e as Error).message;
    fail(`${host} is not reachable (${cause}).${isLocal ? " Is LM Studio's server running?" : " Is the VPN up? Wanda is only reachable on the internal network."}`);
  }
}

// --- main ----------------------------------------------------------------------------------------------------
async function main() {
  if (opts.stats) return statsReport();

  const pendingAll = worklist(false);
  let todo = opts.force ? worklist(true) : pendingAll;
  let note = "";
  if (opts.dryRun && todo.length === 0) {
    todo = worklist(true); // nothing pending: show what --force would send
    note = " (already extracted; shown as --force would send it)";
  }
  todo = todo.slice(0, opts.limit);

  if (opts.dryRun) {
    const s = todo[0];
    if (!s) fail("No session in scope.");
    const input = assembleInput(s);
    console.log(`=== session ${s.id} · ${s.project_slug} · ${s.date} · ${s.title}${note}`);
    console.log(
      `=== input ${fmt(input.chars)} chars (${BUDGETS.map(([f]) => `${f} ${input.source[f].length}`).join(", ")})` +
        `${input.clipped.length ? `; clipped: ${input.clipped.join(", ")}` : ""}` +
        `${input.chars < MIN_INPUT_CHARS ? `; under ${MIN_INPUT_CHARS} chars, so it would be stored empty without asking` : ""}`
    );
    console.log(`=== ${opts.model} at ${host} · ${PROMPT_VERSION} · max_tokens ${MAX_TOKENS} · temperature ${TEMPERATURE} · thinking off`);
    console.log(`=== response_format: ${opts.schema ? `json_schema "kg_extraction" (strict)\n${JSON.stringify(SCHEMA)}` : "none (--no-schema)"}`);
    console.log(`\n=== system\n${systemPrompt()}\n\n=== user\n${userMessage(s, input)}`);
    console.log(`\n(dry run: ${fmt(pendingAll.length)} sessions pending in this scope; nothing sent, nothing written)`);
    return;
  }

  if (todo.length === 0) {
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM kg_raw WHERE prompt_version = ?`).get(PROMPT_VERSION) as { n: number }).n;
    console.log(`Nothing to extract: ${fmt(total)} sessions have a ${PROMPT_VERSION} row. pending=0`);
    return;
  }
  if (isLocal && todo.length > LOCAL_LIMIT) {
    fail(
      `${todo.length} sessions against ${host}: a local server is for prompt iteration only (--limit ≤ ${LOCAL_LIMIT}). ` +
        `The batch runs on Wanda (CLAUDE.md).`
    );
  }
  await preflight();

  console.log(
    `Extracting ${fmt(todo.length)} sessions (${fmt(pendingAll.length)} pending${opts.force ? ", --force" : ""}) with ${opts.model} at ${host} · ` +
      `${PROMPT_VERSION} · concurrency ${opts.concurrency} · ${opts.schema ? "json_schema" : "no schema"}`
  );
  const t0 = Date.now();
  const results: StoredExtraction[] = [];
  const tokens = { prompt: 0, completion: 0 };
  let done = 0;
  let skipped = 0;
  let failed = 0;
  await pool(todo, opts.concurrency, async (s) => {
    try {
      const out = await extractOne(s);
      if (out === "skipped") skipped++;
      else {
        results.push(out.x);
        tokens.prompt += out.promptTokens;
        tokens.completion += out.completionTokens;
        done++;
      }
    } catch (e) {
      failed++;
      console.error(`  session ${s.id} (${s.project_slug} ${s.date}): ${(e as Error).message.slice(0, 160)}`);
    }
    const n = done + skipped + failed;
    if (n % 25 === 0 && n < todo.length) {
      const per = (Date.now() - t0) / 1000 / n;
      console.log(`  ...${n}/${todo.length} (${failed} failed) · ${per.toFixed(1)} s/session · ETA ${Math.ceil(((todo.length - n) * per) / 60)} min`);
    }
  });
  const secs = (Date.now() - t0) / 1000;
  console.log(
    `Extracted ${fmt(done)} sessions${skipped ? `, ${skipped} too short (stored empty)` : ""}, ${failed} failed, ` +
      `in ${secs < 120 ? `${secs.toFixed(1)} s` : `${(secs / 60).toFixed(1)} min`}.`
  );
  report(results, tokens);
  console.log(`pending=${worklist(false).length}`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => fail((e as Error).stack ?? String(e)));
