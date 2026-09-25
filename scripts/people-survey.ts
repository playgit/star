/**
 * The people survey (`npm run people:survey`): Session 1 of the name-redaction roadmap
 * (.planning/name-redaction/PLAN.md §5). It finds every candidate personal name on every surface
 * Star can reach, and writes a report and a draft deny-list for Kam to decide from. It never
 * writes to the DB, knowledge/ or any source.
 *
 * Hostnames have a shape (the last label); names don't. So this is five independent nets, and each
 * candidate records which of them caught it:
 *   1. context   "X's", "with/asked/per/by X", "X said/approved/will", "@x", "Speaker: X", name
 *                lists, "X and I", a role word before a name
 *   2. accounts  speaker labels, usernames, email local-parts, ssh targets, git authors and
 *                trailers, git-derived sessions, branch names
 *   3. handles   2–3-letter all-caps tokens next to person verbs or prepositions
 *   4. dict      the SSA given-name dictionary (data/given-names.txt), ignoring case
 *   5. llm       Wanda's qwen3.8-27b over every session, project, un-ingested source, markdown blob
 *                in git history and commit message: "list the individual people named". Cached
 *                and resumable in data/people-survey/llm-cache.jsonl. A net, never the rule.
 *
 * Surfaces: every TEXT column of every table in star.db (vec0 and FTS shadow tables skipped;
 * identifier columns reported apart), the on-disk session sources (ingested or not), knowledge/ and
 * help_content/ as committed, config/, every tracked file, and every blob, path and commit message in
 * git history (`git cat-file --batch-all-objects`, so unreachable objects count too).
 *
 * **Name hygiene (PLAN §4): stdout is counts only.** Names go only into the gitignored
 * data/people-survey/ (report.md, candidates.json, the draft list, the cache) and, when it doesn't
 * exist yet, config/redact-people.local.json. Kam's gate-1 rulings go in
 * data/people-survey/triage.json and are applied on the next run.
 *
 * Usage: npm run people:survey [-- --no-llm] [--limit N] [--concurrency N] [--fetch-dict]
 *   --no-llm       no network: net 5 uses cached replies only (regenerates the report offline)
 *   --limit N      send at most N LLM requests this run (the rest stay pending)
 *   --concurrency  LLM requests in flight (default 8)
 *   --fetch-dict   (re)build data/given-names.txt from the SSA national baby-names zip first
 * Env: STAR_DB_PATH, KG_LLM_URL / KG_LLM_MODEL (the Wanda defaults), COPILOT_API_KEY (the key)
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { execFileSync } from "child_process";
import Database from "better-sqlite3";
import { loadLocalEnv } from "./lib/env";
import { DB_PATH, loadVec } from "../src/lib/db";
import { chatComplete, parseJsonReply, pool, type Endpoint } from "../src/lib/llm/client";
import { GENERIC_LOCAL_PARTS, classifyDomain } from "../src/lib/redact";
import { TECH_LABELS } from "../src/lib/tech";

loadLocalEnv();

/** The cache key's version. Bump it when the prompt or schema changes: every doc is asked again. */
const SURVEY_PROMPT_VERSION = "people-v1";
const DEFAULT_URL = "https://wanda-gpu-2.lat.internal.ru.com/v1";
const DEFAULT_MODEL = "qwen3.8-27b";
const TIMEOUT_MS = 180_000; // under Wanda's 200 s gateway
const MAX_TOKENS = 2000;
/** Longer docs (a few markdown blobs) are split at paragraph breaks into parts of at most this. */
const LLM_PART_CHARS = 14_000;

const OUT = path.join("data", "people-survey");
const CACHE = path.join(OUT, "llm-cache.jsonl");
const ERRORS = path.join(OUT, "llm-errors.log");
const TRIAGE = path.join(OUT, "triage.json");
const DICT = path.join("data", "given-names.txt");
const LIST = path.join("config", "redact-people.local.json");

const SSA_OFFICIAL = "https://www.ssa.gov/oact/babynames/names.zip";
/** The same zip, committed verbatim by a mirror; used only when ssa.gov refuses (it 403s scripts). */
const SSA_MIRROR = "https://raw.githubusercontent.com/hackerb9/ssa-baby-names/main/raw-data/names.zip";
/** "Common": at least this many US births since DICT_FROM, both sexes merged. */
const DICT_FROM = 1930;
const DICT_MIN_BIRTHS = 2000;

// --- arguments --------------------------------------------------------------------------------
const USAGE = "Usage: npm run people:survey [-- --no-llm] [--limit N] [--concurrency N] [--fetch-dict]";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const opts = { llm: true, limit: Infinity, concurrency: 8, fetchDict: false };
  const int = (flag: string, v: string | undefined) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < 0) fail(`${flag} needs a non-negative integer, got "${v ?? ""}"\n${USAGE}`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--no-llm") opts.llm = false;
    else if (a === "--limit") opts.limit = int(a, argv[++i]);
    else if (a === "--concurrency") opts.concurrency = Math.max(1, int(a, argv[++i]));
    else if (a === "--fetch-dict") opts.fetchDict = true;
    else if (a === "--help" || a === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else fail(`Unknown argument "${a}"\n${USAGE}`);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const fmt = (n: number) => n.toLocaleString("en-GB");
const sha256 = (s: string | Buffer) => crypto.createHash("sha256").update(s).digest("hex");

// --- the dictionary (net 4) ----------------------------------------------------------------------

async function fetchDict(): Promise<void> {
  let zip: Buffer | null = null;
  let source = "";
  const refused: string[] = [];
  for (const url of [SSA_OFFICIAL, SSA_MIRROR]) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (star people-survey)" } });
      const buf = Buffer.from(await res.arrayBuffer());
      if (res.ok && buf.subarray(0, 2).toString() === "PK") {
        zip = buf;
        source = url;
        break;
      }
      refused.push(`${new URL(url).host} ${res.status}`);
    } catch (e) {
      refused.push(`${new URL(url).host} ${(e as Error).message}`);
    }
  }
  if (!zip) fail(`--fetch-dict: no source answered with the zip (${refused.join("; ")})`);
  fs.mkdirSync(OUT, { recursive: true });
  const zipPath = path.join(OUT, "names.zip");
  fs.writeFileSync(zipPath, zip);
  const entries = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" })
    .split("\n")
    .filter((f) => /^yob\d{4}\.txt$/.test(f));
  const totals = new Map<string, number>();
  let maxYear = 0;
  for (const f of entries) {
    const year = Number(f.slice(3, 7));
    maxYear = Math.max(maxYear, year);
    if (year < DICT_FROM) continue;
    const text = execFileSync("unzip", ["-p", zipPath, f], { encoding: "utf8", maxBuffer: 64 << 20 });
    for (const line of text.split(/\r?\n/)) {
      const [name, , count] = line.split(",");
      if (!name || !count) continue;
      const k = name.toLowerCase();
      totals.set(k, (totals.get(k) ?? 0) + Number(count));
    }
  }
  const names = [...totals].filter(([k, c]) => c >= DICT_MIN_BIRTHS && k.length >= 2).map(([k]) => k).sort();
  const header = [
    "# given-names.txt: common US given names, lowercase, one per line (people-survey net 4).",
    `# source: US SSA national baby names (names.zip, public domain), fetched from ${source}`,
    `# fetched: ${new Date().toISOString().slice(0, 10)}; zip sha256 ${sha256(zip)}; years ${DICT_FROM}–${maxYear}${refused.length ? `; refused first: ${refused.join(", ")}` : ""}`,
    `# filter: at least ${DICT_MIN_BIRTHS} births over those years (both sexes merged), 2+ letters`,
    `# count: ${names.length}`,
  ];
  fs.writeFileSync(DICT, `${header.join("\n")}\n${names.join("\n")}\n`);
  fs.unlinkSync(zipPath);
  console.log(`dictionary: ${fmt(names.length)} names (${fmt(totals.size)} seen since ${DICT_FROM}) from ${new URL(source).host}`);
}

function loadDict(): Set<string> {
  if (!fs.existsSync(DICT)) {
    console.warn(`WARN ${DICT} is missing, so net 4 (dictionary) is off. Run with --fetch-dict.`);
    return new Set();
  }
  return new Set(
    fs
      .readFileSync(DICT, "utf8")
      .split("\n")
      .filter((l) => l && !l.startsWith("#"))
  );
}

// --- surfaces and documents -----------------------------------------------------------------------

const SURFACES = [
  "sessions",
  "projects",
  "chunks",
  "kg",
  "atlas",
  "knowledge_db",
  "db_other",
  "db_ident",
  "sources",
  "knowledge",
  "help",
  "config",
  "tracked",
  "history",
  "history_paths",
  "commits",
] as const;
type Surface = (typeof SURFACES)[number];
const SI = Object.fromEntries(SURFACES.map((s, i) => [s, i])) as Record<Surface, number>;

interface Doc {
  surface: Surface;
  where: string;
  text: string;
  /** A slug, path, key or hash rather than prose: nets 1–3 skip it; hits go in their own section. */
  ident: boolean;
  /** Git-derived text (git sessions, branches, refs, commit messages): feeds net 2. */
  git?: boolean;
  /** The tracked path, for the history-rewrite section. */
  paths?: string[];
  commit?: string;
}

/** Prose columns. Every other string column of a scanned table is an identifier. */
const PROSE: Record<string, string[]> = {
  sessions: ["title", "summary", "decisions", "remaining_work", "resumption", "changes", "headline", "value_bullets", "branch"],
  projects: ["name", "description", "readme_excerpt", "tagline", "overview", "category"],
  knowledge: ["title", "content"],
  chunks: ["text"],
  kg_nodes: ["name", "description"],
  kg_aliases: ["surface"],
  kg_mentions: ["quote"],
  kg_raw: ["json"],
  atlas_clusters: ["label", "description"],
};

function surfaceOfTable(t: string): Surface {
  if (t === "sessions" || t === "projects" || t === "chunks") return t;
  if (t === "knowledge") return "knowledge_db";
  if (t.startsWith("kg_")) return "kg";
  if (t.startsWith("atlas_")) return "atlas";
  return "db_other";
}

function openDb(): Database.Database {
  const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
  loadVec(db);
  return db;
}

interface DbScan {
  docs: Doc[];
  tables: number;
  columns: number;
  identColumns: string[];
  sessions: { id: number; text: string; source: string }[];
  projects: { id: number; text: string }[];
  ingestedFiles: Set<string>;
  techWords: Set<string>;
}

function sessionLlmText(r: Record<string, unknown>): string {
  const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const list = (v: unknown): string => {
    const raw = s(v);
    if (!raw) return "";
    try {
      const j = JSON.parse(raw) as unknown;
      if (Array.isArray(j)) {
        return j
          .map((x) => (typeof x === "string" ? x : x && typeof x === "object" ? Object.values(x).join(" — ") : ""))
          .filter(Boolean)
          .map((x) => `- ${x}`)
          .join("\n");
      }
    } catch {
      /* not JSON: keep the raw text */
    }
    return raw;
  };
  const parts: [string, string][] = [
    ["Title", s(r.title)],
    ["Branch", s(r.branch)],
    ["Headline", s(r.headline)],
    ["Value bullets", list(r.value_bullets)],
    ["Summary", s(r.summary)],
    ["Decisions", s(r.decisions)],
    ["Remaining work", s(r.remaining_work)],
    ["Resumption", s(r.resumption)],
    ["Changes", list(r.changes)],
  ];
  return parts
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}:\n${v}`)
    .join("\n\n");
}

function scanDb(): DbScan {
  const db = openDb();
  const master = db.prepare(`SELECT name, sql FROM sqlite_master WHERE type='table'`).all() as { name: string; sql: string | null }[];
  const virtual = master.filter((t) => /CREATE\s+VIRTUAL\s+TABLE/i.test(t.sql ?? "")).map((t) => t.name);
  const skip = (name: string) =>
    name.startsWith("sqlite_") || virtual.some((v) => name === v || name.startsWith(`${v}_`));
  const out: DbScan = {
    docs: [],
    tables: 0,
    columns: 0,
    identColumns: [],
    sessions: [],
    projects: [],
    ingestedFiles: new Set(),
    techWords: new Set(),
  };
  for (const { name: table } of master) {
    if (skip(table)) continue;
    out.tables++;
    const cols = (db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string; type: string; pk: number }[]).filter(
      (c) => !/INT|REAL|FLOA|DOUB|BLOB/i.test(c.type)
    );
    if (!cols.length) continue;
    const pk = (db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string; pk: number }[]).find((c) => c.pk === 1)?.name;
    const idExpr = pk ? `"${pk}"` : "rowid";
    const rows = db.prepare(`SELECT ${idExpr} AS __id, ${cols.map((c) => `"${c.name}"`).join(", ")} FROM "${table}"`).all() as Record<string, unknown>[];
    for (const c of cols) {
      out.columns++;
      const ident = !(PROSE[table] ?? []).includes(c.name);
      if (ident) out.identColumns.push(`${table}.${c.name}`);
      const surface: Surface = ident ? "db_ident" : surfaceOfTable(table);
      for (const r of rows) {
        const v = r[c.name];
        if (typeof v !== "string" || !v) continue;
        const git = table === "sessions" && (c.name === "branch" || r.source === "git");
        out.docs.push({ surface, where: `${table}.${c.name}#${r.__id}`, text: v, ident, git });
      }
    }
  }
  const sessions = db.prepare(`SELECT * FROM sessions ORDER BY id`).all() as Record<string, unknown>[];
  // `source` isn't among the selected columns above for every row shape, so mark git rows here.
  const gitIds = new Set(sessions.filter((r) => r.source === "git").map((r) => String(r.id)));
  for (const d of out.docs) if (d.where.startsWith("sessions.") && gitIds.has(d.where.split("#")[1])) d.git = true;
  out.sessions = sessions.map((r) => ({ id: Number(r.id), text: sessionLlmText(r), source: String(r.source ?? "") }));
  for (const r of sessions) if (typeof r.file_path === "string") out.ingestedFiles.add(r.file_path);
  const projects = db.prepare(`SELECT id, name, description, readme_excerpt, tagline, overview FROM projects ORDER BY id`).all() as Record<string, unknown>[];
  out.projects = projects.map((r) => ({
    id: Number(r.id),
    text: ["name", "tagline", "description", "readme_excerpt", "overview"]
      .map((k) => (typeof r[k] === "string" && r[k] ? `${k}: ${r[k]}` : ""))
      .filter(Boolean)
      .join("\n\n"),
  }));
  // What is known to be software, for the class proposal (never for the rule).
  const slugs = db.prepare(`SELECT slug, name FROM projects`).all() as { slug: string; name: string }[];
  for (const p of slugs) for (const w of `${p.slug} ${p.name}`.toLowerCase().split(/[\s_./-]+/)) if (w.length > 1) out.techWords.add(w);
  const nodes = db
    .prepare(`SELECT name FROM kg_nodes WHERE type IN ('Technology','ExternalSystem','Project') AND name NOT LIKE '% %'`)
    .all() as { name: string }[];
  for (const n of nodes) out.techWords.add(n.name.toLowerCase());
  db.close();
  return out;
}

interface PortfolioConfig {
  roots: { label: string; path: string }[];
  skipEntries: string[];
  gitAuthors?: string[];
}
const portfolio = JSON.parse(fs.readFileSync("config/portfolio.json", "utf8")) as PortfolioConfig;

/** scripts/ingest.ts's walk: each project's `.planning/sessions/*.md`, never `*.local.md`. */
function sourceDocs(ingested: Set<string>): { docs: Doc[]; uningested: string[] } {
  const docs: Doc[] = [];
  const uningested: string[] = [];
  for (const root of portfolio.roots) {
    if (!fs.existsSync(root.path)) continue;
    for (const entry of fs.readdirSync(root.path, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || portfolio.skipEntries.includes(entry.name)) continue;
      const dir = path.join(root.path, entry.name, ".planning", "sessions");
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir).sort()) {
        if (!f.endsWith(".md") || f.endsWith(".local.md")) continue;
        const file = path.join(dir, f);
        let text: string;
        try {
          text = fs.readFileSync(file, "utf8");
        } catch {
          continue;
        }
        docs.push({ surface: "sources", where: `source:${root.label}/${entry.name}/${f}`, text, ident: false });
        docs.push({ surface: "db_ident", where: `source-path:${root.label}/${entry.name}/${f}`, text: `${entry.name}/${f}`, ident: true });
        if (!ingested.has(file)) uningested.push(file);
      }
    }
  }
  return { docs, uningested };
}

// --- git ---------------------------------------------------------------------------------------------

interface GitObject {
  sha: string;
  type: string;
  data: Buffer;
}

function git(args: string[], input?: string | Buffer): Buffer {
  return execFileSync("git", args, { input, maxBuffer: 1 << 30 });
}

function readAllObjects(): GitObject[] {
  const list = git(["cat-file", "--batch-all-objects", "--batch-check=%(objectname) %(objecttype)"])
    .toString()
    .trim()
    .split("\n")
    .map((l) => l.split(" "))
    .filter(([, t]) => t === "blob" || t === "commit");
  const buf = git(["cat-file", "--batch"], list.map(([s]) => s).join("\n") + "\n");
  const out: GitObject[] = [];
  let at = 0;
  while (at < buf.length) {
    const nl = buf.indexOf(10, at);
    const [sha, type, size] = buf.subarray(at, nl).toString().split(" ");
    const start = nl + 1;
    const end = start + Number(size);
    out.push({ sha, type, data: buf.subarray(start, end) });
    at = end + 1;
  }
  return out;
}

const isBinary = (b: Buffer) => b.subarray(0, 8000).includes(0);

interface GitScan {
  docs: Doc[];
  commits: { sha: string; message: string; reachable: boolean }[];
  mdBlobs: { sha: string; paths: string[]; text: string }[];
  accounts: { name: string; where: string }[];
  counts: { blobs: number; binary: number; commits: number; unreachable: number; paths: number; tracked: number };
}

function scanGit(): GitScan {
  const pathsOf = new Map<string, Set<string>>();
  for (const line of git(["rev-list", "--all", "--reflog", "--objects"]).toString().split("\n")) {
    const sp = line.indexOf(" ");
    if (sp < 0) continue;
    const sha = line.slice(0, sp);
    const p = line.slice(sp + 1);
    if (!pathsOf.has(sha)) pathsOf.set(sha, new Set());
    pathsOf.get(sha)!.add(p);
  }
  const reachable = new Set(git(["rev-list", "--all"]).toString().trim().split("\n"));
  const head = new Map<string, string>(); // path → blob sha at HEAD
  for (const line of git(["ls-files", "-s", "-z"]).toString().split("\0")) {
    const m = line.match(/^\d+ ([0-9a-f]+) \d+\t(.+)$/);
    if (m) head.set(m[2], m[1]);
  }
  const objects = readAllObjects();
  const byShaText = new Map<string, string>();
  const out: GitScan = {
    docs: [],
    commits: [],
    mdBlobs: [],
    accounts: [],
    counts: { blobs: 0, binary: 0, commits: 0, unreachable: 0, paths: 0, tracked: 0 },
  };
  for (const o of objects) {
    if (o.type === "blob") {
      out.counts.blobs++;
      if (isBinary(o.data)) {
        out.counts.binary++;
        continue;
      }
      const text = o.data.toString("utf8");
      byShaText.set(o.sha, text);
      const paths = [...(pathsOf.get(o.sha) ?? [])];
      const label = paths.length ? paths.slice(0, 2).join(", ") + (paths.length > 2 ? ` +${paths.length - 2}` : "") : "(unreachable)";
      out.docs.push({ surface: "history", where: `blob:${o.sha.slice(0, 10)} ${label}`, text, ident: false, paths });
      if (paths.some((p) => p.endsWith(".md")) || (!paths.length && /^#\s/m.test(text))) out.mdBlobs.push({ sha: o.sha, paths, text });
    } else {
      out.counts.commits++;
      const text = o.data.toString("utf8");
      const blank = text.indexOf("\n\n");
      const headers = text.slice(0, blank);
      const message = text.slice(blank + 2);
      const isReachable = reachable.has(o.sha);
      if (!isReachable) out.counts.unreachable++;
      out.commits.push({ sha: o.sha, message, reachable: isReachable });
      out.docs.push({ surface: "commits", where: `commit:${o.sha.slice(0, 10)}${isReachable ? "" : " (unreachable)"}`, text: message, ident: false, git: true, commit: o.sha });
      for (const m of headers.matchAll(/^(?:author|committer) (.+?) <([^>]*)>/gm)) out.accounts.push({ name: m[1], where: `commit:${o.sha.slice(0, 10)} ${m[0].split(" ")[0]}` });
      for (const m of message.matchAll(/^[A-Za-z-]+-by:\s*(.+?)\s*<([^>]*)>/gim)) out.accounts.push({ name: m[1], where: `commit:${o.sha.slice(0, 10)} trailer` });
    }
  }
  // Every path ever, as an identifier doc (a name in a file name survives any content rewrite).
  const allPaths = new Set<string>();
  for (const ps of pathsOf.values()) for (const p of ps) allPaths.add(p);
  out.counts.paths = allPaths.size;
  for (const p of allPaths) out.docs.push({ surface: "history_paths", where: `path:${p}`, text: p, ident: true, paths: [p] });
  for (const ref of git(["for-each-ref", "--format=%(refname)"]).toString().trim().split("\n")) {
    if (ref) out.docs.push({ surface: "history_paths", where: `ref:${ref}`, text: ref, ident: true, git: true });
  }
  // HEAD's tracked files, by area: knowledge/, help_content/, config/, and the rest.
  for (const [p, sha] of head) {
    const text = byShaText.get(sha);
    if (text === undefined) continue;
    out.counts.tracked++;
    const surface: Surface = p.startsWith("knowledge/") ? "knowledge" : p.startsWith("help_content/") ? "help" : p.startsWith("config/") ? "config" : "tracked";
    out.docs.push({ surface, where: `${surface === "tracked" ? "file" : surface}:${p}`, text, ident: false, paths: [p] });
  }
  return out;
}

// --- candidates ------------------------------------------------------------------------------------

type Klass = "person" | "persona" | "public" | "kam" | "eponym" | "notPerson" | "ambiguous";

interface Sample {
  where: string;
  text: string;
}

interface Cand {
  key: string;
  kind: "name" | "handle";
  forms: Map<string, number>;
  nets: Set<number>;
  netHits: number[];
  samples: Sample[];
  sampleWhere: Set<string>;
  llm: { docs: number; sessions: number; notInText: number; kinds: Record<string, number>; roles: Map<string, number> };
  occ: number[];
  docs: number[];
  cap: number;
  capMid: number;
  lower: number;
  upper: number;
  eponymCtx: number;
  roleCtx: Map<string, number>;
  emailKept: number;
  /** Where a handle came from: email, ssh, username, dotted, at (net 2); poss, verb (net 3). */
  acct: Set<string>;
  verbHits: number;
  dictSamples: { doc: number; at: number; len: number; mid: boolean }[];
}

const cands = new Map<string, Cand>();

function cand(key: string, kind: Cand["kind"]): Cand {
  let c = cands.get(key);
  if (!c) {
    c = {
      key,
      kind,
      forms: new Map(),
      nets: new Set(),
      netHits: [0, 0, 0, 0, 0, 0],
      samples: [],
      sampleWhere: new Set(),
      llm: { docs: 0, sessions: 0, notInText: 0, kinds: {}, roles: new Map() },
      occ: SURFACES.map(() => 0),
      docs: SURFACES.map(() => 0),
      cap: 0,
      capMid: 0,
      lower: 0,
      upper: 0,
      eponymCtx: 0,
      roleCtx: new Map(),
      emailKept: 0,
      acct: new Set(),
      verbHits: 0,
      dictSamples: [],
    };
    cands.set(key, c);
  }
  return c;
}

/** A sentence-ish window around [start, end), whitespace collapsed. */
function sentenceAt(text: string, start: number, end: number, pad = 140): string {
  let a = start;
  while (a > 0 && start - a < pad && text[a - 1] !== "\n" && !(/[.!?]/.test(text[a - 1]) && /\s/.test(text[a] ?? ""))) a--;
  let b = end;
  while (b < text.length && b - end < pad && text[b] !== "\n" && !(/[.!?]/.test(text[b]) && /\s|$/.test(text[b + 1] ?? ""))) b++;
  if (b < text.length && /[.!?]/.test(text[b])) b++;
  const body = text.slice(a, b).replace(/\s+/g, " ").trim();
  return `${a > 0 && start - a >= pad ? "…" : ""}${body}${b - end >= pad ? "…" : ""}`;
}

function addSample(c: Cand, where: string, text: string) {
  if (c.samples.length >= 3 || c.sampleWhere.has(where)) return;
  c.sampleWhere.add(where);
  c.samples.push({ where, text });
}

/** Common capitalised words that the context nets would otherwise catch at sentence starts and in headings. */
const STOP = new Set(
  `the this that these those there then than when where what which who whom whose why how it its we our us you your he she they them their i me my
  a an and or but if so also all any each every no not yes now new old next last first second third final other another some such same both either
  here just only very more most less least many much few one two three four five six seven eight nine ten
  add added adds adding fix fixed fixes update updated updates remove removed use used uses using make made build built run ran runs test tests tested
  set get got let see saw keep kept move moved rename renamed create created delete deleted write wrote read check checked verify verified
  session sessions summary decision decisions changes change notes note status done todo phase step steps plan plans project projects data user users
  admin server client app page pages api file files issue issues bug bugs feature features task tasks work working today yesterday tomorrow
  monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december
  after before during while since until because though although however therefore instead otherwise meanwhile
  see per via with without within from into onto upon about above below under over between across through
  please thanks thank okay ok hi hello dear regards cheers best
  would could should might must shall can will may`.split(/\s+/).filter(Boolean)
);
/** Capitalised words above that are also given names stay catchable. */
for (const w of ["will", "may", "june", "april", "august"]) STOP.delete(w);

const ACRONYMS = new Set(
  `API APIS UI UX PR PRS CI CD DB LLM LLMS AI ML JS TS CSS SQL URL URI ID IDS OK QA VM OS IP DNS SSH TLS SSL HTTP GPU CPU RAM SSD JWT CLI SDK MCP RAG KG
  IT HR UK US EU AWS GCP MVP POC ETA TBD FAQ PDF CSV JSON YAML XML HTML NPM RRF BM FTS WAL MB GB KB TB UTC BST GMT SSO SAML OIDC LDAP AD MS ORM
  CMS CRM ERP SLA KPI OKR ROI SEO CTA CDN DOM SPA SSR SSG ISR PWA RSC TSX JSX SVG PNG JPG GIF MP MP3 MP4 WAV TTS STT ASR VAD NLP OCR GPT RL SFT DPO
  RLHF LORA MLX VPN LAN WAN NAT TCP UDP SMTP IMAP FTP SFTP SCP GIT PHP ASP SQLITE WSL IDE VS CPP ARM USB HDMI NFS SMB ZFS RAID LTS EOL RC GA
  AM PM CET CEST PST EST IST NY LA SF DC ISO RFC TODO FIXME NB PS FYI ASAP EOD COB WIP LGTM TLDR AKA IE EG ETC VS NO YES ON OFF RO RW TTL
  CRUD REST RPC GRPC SSE WS WSS CORS CSRF XSS SQLI CVE OWASP MFA OTP TOTP IAM RBAC ACL PII GDPR DPA NDA SOW RFP RFQ PO UAT SIT DEV PROD QA
  THE AND FOR NOT BUT ALL ANY NEW OLD TOP END KEY MAX MIN AVG SUM CEO CIO CPO CTO COO CFO CISO DBA PMO VP SVP EVP GM MD BA SME PO SM
  GET PUT POST SET ONE OR IBM`.split(/\s+/).filter(Boolean)
);

const WORD = new RegExp("[\\p{L}][\\p{L}\\p{M}\\p{N}]*", "gu");
const NAME = "\\p{Lu}[\\p{Ll}\\p{M}]+(?:[-'’]?\\p{Lu}[\\p{Ll}\\p{M}]+)?";
const FULL = `${NAME}(?:[ \\t]+${NAME})?`;
const ci = (w: string) => w.replace(/^([a-z])/, (_, c: string) => `[${c}${c.toUpperCase()}]`);
const alt = (ws: string[]) => ws.map((w) => ci(w).replace(/ /g, "\\s+")).join("|");

const BEFORE = alt([
  "with", "asked", "per", "by", "sent to", "thanks to", "thank", "thanked", "told", "emailed", "messaged", "pinged", "ping", "cc",
  "met", "meeting with", "call with", "according to", "handed to", "assigned to", "reviewed by", "approved by", "owned by", "led by",
  "from", "and", "for", "invited", "introduced", "hired", "interviewed", "paired with", "spoke to", "spoke with", "talked to", "heard from",
]);
const AFTER = [
  "said", "says", "approved", "to review", "will", "would", "suggested", "asked", "wants", "wanted", "mentioned", "confirmed", "noted",
  "reported", "requested", "agreed", "proposed", "recommended", "raised", "flagged", "shared", "sent", "reviewed", "explained", "thinks",
  "thought", "feels", "prefers", "pointed out", "replied", "responded", "decided", "joined", "left", "is the", "is a", "is our", "was the",
  "was a", "was our", "has", "had", "needs", "needed", "can", "could", "should", "does", "did", "owns", "leads", "runs", "built", "wrote",
  "created", "presented", "demoed", "signed off", "complained", "liked", "loved", "hated", "noticed", "found", "spotted", "caught",
].join("|").replace(/ /g, "\\s+");
const ROLE_WORDS = [
  "colleague", "client", "manager", "boss", "facilitator", "reviewer", "stakeholder", "customer", "developer", "engineer", "designer",
  "architect", "analyst", "consultant", "contractor", "director", "CEO", "CTO", "CIO", "COO", "PM", "lead", "founder", "partner", "friend",
  "wife", "husband", "son", "daughter", "sponsor", "owner", "tester", "user", "admin", "intern", "mentor", "coach", "teacher", "student",
  "author", "presenter", "speaker", "host", "attendee", "participant", "member", "player", "character", "persona", "judge", "candidate",
];
const TITLES = "Mr\\.?|Mrs\\.?|Ms\\.?|Miss|Dr\\.?|Prof\\.?|Sir|Dame|Lord|Lady";

const NET1: { re: RegExp; label: string }[] = [
  { re: new RegExp(`(?<![\\p{L}\\p{N}_.])(${FULL})['’]s(?![\\p{L}])`, "gu"), label: "possessive" },
  { re: new RegExp(`(?<![\\p{L}])(?:${BEFORE})\\s+(${FULL})(?![\\p{L}\\p{N}.(_-])`, "gu"), label: "before" },
  { re: new RegExp(`(?<![\\p{L}\\p{N}_.])(${FULL})\\s+(?:${AFTER})(?![\\p{L}])`, "gu"), label: "after" },
  { re: new RegExp(`^[ \\t>*+\\-]*(?:\\*\\*|__)?(${FULL})(?:\\*\\*|__)?[ \\t]*:[ \\t]+\\S`, "gmu"), label: "speaker" },
  { re: new RegExp(`(?<![\\p{L}])(${FULL})\\s+(?:and|&)\\s+I(?![\\p{L}])`, "gu"), label: "and-i" },
  { re: new RegExp(`(?<![\\p{L}])[Mm]e\\s+and\\s+(${FULL})(?![\\p{L}])`, "gu"), label: "and-i" },
  { re: new RegExp(`(?<![\\p{L}])(?:${ROLE_WORDS.map(ci).join("|")})s?[,:]?\\s+(${FULL})(?![\\p{L}\\p{N}.(_-])`, "gu"), label: "role-word" },
  { re: new RegExp(`(?<![\\p{L}])(?:${TITLES})\\s+(${FULL})`, "gu"), label: "title" },
];
/** "A, B and C" / "A/B/C": each capitalised single word of a list of 3+. */
const LIST_RE = new RegExp(`(?<![\\p{L}\\p{N}_.])(${NAME})((?:\\s*[,/]\\s*${NAME}){1,8})(?:,?\\s+(?:and|&)\\s+(${NAME}))?(?![\\p{L}\\p{N}_./])`, "gu");
const AT_RE = /(?<![\w.@/+-])@([A-Za-z][\w.-]*[A-Za-z0-9]|[A-Za-z])(?![\w(/@-])/g;
const CSS_AT = new Set(
  "media import apply tailwind layer keyframes font-face supports container theme utility variant plugin source config reference custom-variant property page charset namespace screen".split(" ")
);

const HANDLE = "[A-Z]{2,3}";
/** Net 3 keeps to verbs and prepositions that take a person: "GET will" and "by PR" are code and process. */
const BEFORE_PERSON = alt([
  "with", "asked", "thanks to", "thank", "thanked", "told", "emailed", "messaged", "pinged", "ping", "cc", "met", "meeting with",
  "call with", "according to", "reviewed by", "approved by", "spoke to", "spoke with", "talked to", "heard from", "paired with", "invited",
]);
const AFTER_PERSON = [
  "said", "says", "approved", "suggested", "asked", "wants", "wanted", "mentioned", "confirmed", "agreed", "proposed", "recommended",
  "raised", "flagged", "reviewed", "explained", "thinks", "thought", "feels", "prefers", "pointed out", "replied", "responded",
  "signed off", "complained", "liked", "noticed", "told", "emailed", "messaged",
].join("|").replace(/ /g, "\\s+");
const NET3: RegExp[] = [
  new RegExp(`(?<![\\w.])(${HANDLE})['’]s(?![\\w])`, "g"),
  // …and the handle must end the phrase: "with LM Studio" and "with KNN search" are compounds, not people.
  new RegExp(`(?<![\\p{L}])(?:${BEFORE_PERSON})\\s+(${HANDLE})(?=\\s*(?:[,.;:!?)\\]]|$)|\\s+(?:and|to|about|on|that|who|in|at|for|over|re)\\s)`, "gu"),
  new RegExp(`(?<![\\w.])(${HANDLE})\\s+(?:${AFTER_PERSON})(?![\\w])`, "g"),
  new RegExp(`(?<![\\w.])(${HANDLE})\\s+(?:and|&)\\s+I(?![\\w])`, "g"),
  new RegExp(`^[ \\t>*+\\-]*(?:\\*\\*)?(${HANDLE})(?:\\*\\*)?[ \\t]*:[ \\t]+\\S`, "gm"),
  new RegExp(`(?<![\\w.@/])@(${HANDLE})(?![\\w(/-])`, "g"),
];

const NET2_SPEAKER: RegExp[] = [
  new RegExp(`SPEAKER_\\d+\\s*(?:=|:|→|->|is|as)\\s*[\`"']?(${FULL})`, "gu"),
  new RegExp(`(${FULL})[\`"']?\\s*(?:=|→|->|\\()\\s*SPEAKER_\\d+`, "gu"),
  new RegExp(`[Ss]peaker(?:\\s*\\d+)?\\s*[:=(]\\s*[\`"']?(${FULL})`, "gu"),
  new RegExp(`(?<![\\p{L}])(?:[Mm]attermost|MM|[Ss]lack|[Tt]eams|[Dd]iscord)\\s+(?:user|username|handle|account|DM|message)?\\s*[:(]?\\s*@?([A-Za-z][\\w.-]{1,30})`, "gu"),
];
const USERNAME_RE =
  /(?<![\w])(?:[Uu]ser(?:name)?|[Ll]ogin|[Aa]ccount|[Hh]andle|[Aa]uthor|[Oo]wner|[Aa]ssignee|[Rr]eviewer|[Rr]eporter)s?\s*[:=]\s*[`"']?@?([A-Za-z][\w.-]{1,30})/g;
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])([A-Za-z0-9._%+-]+)@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})(?![A-Za-z0-9-])/g;
/** A dotless ssh target, only where it is one: after ssh:// or an ssh / scp / rsync command. */
const SSH_RE = /(?:ssh:\/\/|\b(?:ssh|scp|rsync)\s+(?:-\S+\s+)*)([A-Za-z][\w.-]*)@([A-Za-z][\w-]*)(?=[:/`\s]|$)/g;
const DOTTED_RE = /(?<![\w.@/-])([a-z]{2,})[._]([a-z]{2,})(?![\w.(/@-])/g;
const GENERIC_MAILBOX = new Set(
  "support info hello sales contact team help hi mail office admin webmaster postmaster security privacy billing accounts jobs careers press news newsletter marketing dev devs ops it hr service services notifications alerts example you me name email user username someone somebody".split(" ")
);
const CODEY = new Set(
  "js ts md log json yml yaml txt py sh env map get set push pop then catch find filter length name value type id ts tsx jsx css html src dist lib bin io com net org dev app api db sql md mdx lock toml ini cfg conf".split(" ")
);

function normName(raw: string): string | null {
  const s = raw
    .replace(/[*_`"“”‘]+/g, "")
    .replace(/['’]s$/i, "")
    .replace(/\s+et\s+al\.?$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length < 2 || s.length > 40 || !/\p{L}/u.test(s)) return null;
  const words = s.split(" ");
  if (words.length > 3) return null;
  if (words.every((w) => STOP.has(w.toLowerCase()))) return null;
  // Drop a leading stop word ("The Jane" never happens; "Also Jane" does at sentence starts).
  if (words.length > 1 && STOP.has(words[0].toLowerCase())) return normName(words.slice(1).join(" "));
  if (words.length > 1 && STOP.has(words[words.length - 1].toLowerCase())) return normName(words.slice(0, -1).join(" "));
  return s;
}

function hitName(net: number, raw: string, doc: Doc, text: string, start: number, end: number) {
  const s = normName(raw);
  if (!s) return;
  const c = cand(s.toLowerCase(), "name");
  c.forms.set(s, (c.forms.get(s) ?? 0) + 1);
  c.nets.add(net);
  c.netHits[net]++;
  addSample(c, doc.where, sentenceAt(text, start, end));
}

function hitHandle(net: number, raw: string, doc: Doc, text: string, start: number, end: number, src = "") {
  if (raw.length < 2 || raw.length > 40) return;
  const c = cand(`h:${raw}`, "handle");
  if (src) c.acct.add(src);
  if (src === "verb") c.verbHits++;
  c.forms.set(raw, (c.forms.get(raw) ?? 0) + 1);
  c.nets.add(net);
  c.netHits[net]++;
  addSample(c, doc.where, sentenceAt(text, start, end));
}

/** Nets 1–3 over one document. */
function runPatternNets(doc: Doc, dict: Set<string>) {
  const t = doc.text;
  if (!doc.ident) {
    for (const { re } of NET1) for (const m of t.matchAll(re)) hitName(1, m[1], doc, t, m.index!, m.index! + m[0].length);
    for (const m of t.matchAll(LIST_RE)) {
      const names = [m[1], ...m[2].split(/[,/]/).map((x) => x.trim()), m[3]].filter((x): x is string => !!x);
      if (names.length < 3) continue;
      for (const n of names) hitName(1, n, doc, t, m.index!, m.index! + m[0].length);
    }
    for (const m of t.matchAll(AT_RE)) {
      const h = m[1];
      if (CSS_AT.has(h.toLowerCase())) continue;
      hitHandle(1, h, doc, t, m.index!, m.index! + m[0].length, "at");
    }
    NET3.forEach((re, i) => {
      for (const m of t.matchAll(re)) {
        if (ACRONYMS.has(m[1])) continue;
        // "PRD's" and "QBR's" are how documents talk about acronyms: a possessive alone is weak evidence.
        hitHandle(3, m[1], doc, t, m.index!, m.index! + m[0].length, i === 0 ? "poss" : "verb");
      }
    });
    for (const re of NET2_SPEAKER) for (const m of t.matchAll(re)) hitName(2, m[1], doc, t, m.index!, m.index! + m[0].length);
    for (const m of t.matchAll(USERNAME_RE)) {
      const u = m[1].replace(/[.-]+$/, "");
      if (/^[A-Z][a-z]+$/.test(u)) hitName(2, u, doc, t, m.index!, m.index! + m[0].length);
      else if (/[a-z]/.test(u) && !STOP.has(u.toLowerCase())) hitHandle(2, u, doc, t, m.index!, m.index! + m[0].length, "username");
    }
  }
  // Accounts appear in identifiers and paths as well as prose.
  for (const m of t.matchAll(EMAIL_RE)) {
    const local = m[1];
    const kept = classifyDomain(m[2]) === "exempt" || GENERIC_LOCAL_PARTS.includes(local.toLowerCase());
    if (GENERIC_LOCAL_PARTS.includes(local.toLowerCase()) || GENERIC_MAILBOX.has(local.toLowerCase())) continue;
    hitHandle(2, local, doc, t, m.index!, m.index! + m[0].length, "email");
    if (kept) cand(`h:${local}`, "handle").emailKept++;
    for (const part of local.split(/[._+-]|\d+/)) {
      if (part.length >= 2 && dict.has(part.toLowerCase())) hitName(2, part[0].toUpperCase() + part.slice(1).toLowerCase(), doc, t, m.index!, m.index! + m[0].length);
    }
  }
  for (const m of t.matchAll(SSH_RE)) {
    if (/^\d/.test(m[2]) || /^(latest|stable|next|beta|alpha|canary|rc)$/.test(m[2])) continue;
    if (GENERIC_LOCAL_PARTS.includes(m[1].toLowerCase()) || m[1].length > 20) continue;
    hitHandle(2, m[1], doc, t, m.index!, m.index! + m[0].length, "ssh");
  }
  for (const m of t.matchAll(DOTTED_RE)) {
    if (!dict.has(m[1]) || CODEY.has(m[2]) || CODEY.has(m[1])) continue;
    hitHandle(2, `${m[1]}.${m[2]}`, doc, t, m.index!, m.index! + m[0].length, "dotted");
    hitName(2, m[1][0].toUpperCase() + m[1].slice(1), doc, t, m.index!, m.index! + m[0].length);
  }
  if (doc.git) {
    // git-derived text: capitalised dictionary words, and dictionary tokens of a branch or ref name.
    for (const m of t.matchAll(WORD)) {
      const w = m[0];
      const lw = w.toLowerCase();
      if (!dict.has(lw) || STOP.has(lw)) continue;
      const branchy = doc.ident || doc.where.startsWith("sessions.branch");
      if (branchy || /^\p{Lu}\p{Ll}/u.test(w)) hitName(2, w[0].toUpperCase() + w.slice(1), doc, t, m.index!, m.index! + w.length);
    }
  }
}

// --- net 5: the LLM ----------------------------------------------------------------------------

interface LlmDoc {
  key: string;
  label: string;
  text: string;
  sha: string;
  isSession: boolean;
}

interface LlmPerson {
  name: string;
  kind: "real" | "fictional" | "public" | "unsure";
  role: string;
  quote: string;
}

interface CacheLine {
  key: string;
  sha: string;
  v: string;
  model: string;
  people: LlmPerson[];
  finish: string | null;
  at: string;
}

const LLM_SYSTEM = `You find the names of individual people in ONE text taken from a software developer's work log or repository. Reply with ONLY a JSON object {"people": [...]}: no prose, no markdown fences.

List every individual person the text names: first names, surnames, full names, nicknames, usernames and chat handles (e.g. "@jdoe"), initials used for a person (e.g. "JD"), speaker labels that carry a name, and names inside file names, paths, branch names or email addresses. Include the author or user if named, fictional characters and personas (a player character, a test persona, a sample user with a name), and public figures or authors who are cited.

Do NOT list companies, organisations, teams, products, software, libraries, AI models or assistants (e.g. Claude, Gemma, Copilot), bots, projects, places, or technical terms named after a person (e.g. "Levenshtein distance", "Bayesian").

For each person:
- "name": exactly as written in the text; one entry per distinct spelling
- "kind": "real" (a colleague, client, user, stakeholder, the author...), "fictional" (a persona, character or sample user), "public" (a public figure or cited author), or "unsure"
- "role": what they are to the work, as a short noun phrase such as "the facilitator", "a reviewer", "the client", "a Mattermost user", "the author", or "unknown"
- "quote": a verbatim excerpt of the text, at most 120 characters, that contains the name

If nobody is named, reply {"people": []}.`;

const LLM_SCHEMA = {
  type: "object",
  properties: {
    people: {
      type: "array",
      maxItems: 60,
      items: {
        type: "object",
        properties: {
          name: { type: "string", minLength: 1, maxLength: 80 },
          kind: { type: "string", enum: ["real", "fictional", "public", "unsure"] },
          role: { type: "string", maxLength: 80 },
          quote: { type: "string", maxLength: 200 },
        },
        required: ["name", "kind", "role", "quote"],
        additionalProperties: false,
      },
    },
  },
  required: ["people"],
  additionalProperties: false,
};
const RESPONSE_FORMAT = { type: "json_schema", json_schema: { name: "people_survey", strict: true, schema: LLM_SCHEMA } };

function splitParts(text: string): string[] {
  if (text.length <= LLM_PART_CHARS) return [text];
  const parts: string[] = [];
  let cur = "";
  for (const para of text.split(/\n{2,}/)) {
    if (cur && cur.length + para.length + 2 > LLM_PART_CHARS) {
      parts.push(cur);
      cur = "";
    }
    if (para.length > LLM_PART_CHARS) {
      for (let i = 0; i < para.length; i += LLM_PART_CHARS) parts.push(para.slice(i, i + LLM_PART_CHARS));
    } else cur = cur ? `${cur}\n\n${para}` : para;
  }
  if (cur) parts.push(cur);
  return parts;
}

function llmDocs(scan: DbScan, gs: GitScan, uningested: string[]): LlmDoc[] {
  const out: LlmDoc[] = [];
  const push = (key: string, label: string, text: string, isSession = false) => {
    if (!text.trim()) return;
    const parts = splitParts(text);
    parts.forEach((p, i) => {
      const k = parts.length > 1 ? `${key}#${i + 1}` : key;
      out.push({ key: k, label, text: p, sha: sha256(p), isSession });
    });
  };
  for (const s of scan.sessions) push(`session:${s.id}`, `session ${s.id}`, s.text, true);
  for (const p of scan.projects) push(`project:${p.id}`, `project ${p.id}`, p.text);
  for (const f of uningested) push(`file:${f}`, path.basename(f), fs.readFileSync(f, "utf8"));
  for (const b of gs.mdBlobs) push(`blob:${b.sha}`, b.paths[0] ?? "(unreachable)", b.text);
  for (const c of gs.commits) push(`commit:${c.sha}`, `commit ${c.sha.slice(0, 7)}`, c.message);
  return out;
}

function readCache(): Map<string, CacheLine> {
  const m = new Map<string, CacheLine>();
  if (!fs.existsSync(CACHE)) return m;
  for (const line of fs.readFileSync(CACHE, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line) as CacheLine;
      m.set(`${j.key}\0${j.sha}\0${j.v}`, j);
    } catch {
      /* a torn last line from an interrupted run: that doc is simply asked again */
    }
  }
  return m;
}

async function runLlm(docs: LlmDoc[]): Promise<{ replies: Map<string, CacheLine>; asked: number; failed: number; pending: number }> {
  const cache = readCache();
  const cacheKey = (d: LlmDoc) => `${d.key}\0${d.sha}\0${SURVEY_PROMPT_VERSION}`;
  const todo = docs.filter((d) => !cache.has(cacheKey(d)));
  const batch = opts.llm ? todo.slice(0, Number.isFinite(opts.limit) ? opts.limit : todo.length) : [];
  let asked = 0;
  let failed = 0;
  if (batch.length) {
    const ep: Endpoint = {
      baseUrl: (process.env.KG_LLM_URL || DEFAULT_URL).replace(/\/+$/, ""),
      model: process.env.KG_LLM_MODEL || DEFAULT_MODEL,
      apiKey: process.env.COPILOT_API_KEY,
    };
    if (!ep.apiKey) fail("COPILOT_API_KEY is not set (.env.local): net 5 needs Wanda. Use --no-llm for an offline report.");
    console.log(`llm: ${fmt(batch.length)} to ask (${fmt(docs.length - todo.length)} cached, concurrency ${opts.concurrency})`);
    fs.mkdirSync(OUT, { recursive: true });
    const started = Date.now();
    await pool(batch, opts.concurrency, async (d) => {
      const user = `Text (${d.isSession ? "a work-session log" : "a repository document"}):\n\n${d.text}`;
      try {
        let reply = await chatComplete(ep, LLM_SYSTEM, user, MAX_TOKENS, {
          temperature: 0,
          disableThinking: true,
          timeoutMs: TIMEOUT_MS,
          extra: { response_format: RESPONSE_FORMAT },
        });
        let parsed: { people?: LlmPerson[] } | null = null;
        try {
          parsed = parseJsonReply<{ people?: LlmPerson[] }>(reply.content);
        } catch {
          reply = await chatComplete(ep, LLM_SYSTEM, user, MAX_TOKENS * 2, {
            temperature: 0,
            disableThinking: true,
            timeoutMs: TIMEOUT_MS,
            extra: { response_format: RESPONSE_FORMAT },
          });
          parsed = parseJsonReply<{ people?: LlmPerson[] }>(reply.content);
        }
        const line: CacheLine = {
          key: d.key,
          sha: d.sha,
          v: SURVEY_PROMPT_VERSION,
          model: ep.model,
          people: Array.isArray(parsed.people) ? parsed.people : [],
          finish: reply.finishReason,
          at: new Date().toISOString(),
        };
        fs.appendFileSync(CACHE, `${JSON.stringify(line)}\n`);
        cache.set(cacheKey(d), line);
      } catch (e) {
        failed++;
        fs.appendFileSync(ERRORS, `${new Date().toISOString()} ${d.key} ${(e as Error).message.slice(0, 300)}\n`);
      }
      asked++;
      if (asked % 50 === 0 || asked === batch.length) {
        const secs = (Date.now() - started) / 1000;
        console.log(`llm: ${fmt(asked)}/${fmt(batch.length)} (${fmt(failed)} failed, ${secs.toFixed(0)} s)`);
      }
    });
  }
  const replies = new Map<string, CacheLine>();
  for (const d of docs) {
    const hit = cache.get(cacheKey(d));
    if (hit) replies.set(d.key, hit);
  }
  return { replies, asked, failed, pending: docs.length - replies.size };
}

function applyLlm(docs: LlmDoc[], replies: Map<string, CacheLine>) {
  for (const d of docs) {
    const r = replies.get(d.key);
    if (!r) continue;
    const seen = new Set<string>();
    for (const p of r.people) {
      const raw = (p.name ?? "").trim().replace(/^@/, "@");
      if (!raw) continue;
      const isHandle = raw.startsWith("@") || /^[A-Z]{2,4}$/.test(raw) || /^[a-z0-9]+[._][a-z0-9]+$/.test(raw);
      const bare = raw.replace(/^@/, "");
      const norm = isHandle ? bare : normName(raw) ?? raw.replace(/\s+/g, " ");
      const key = isHandle ? `h:${bare}` : norm.toLowerCase();
      const c = cand(key, isHandle ? "handle" : "name");
      c.forms.set(isHandle ? bare : norm, (c.forms.get(isHandle ? bare : norm) ?? 0) + 1);
      const inText = new RegExp(`(?<![\\p{L}\\p{N}])${bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, isHandle ? "u" : "iu").test(d.text);
      if (!inText) {
        // A name the model reported that the text doesn't contain: kept visible, never counted as evidence.
        c.llm.notInText++;
        c.nets.add(5);
        if (p.quote) addSample(c, `llm ${d.label} (name not in the text)`, p.quote.replace(/\s+/g, " ").trim().slice(0, 240));
        continue;
      }
      if (seen.has(key)) continue;
      seen.add(key);
      c.nets.add(5);
      c.netHits[5]++;
      c.llm.docs++;
      if (d.isSession) c.llm.sessions++;
      c.llm.kinds[p.kind] = (c.llm.kinds[p.kind] ?? 0) + 1;
      const role = (p.role ?? "").trim().toLowerCase().replace(/[.;,]+$/, "");
      if (role && role !== "unknown") c.llm.roles.set(role, (c.llm.roles.get(role) ?? 0) + 1);
      if (p.quote) addSample(c, `llm ${d.label}`, p.quote.replace(/\s+/g, " ").trim().slice(0, 240));
    }
  }
}

// --- counting pass (occurrences per surface; net 4) ----------------------------------------------

const EPONYM_NOUNS = new Set(
  "distance similarity algorithm algorithms law laws principle theorem filter transform index coefficient test score curve number method rule sort tree stemmer noise correction series distribution process chain blur heuristic matrix space encoding code sequence constant equation effect paradox rank ranking smoothing estimator bound conjecture lemma graph problem ratio".split(" ")
);
const ROLE_CTX = new Set(ROLE_WORDS.map((w) => w.toLowerCase()));

function atSentenceStart(t: string, i: number): boolean {
  let j = i - 1;
  while (j >= 0 && " \t*_\"'“‘([`".includes(t[j])) j--;
  if (j < 0) return true;
  return ".!?:\n#>|-•=/\\,;".includes(t[j]) && !(t[j] === "," || t[j] === ";");
}

function countAll(docs: Doc[], dict: Set<string>) {
  const single = new Set<string>();
  const multi = new Set<string>();
  const handles = new Set<string>();
  for (const c of cands.values()) {
    if (c.kind === "handle") handles.add(c.key.slice(2));
    else if (c.key.includes(" ")) multi.add(c.key);
    else single.add(c.key);
  }
  const handleTokens = [...handles].filter((h) => /^[\p{L}][\p{L}\p{N}]*$/u.test(h));
  const handleTokenSet = new Set(handleTokens);
  const handleOther = [...handles].filter((h) => !handleTokenSet.has(h));
  const otherRes = handleOther.map((h) => ({
    h,
    re: new RegExp(`(?<![\\p{L}\\p{N}_])${h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "gu"),
  }));
  const lastDoc = new Map<string, number>();
  const bump = (c: Cand, s: number, di: number) => {
    c.occ[s]++;
    const k = `${c.key}\0${s}`;
    if (lastDoc.get(k) !== di) {
      lastDoc.set(k, di);
      c.docs[s]++;
    }
  };
  docs.forEach((doc, di) => {
    const t = doc.text;
    const s = SI[doc.surface];
    const toks: { w: string; lw: string; at: number }[] = [];
    for (const m of t.matchAll(WORD)) toks.push({ w: m[0], lw: m[0].toLowerCase(), at: m.index! });
    for (let i = 0; i < toks.length; i++) {
      const { w, lw, at } = toks[i];
      if (handleTokenSet.has(w)) {
        const c = cands.get(`h:${w}`)!;
        bump(c, s, di);
      }
      const inDict = dict.has(lw);
      if (inDict || single.has(lw)) {
        const c = inDict && !cands.has(lw) ? cand(lw, "name") : cands.get(lw)!;
        if (inDict) {
          c.nets.add(4);
          c.netHits[4]++;
        }
        bump(c, s, di);
        const isCap = /^\p{Lu}\p{Ll}/u.test(w);
        const isUpper = w.length > 1 && w === w.toUpperCase();
        if (isCap) {
          c.cap++;
          c.forms.set(w, (c.forms.get(w) ?? 0) + 1);
        } else if (isUpper) c.upper++;
        else c.lower++;
        const mid = isCap && !doc.ident && !atSentenceStart(t, at);
        if (mid) c.capMid++;
        const next = toks[i + 1];
        if (isCap && next && EPONYM_NOUNS.has(next.lw) && /^\s+$/.test(t.slice(at + w.length, next.at))) c.eponymCtx++;
        const prev = toks[i - 1];
        if (isCap && prev && ROLE_CTX.has(prev.lw) && /^\s+$/.test(t.slice(prev.at + prev.w.length, at))) {
          c.roleCtx.set(prev.lw, (c.roleCtx.get(prev.lw) ?? 0) + 1);
        }
        if (c.dictSamples.length < 3 || (mid && c.dictSamples.some((x) => !x.mid))) {
          if (!c.dictSamples.some((x) => x.doc === di)) {
            if (c.dictSamples.length >= 3) c.dictSamples.splice(c.dictSamples.findIndex((x) => !x.mid), 1);
            c.dictSamples.push({ doc: di, at, len: w.length, mid });
          }
        }
      }
      for (const span of [2, 3]) {
        if (i + span > toks.length) continue;
        const group = toks.slice(i, i + span);
        const key = group.map((g) => g.lw).join(" ");
        if (!multi.has(key)) continue;
        let tight = true;
        for (let g = 1; g < span; g++) if (!/^[ \t]+$/.test(t.slice(group[g - 1].at + group[g - 1].w.length, group[g].at))) tight = false;
        if (!tight) continue;
        const c = cands.get(key)!;
        bump(c, s, di);
        if (/^\p{Lu}/u.test(group[0].w)) {
          c.cap++;
          if (!doc.ident && !atSentenceStart(t, group[0].at)) c.capMid++;
        } else c.lower++;
      }
    }
    for (const { h, re } of otherRes) {
      const c = cands.get(`h:${h}`)!;
      for (let n = t.match(re)?.length ?? 0; n > 0; n--) bump(c, s, di);
    }
  });
}

// --- classification ------------------------------------------------------------------------------

const NOT_PERSON_SEED = new Set(
  `claude gemma wanda marvin parakeet otter yoda llama qwen mistral siri alexa cortana jarvis ollama grok gemini copilot devin sage aurora nova luna
  echo ruby julia ada hugo django jenkins kafka hadoop jest rust swift dart elm crystal pascal haskell erlang ansible terraform sentry grafana
  prometheus kibana apollo athena hermes zeus titan atlas phoenix mercury juno iris orion vega lyra stella cassandra neo morpheus trinity
  alfred ella alice bob carol dave mallory trent oscar victor peggy walter heidi judy wendy faythe sybil grace hope faith joy
  chrome safari firefox opera edge brave arc vivaldi jasper mason chase hunter summer autumn winter spring august june april may
  will mark bill art guy max page rose lily ivy daisy holly heather hazel amber ruby pearl crystal jade ginger pepper candy
  star kam lance miles rich frank earl duke king prince queen baron major grant heath dale glen cliff rocky sandy stormy
  darwin kepler hubble newton tesla edison pascal turing lovelace hopper shannon nash knuth dijkstra linus`.split(/\s+/).filter(Boolean)
);
/** Seeds that are ALSO common given names: they only nudge the proposal, never override the LLM's evidence. */
const SEED_OVERRIDES_LLM = new Set(
  "claude gemma wanda marvin parakeet otter yoda llama qwen mistral siri alexa cortana jarvis ollama grok gemini copilot devin".split(" ")
);
const EPONYM_SEED = new Set(
  `levenshtein jaccard dijkstra bayes bayesian fourier gaussian gauss kalman pareto markov euclidean euclid hamming pearson spearman kendall
  poisson bernoulli boolean boole turing huffman lamport conway murphy parkinson goodhart hofstadter postel occam zipf benford welch
  newton kelvin celsius fahrenheit hertz doppler cartesian hilbert jacobi laplace lagrange nyquist kruskal bellman fulkerson knuth
  bloom haversine mahalanobis chebyshev minkowski voronoi delaunay bezier catmull phong gouraud perlin sobel canny munkres viterbi
  dirichlet weibull cauchy laplacian hessian jacobian riemann tukey bonferroni wilcoxon kolmogorov smirnov brier elo glicko rocchio
  jaro winkler damerau needleman wunsch soundex metaphone luhn porter cosine brooks conway amdahl moore metcalfe hick fitts miller
  shannon heisenberg schrodinger boltzmann maxwell faraday ohm ampere volta joule watt pascal fibonacci pythagoras`.split(/\s+/).filter(Boolean)
);
const KAM = new Set(["kam", "kam star", "kamstar", "kstar", "kamst", "kamstar1", "kam's"]);

interface Triage {
  class?: Record<string, Klass>;
  role?: Record<string, string>;
  groups?: string[][];
  wordGuard?: Record<string, boolean>;
  keep?: string[];
  notes?: Record<string, string>;
}
const triage: Triage = fs.existsSync(TRIAGE) ? (JSON.parse(fs.readFileSync(TRIAGE, "utf8")) as Triage) : {};

interface Classified extends Cand {
  id: string;
  klass: Klass;
  why: string;
  role: string;
  slug: string;
  score: number;
  wordGuard: boolean;
  display: string;
}

function topOf(m: Map<string, number>): string | undefined {
  return [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function displayOf(c: Cand): string {
  const forms = [...c.forms].sort((a, b) => b[1] - a[1]);
  const capForm = forms.find(([f]) => /^\p{Lu}/u.test(f));
  return (capForm ?? forms[0])?.[0] ?? c.key.replace(/^h:/, "");
}

function slugOf(role: string): string {
  return role
    .toLowerCase()
    .replace(/^(a|an|the|our|my|one of the)\s+/, "")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function normRole(r: string): string {
  const words = r.split(/\s+/).slice(0, 5).join(" ");
  return /^(a|an|the|one)\s/.test(words) ? words : `${/^[aeiou]/.test(words) ? "an" : "a"} ${words}`;
}

/** A dictionary name the corpus uses as a name: capitalised at least twice and more often than not. */
function personLike(word: string): boolean {
  const c = cands.get(word.toLowerCase());
  return !!c && c.nets.has(4) && c.cap >= 2 && c.cap >= c.lower && !STOP.has(word.toLowerCase());
}

function classify(c: Cand, techWords: Set<string>): { klass: Klass; why: string } {
  const t = triage.class?.[c.key];
  if (t) return { klass: t, why: "triage" };
  const bare = c.key.replace(/^h:/, "").toLowerCase();
  if (KAM.has(bare) || (triage.keep ?? []).some((k) => k.toLowerCase() === bare)) return { klass: "kam", why: "Kam's spelling" };
  if (c.llm.docs === 0 && c.llm.notInText > 0 && c.occ.every((n) => n === 0)) return { klass: "notPerson", why: "LLM named it, but no text contains it" };
  const llm = c.llm.docs > 0;
  const kinds = c.llm.kinds;
  const topKind = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0]?.[0];
  const firstWord = bare.split(" ")[0];
  if (EPONYM_SEED.has(bare) || (c.cap >= 2 && c.eponymCtx * 2 >= c.cap)) return { klass: "eponym", why: "eponym list or 'X distance/law/…' use" };
  if (SEED_OVERRIDES_LLM.has(bare)) return { klass: "notPerson", why: "a product or AI name" };
  if (llm) {
    const tech = techWords.has(bare) || TECH_LABELS.some((l) => l.toLowerCase() === bare);
    if (tech || NOT_PERSON_SEED.has(bare)) return { klass: "ambiguous", why: `LLM said ${topKind}, but it is also a known tech/project or seed word` };
    if (c.llm.docs === 1 && c.lower > c.cap + c.upper && c.kind === "name") return { klass: "ambiguous", why: "LLM once, mostly lowercase in the corpus" };
    if (topKind === "fictional") return { klass: "persona", why: `LLM: fictional in ${kinds.fictional}/${c.llm.docs}` };
    if (topKind === "public") return { klass: "public", why: `LLM: public in ${kinds.public}/${c.llm.docs}` };
    if (topKind === "unsure") return { klass: "ambiguous", why: "LLM unsure" };
    return { klass: "person", why: `LLM: real in ${kinds.real ?? 0}/${c.llm.docs}` };
  }
  if (NOT_PERSON_SEED.has(bare) || techWords.has(bare) || TECH_LABELS.some((l) => l.toLowerCase() === bare)) {
    return { klass: "notPerson", why: "known tech, project or seed word" };
  }
  const strongNets = [...c.nets].filter((n) => n !== 4).length;
  const dictName = c.nets.has(4);
  if (c.kind === "handle") {
    if (c.verbHits >= 2 && c.samples.length >= 2) return { klass: "ambiguous", why: "handle next to person verbs, 2+ times" };
    if ((c.acct.has("email") || c.acct.has("ssh")) && c.emailKept === 0) return { klass: "ambiguous", why: "an email local-part or ssh user" };
    if ([...c.acct].some((a) => a !== "poss" && a !== "verb") && bare.split(/[._-]|\d+|(?=[A-Z])/).some((p) => personLike(p))) return { klass: "ambiguous", why: "an account name holding a given name used as a name" };
    return { klass: "notPerson", why: "handle-shaped, no person evidence" };
  }
  if (dictName && strongNets >= 1 && c.capMid >= 1 && c.cap >= c.lower) return { klass: "ambiguous", why: "given name in a person context" };
  const lastWord = bare.split(" ").slice(-1)[0];
  if (
    c.key.includes(" ") &&
    strongNets >= 1 &&
    c.capMid >= 1 &&
    cands.get(firstWord)?.nets.has(4) &&
    !NOT_PERSON_SEED.has(firstWord) &&
    !techWords.has(firstWord) &&
    !techWords.has(lastWord) &&
    !STOP.has(lastWord) &&
    !(cands.get(lastWord)?.nets.has(4) && (cands.get(lastWord)?.lower ?? 0) > (cands.get(lastWord)?.cap ?? 0))
  ) {
    return { klass: "ambiguous", why: "two-word name starting with a given name" };
  }
  if (dictName && c.capMid >= 3 && c.cap > c.lower && !STOP.has(firstWord)) return { klass: "ambiguous", why: "given name, capitalised mid-sentence 3+ times" };
  return { klass: "notPerson", why: "low evidence" };
}

function score(c: Cand): number {
  const llm = c.nets.has(5) ? 100 + 5 * Math.log2(1 + c.llm.docs) : 0;
  const nets = 20 * [...c.nets].filter((n) => n !== 5).length;
  const caps = 8 * Math.log2(1 + c.capMid);
  const lowerPenalty = c.lower > c.cap ? 15 : 0;
  return llm + nets + caps - lowerPenalty;
}

// --- the draft list --------------------------------------------------------------------------------

interface Entry {
  id: string;
  kind: "person" | "persona" | "public";
  names: string[];
  handles: string[];
  role: string;
  slug: string;
  wordGuard: boolean;
  members: Classified[];
}

const PERSONISH: Klass[] = ["person", "persona", "public"];
const WORDY = new Set("will mark may grace hope bill june april august art guy max page rose chase hunter summer frank rich".split(" "));

function defaultRole(kind: Entry["kind"]): string {
  return kind === "persona" ? "a persona" : kind === "public" ? "an author" : "a colleague";
}

function buildEntries(rows: Classified[]): Entry[] {
  const person = rows.filter((r) => PERSONISH.includes(r.klass));
  const byKey = new Map(person.map((r) => [r.key, r]));
  const owner = new Map<string, Entry>();
  const entries: Entry[] = [];
  const newEntry = (members: Classified[]): Entry => {
    const e: Entry = { id: "", kind: "person", names: [], handles: [], role: "", slug: "", wordGuard: false, members };
    entries.push(e);
    for (const m of members) owner.set(m.key, e);
    return e;
  };
  for (const g of triage.groups ?? []) {
    const members = g.map((k) => byKey.get(k)).filter((x): x is Classified => !!x && !owner.has(x.key));
    if (members.length) newEntry(members);
  }
  const multis = person.filter((r) => r.kind === "name" && r.key.includes(" ") && !owner.has(r.key));
  for (const m of multis) newEntry([m]);
  const multiEntries = entries.filter((e) => e.members.some((m) => m.key.includes(" ")));
  for (const r of person.filter((x) => x.kind === "name" && !x.key.includes(" ") && !owner.has(x.key))) {
    // A first name or surname joins a full name of the same class only: a cited author is never a colleague.
    const firsts = multiEntries.filter((e) => e.members.some((m) => m.klass === r.klass && m.key.includes(" ") && m.key.split(" ")[0] === r.key));
    const lasts = multiEntries.filter((e) => e.members.some((m) => m.klass === r.klass && m.key.includes(" ") && m.key.split(" ").slice(-1)[0] === r.key));
    const target = firsts.length === 1 ? firsts[0] : firsts.length === 0 && lasts.length === 1 ? lasts[0] : null;
    if (target) {
      target.members.push(r);
      owner.set(r.key, target);
    } else newEntry([r]);
  }
  for (const r of person.filter((x) => x.kind === "handle" && !owner.has(x.key))) {
    const h = r.key.slice(2);
    const matches = /^[A-Z]{2,3}$/.test(h)
      ? multiEntries.filter((e) => e.members.some((m) => m.key.includes(" ") && m.key.split(" ").map((w) => w[0]).join("").toUpperCase() === h))
      : [];
    if (matches.length === 1) {
      matches[0].members.push(r);
      owner.set(r.key, matches[0]);
    } else newEntry([r]);
  }
  entries.forEach((e, i) => {
    e.id = `p${String(i + 1).padStart(2, "0")}`;
    const kinds = new Map<string, number>();
    for (const m of e.members) kinds.set(m.klass, (kinds.get(m.klass) ?? 0) + 1 + m.llm.docs);
    e.kind = (topOf(kinds) as Entry["kind"]) ?? "person";
    const names = e.members.filter((m) => m.kind === "name").sort((a, b) => b.key.length - a.key.length);
    e.names = names.map((m) => m.display);
    e.handles = e.members.filter((m) => m.kind === "handle").map((m) => m.key.slice(2));
    const triaged = e.members.map((m) => triage.role?.[m.key]).find(Boolean);
    const roles = new Map<string, number>();
    for (const m of e.members) for (const [r, n] of m.llm.roles) roles.set(r, (roles.get(r) ?? 0) + n);
    // A persona or an author gets the uniform role; the LLM's phrasing ("a cited author of X") only helps for people.
    e.role = triaged ?? (e.kind === "person" && topOf(roles) ? normRole(topOf(roles)!) : defaultRole(e.kind));
    e.slug = slugOf(e.role) || "colleague";
    // An ordinary word too: in the word list, or a dictionary name the corpus writes lowercase more often than not.
    e.wordGuard = e.members.some((m) => triage.wordGuard?.[m.key] ?? (m.kind === "name" && !m.key.includes(" ") && (WORDY.has(m.key) || (m.nets.has(4) && m.lower > m.cap))));
  });
  return entries;
}

// --- third pass: where each listed entry occurs ---------------------------------------------------

interface Presence {
  docs: Map<string, Set<number>>; // entry id → doc indexes
}

function presence(docs: Doc[], entries: Entry[], ambiguous: Classified[]): Presence {
  const byToken = new Map<string, string[]>(); // single lowercase token or handle → entry ids
  const multi = new Map<string, string[]>();
  const add = (m: Map<string, string[]>, k: string, id: string) => m.set(k, [...(m.get(k) ?? []), id]);
  for (const e of entries) {
    for (const n of e.names) add(n.includes(" ") ? multi : byToken, n.toLowerCase(), e.id);
    for (const h of e.handles) add(byToken, `h:${h}`, e.id);
  }
  for (const a of ambiguous) add(a.key.includes(" ") ? multi : byToken, a.key, a.id);
  const out: Presence = { docs: new Map() };
  docs.forEach((doc, di) => {
    const t = doc.text;
    const toks: { w: string; lw: string; at: number }[] = [];
    for (const m of t.matchAll(WORD)) toks.push({ w: m[0], lw: m[0].toLowerCase(), at: m.index! });
    const mark = (ids: string[] | undefined) => {
      for (const id of ids ?? []) {
        if (!out.docs.has(id)) out.docs.set(id, new Set());
        out.docs.get(id)!.add(di);
      }
    };
    for (let i = 0; i < toks.length; i++) {
      mark(byToken.get(toks[i].lw));
      mark(byToken.get(`h:${toks[i].w}`));
      for (const span of [2, 3]) if (i + span <= toks.length) mark(multi.get(toks.slice(i, i + span).map((x) => x.lw).join(" ")));
    }
  });
  return out;
}

// --- the report ------------------------------------------------------------------------------------

const COLS: { label: string; surfaces: Surface[] }[] = [
  { label: "ses", surfaces: ["sessions"] },
  { label: "chunks", surfaces: ["chunks"] },
  { label: "kg", surfaces: ["kg"] },
  { label: "oDB", surfaces: ["projects", "atlas", "knowledge_db", "db_other"] },
  { label: "ids", surfaces: ["db_ident", "history_paths"] },
  { label: "src", surfaces: ["sources"] },
  { label: "kn", surfaces: ["knowledge"] },
  { label: "trk", surfaces: ["tracked", "help", "config"] },
  { label: "hist", surfaces: ["history"] },
  { label: "cmt", surfaces: ["commits"] },
];

const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

function occCells(c: Cand): string {
  return COLS.map((col) => {
    const n = col.surfaces.reduce((a, s) => a + c.occ[SI[s]], 0);
    return n ? String(n) : "·";
  }).join(" | ");
}

function netsOf(c: Cand): string {
  return [...c.nets].sort().map((n) => ["", "ctx", "acct", "hdl", "dict", "llm"][n]).join("+");
}

function samplesOf(c: Classified, docs: Doc[], max = 3): Sample[] {
  const out = [...c.samples];
  for (const d of c.dictSamples) {
    if (out.length >= max) break;
    const doc = docs[d.doc];
    if (out.some((s) => s.where === doc.where)) continue;
    out.push({ where: doc.where, text: sentenceAt(doc.text, d.at, d.at + d.len) });
  }
  return out.slice(0, max);
}

async function main() {
    if (opts.fetchDict) await fetchDict();
    const dict = loadDict();
    fs.mkdirSync(OUT, { recursive: true });

    const scan = scanDb();
    const { docs: srcDocs, uningested } = sourceDocs(scan.ingestedFiles);
    const gs = scanGit();
    const docs: Doc[] = [...scan.docs, ...srcDocs, ...gs.docs];
    const perSurface = SURFACES.map((s) => docs.filter((d) => d.surface === s).length);
    console.log(
      `surfaces: ${SURFACES.map((s, i) => `${s}=${fmt(perSurface[i])}`).join(" ")}\n` +
        `db: ${scan.tables} tables, ${scan.columns} text columns (${scan.identColumns.length} identifier); ` +
        `git: ${fmt(gs.counts.blobs)} blobs (${fmt(gs.counts.binary)} binary), ${fmt(gs.counts.commits)} commits (${fmt(gs.counts.unreachable)} unreachable), ${fmt(gs.counts.paths)} paths; ` +
        `sources not yet ingested: ${fmt(uningested.length)}; dictionary: ${fmt(dict.size)} names`
    );

    for (const d of docs) runPatternNets(d, dict);
    for (const a of gs.accounts) {
      for (const w of a.name.split(/\s+/)) {
        if (!/^\p{Lu}\p{Ll}+$/u.test(w)) continue;
        const c = cand(w.toLowerCase(), "name");
        c.nets.add(2);
        c.netHits[2]++;
        c.forms.set(w, (c.forms.get(w) ?? 0) + 1);
        addSample(c, a.where, a.name);
      }
      const full = normName(a.name);
      if (full && full.includes(" ")) {
        const c = cand(full.toLowerCase(), "name");
        c.nets.add(2);
        c.netHits[2]++;
        c.forms.set(full, (c.forms.get(full) ?? 0) + 1);
        addSample(c, a.where, a.name);
      }
    }
    for (const e of portfolio.gitAuthors ?? []) KAM.add(e.split("@")[0].toLowerCase());

    const ldocs = llmDocs(scan, gs, uningested);
    const { replies, asked, failed, pending } = await runLlm(ldocs);
    applyLlm(ldocs, replies);
    // A session counts as covered when every part of its current text has a cached reply.
    const sessionParts = new Map<string, boolean>();
    for (const d of ldocs.filter((x) => x.isSession)) {
      const k = d.key.split("#")[0];
      sessionParts.set(k, (sessionParts.get(k) ?? true) && replies.has(d.key));
    }
    const sessionsCovered = [...sessionParts.values()].filter(Boolean).length;

    countAll(docs, dict);

    const rows: Classified[] = [...cands.values()].map((c) => {
      const { klass, why } = classify(c, scan.techWords);
      return { ...c, id: "", klass, why, role: "", slug: "", score: score(c), wordGuard: false, display: displayOf(c) };
    });
    rows.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
    rows.forEach((r, i) => (r.id = `c${String(i + 1).padStart(4, "0")}`));

    const entries = buildEntries(rows);
    const entryOf = new Map<string, Entry>();
    for (const e of entries) for (const m of e.members) entryOf.set(m.key, e);
    for (const r of rows) {
      const e = entryOf.get(r.key);
      if (e) {
        r.role = e.role;
        r.slug = e.slug;
        r.wordGuard = e.wordGuard;
      } else if (r.klass === "ambiguous") {
        const top = topOf(r.llm.roles);
        r.role = triage.role?.[r.key] ?? (top ? normRole(top) : r.roleCtx.size ? `the ${topOf(r.roleCtx)}` : "a colleague");
        r.slug = slugOf(r.role) || "colleague";
        r.wordGuard = r.kind === "name" && !r.key.includes(" ") && (WORDY.has(r.key) || (r.nets.has(4) && r.lower > r.cap));
      } else if (r.klass === "kam") {
        r.role = "(keep)";
        r.slug = "-";
      } else {
        r.role = "(not redacted)";
        r.slug = "-";
      }
    }

    const ambiguous = rows.filter((r) => r.klass === "ambiguous");
    const pres = presence(docs, entries, ambiguous);

    // --- the draft list
    const keep = new Set<string>(["Kam", "Kam Star", "kstar", "kamstar", "Kamstar"]);
    for (const e of portfolio.gitAuthors ?? []) keep.add(e.split("@")[0]);
    for (const k of triage.keep ?? []) keep.add(k);
    for (const r of rows) if (r.klass === "kam") keep.add(r.display);
    const draft = {
      _comment: `DRAFT from npm run people:survey on ${new Date().toISOString().slice(0, 10)}. Local only (gitignored). Gate 1: Kam rules on _ambiguous, the roles, and identifier hits; then _ambiguous is removed.`,
      keep: [...keep].sort((a, b) => a.localeCompare(b)),
      people: entries.map((e) => ({ id: e.id, kind: e.kind, names: e.names, handles: e.handles, role: e.role, slug: e.slug, wordGuard: e.wordGuard })),
      notPerson: [
        ...new Set(rows.filter((r) => (r.klass === "notPerson" || r.klass === "eponym") && (r.nets.size > 1 || r.capMid > 0 || r.nets.has(5))).map((r) => r.display)),
      ].sort((a, b) => a.localeCompare(b)),
      _ambiguous: ambiguous.map((r) => ({ cid: r.id, name: r.display, kind: r.kind, proposedRole: r.role, why: r.why })),
    };
    fs.writeFileSync(path.join(OUT, "redact-people.draft.json"), `${JSON.stringify(draft, null, 2)}\n`);
    // The live list is only seeded from a complete survey, and never overwritten: after gate 1 it is Kam's.
    const wroteList = pending === 0 && !fs.existsSync(LIST);
    if (wroteList) fs.writeFileSync(LIST, `${JSON.stringify(draft, null, 2)}\n`);

    // --- candidates.json
    const json = rows.map((r) => ({
      id: r.id,
      key: r.key,
      display: r.display,
      kind: r.kind,
      class: r.klass,
      why: r.why,
      role: r.role,
      slug: r.slug,
      entry: entryOf.get(r.key)?.id ?? null,
      wordGuard: r.wordGuard,
      score: Math.round(r.score),
      nets: [...r.nets].sort(),
      netHits: r.netHits.slice(1),
      forms: Object.fromEntries(r.forms),
      occurrences: Object.fromEntries(SURFACES.map((s, i) => [s, r.occ[i]]).filter(([, n]) => n)),
      documents: Object.fromEntries(SURFACES.map((s, i) => [s, r.docs[i]]).filter(([, n]) => n)),
      case: { cap: r.cap, capMid: r.capMid, lower: r.lower, upper: r.upper },
      llm: { docs: r.llm.docs, sessions: r.llm.sessions, notInText: r.llm.notInText, kinds: r.llm.kinds, roles: Object.fromEntries(r.llm.roles) },
      samples: samplesOf(r, docs),
    }));
    fs.writeFileSync(path.join(OUT, "candidates.json"), `${JSON.stringify(json, null, 1)}\n`);

    // --- report.md
    const L: string[] = [];
    const count = (k: Klass) => rows.filter((r) => r.klass === k).length;
    const today = new Date().toISOString().slice(0, 10);
    L.push(`# People survey: ${today}`, "");
    L.push(
      "Local and gitignored. **This file holds real names; never commit, paste or quote it.** Produced by `npm run people:survey` " +
        "(`scripts/people-survey.ts`) for gate 1 of `.planning/name-redaction/`. Kam's rulings go in `data/people-survey/triage.json` " +
        "(`class`, `role`, `groups`, `wordGuard`, `keep`, keyed by the candidate `key` in `candidates.json`); a re-run with `--no-llm` applies them.",
      ""
    );
    L.push("## Summary", "");
    L.push(`- Documents scanned: ${fmt(docs.length)} (${SURFACES.map((s, i) => `${s} ${fmt(perSurface[i])}`).join(", ")}).`);
    L.push(`- DB: ${scan.tables} tables, ${scan.columns} string columns, of which ${scan.identColumns.length} are identifier columns: ${scan.identColumns.map((c) => `\`${c}\``).join(", ")}.`);
    L.push(`- Git: ${fmt(gs.counts.blobs)} blobs (${fmt(gs.counts.binary)} binary, skipped), ${fmt(gs.counts.commits)} commits (${fmt(gs.counts.unreachable)} unreachable), ${fmt(gs.counts.paths)} distinct paths, ${fmt(gs.counts.tracked)} tracked files at HEAD.`);
    L.push(`- Net 5 (LLM): ${fmt(replies.size)}/${fmt(ldocs.length)} documents answered (${fmt(asked)} asked this run, ${fmt(failed)} failed, ${fmt(pending)} pending); sessions covered ${fmt(sessionsCovered)}/${fmt(scan.sessions.length)}.`);
    L.push(`- Dictionary: ${fmt(dict.size)} names (\`data/given-names.txt\`).`);
    L.push(`- Candidates: ${fmt(rows.length)}. Proposed: person ${count("person")}, persona ${count("persona")}, public ${count("public")}, Kam ${count("kam")}, eponym ${count("eponym")}, ambiguous ${count("ambiguous")}, not a person ${count("notPerson")}.`);
    L.push(`- Draft list: ${entries.length} people entries → \`data/people-survey/redact-people.draft.json\`${wroteList ? " (also written to `config/redact-people.local.json`, which did not exist)" : fs.existsSync(LIST) ? " (`config/redact-people.local.json` exists and was left alone)" : " (`config/redact-people.local.json` not written: net 5 is incomplete)"}.`);
    L.push("");
    L.push(
      "Columns: `ses` sessions · `chunks` · `kg` kg_* · `oDB` other DB text (projects, atlas, knowledge table, meta) · `ids` identifier columns + git paths/refs · " +
        "`src` on-disk session sources · `kn` knowledge/ at HEAD · `trk` other tracked files (help_content, config, code, docs, .planning) · `hist` every git blob ever · `cmt` commit messages. " +
        "Nets: `ctx` context patterns · `acct` speaker labels/accounts/git · `hdl` handles · `dict` given-name dictionary · `llm` Wanda.",
      ""
    );

    const table = (list: Classified[], withSamples: boolean) => {
      L.push("| id | name | class | role → slug | nets | " + COLS.map((c) => c.label).join(" | ") + " | wG |");
      L.push("|---|---|---|---|---|" + COLS.map(() => "--:").join("|") + "|---|");
      for (const r of list) {
        const forms = [...r.forms.keys()].filter((f) => f !== r.display).slice(0, 3);
        L.push(
          `| ${r.id} | **${esc(r.display)}**${forms.length ? ` (${esc(forms.join(", "))})` : ""} | ${r.klass} | ${esc(r.role)} → \`${r.slug}\` | ${netsOf(r)} | ${occCells(r)} | ${r.wordGuard ? "✓" : ""} |`
        );
      }
      if (!withSamples) return;
      L.push("");
      for (const r of list) {
        const e = entryOf.get(r.key);
        L.push(`**${r.id} ${esc(r.display)}**: ${r.klass} (${r.why})${e ? `, draft entry ${e.id}` : ""}; LLM in ${r.llm.docs} doc(s)${r.llm.sessions ? `, ${r.llm.sessions} session(s)` : ""}; cap ${r.cap} (mid-sentence ${r.capMid}), lower ${r.lower}.`);
        for (const s of samplesOf(r, docs)) L.push(`- \`${esc(s.where)}\`: ${esc(s.text)}`);
        L.push("");
      }
    };

    L.push("## 1. Proposed people (person / persona / public)", "");
    L.push("Ranked by evidence. Each row carries its proposed role; Kam approves or corrects the role and the class.", "");
    table(rows.filter((r) => PERSONISH.includes(r.klass)), true);

    L.push("## 2. Ambiguous: needs Kam's ruling", "");
    L.push("Each needs a class (person / persona / public / eponym / not a person) and, if a person, a role.", "");
    table(ambiguous, true);

    L.push("## 3. The draft list's people entries", "");
    L.push("How the rows above group into `people[]` (a full name, its first name and its initials join one entry when unambiguous).", "");
    L.push("| entry | kind | names | handles | role | slug | wordGuard | docs |", "|---|---|---|---|---|---|---|--:|");
    for (const e of entries) {
      L.push(`| ${e.id} | ${e.kind} | ${esc(e.names.join(", "))} | ${esc(e.handles.join(", "))} | ${esc(e.role)} | \`${e.slug}\` | ${e.wordGuard ? "✓" : ""} | ${pres.docs.get(e.id)?.size ?? 0} |`);
    }
    L.push("");

    L.push("## 4. Kam's spellings (`keep`)", "");
    for (const k of draft.keep) {
      const c = cands.get(k.toLowerCase()) ?? cands.get(`h:${k}`);
      L.push(`- \`${k}\`${c ? `: ${COLS.map((col) => `${col.label} ${col.surfaces.reduce((a, s) => a + c.occ[SI[s]], 0)}`).join(", ")}` : ""}`);
    }
    L.push("");

    L.push("## 5. Handles", "");
    L.push("Handles match case-sensitively. Every handle candidate with evidence beyond a single stray hit:", "");
    table(rows.filter((r) => r.kind === "handle" && (r.klass !== "notPerson" || r.nets.size > 1 || r.netHits.reduce((a, b) => a + b, 0) > 1)).slice(0, 150), false);
    L.push("");

    L.push("## 6. `wordGuard` candidates", "");
    L.push("Person-ish names that are also ordinary words; the rule matches them only capitalised and outside calendar/verb contexts.", "");
    for (const r of rows.filter((x) => x.wordGuard && (PERSONISH.includes(x.klass) || x.klass === "ambiguous"))) {
      L.push(`- ${r.id} **${esc(r.display)}** (${r.klass}): capitalised ${r.cap} (mid ${r.capMid}), lowercase ${r.lower}`);
    }
    L.push("");

    L.push("## 7. Eponyms and terms of art (default: not a person)", "");
    table(rows.filter((r) => r.klass === "eponym" && r.cap > 0), false);
    L.push("");

    // identifier and path hits
    L.push("## 8. Identifier and path hits: rename or accept", "");
    L.push("A proposed person (or ambiguous) name inside a slug, path, key, branch, ref or `chunks.section`. Each needs a ruling: rename at source, or accept.", "");
    const identRows: string[] = [];
    const idOwners = [...entries.map((e) => ({ id: e.id, label: `${e.id} ${e.names[0] ?? e.handles[0]}` })), ...ambiguous.map((a) => ({ id: a.id, label: `${a.id} ${a.display}` }))];
    for (const o of idOwners) {
      const ds = [...(pres.docs.get(o.id) ?? [])].map((i) => docs[i]).filter((d) => d.ident || d.where.startsWith("sessions.branch"));
      if (!ds.length) continue;
      const byCol = new Map<string, string[]>();
      for (const d of ds) {
        const col = d.where.split(/[#:]/)[0];
        const list = byCol.get(col) ?? [];
        if (list.length < 4) list.push(d.text.length > 90 ? `${d.text.slice(0, 90)}…` : d.text);
        byCol.set(col, list);
      }
      identRows.push(`- **${esc(o.label)}**: ${ds.length} identifier value(s): ${[...byCol].map(([col, v]) => `\`${col}\` (${v.map((x) => `\`${esc(x)}\``).join(", ")})`).join("; ")}`);
    }
    L.push(...(identRows.length ? identRows : ["None."]), "");

    // role collisions
    L.push("## 9. Role collisions", "");
    L.push("Two entries with the same definite role (\"the …\") that appear in the same document would read as one person.", "");
    const collisions: string[] = [];
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i];
        const b = entries[j];
        if (a.role !== b.role || !/^the\s/.test(a.role)) continue;
        const da = pres.docs.get(a.id) ?? new Set();
        const both = [...(pres.docs.get(b.id) ?? [])].filter((x) => da.has(x));
        collisions.push(`- \`${a.role}\`: ${a.id} ${esc(a.names[0] ?? a.handles[0])} and ${b.id} ${esc(b.names[0] ?? b.handles[0])}: together in ${both.length} document(s)${both.length ? ` (e.g. \`${esc(docs[both[0]].where)}\`)` : ""}`);
      }
    }
    L.push(...(collisions.length ? collisions : ["None among the proposed entries."]), "");

    // git
    L.push("## 10. Git: tracked files, history and commit messages holding a candidate", "");
    const pathHits = new Map<string, Set<string>>(); // path → entry/cand ids
    const commitHits = new Map<string, Set<string>>();
    for (const o of idOwners) {
      for (const di of pres.docs.get(o.id) ?? []) {
        const d = docs[di];
        if (d.surface === "commits" && d.commit) {
          if (!commitHits.has(d.commit)) commitHits.set(d.commit, new Set());
          commitHits.get(d.commit)!.add(o.id);
        } else if (["history", "history_paths", "tracked", "knowledge", "help", "config"].includes(d.surface)) {
          for (const p of d.paths ?? []) {
            if (!pathHits.has(p)) pathHits.set(p, new Set());
            pathHits.get(p)!.add(o.id);
          }
        }
      }
    }
    const areaOf = (p: string) =>
      p.startsWith("knowledge/")
        ? "knowledge/**"
        : p.startsWith(".planning/sessions/")
          ? ".planning/sessions/*"
          : p.startsWith("lab/lora/results/")
            ? "lab/lora/results/*"
            : p;
    const areas = new Map<string, { paths: Set<string>; ids: Set<string> }>();
    for (const [p, ids] of pathHits) {
      const a = areaOf(p);
      const v = areas.get(a) ?? { paths: new Set(), ids: new Set() };
      v.paths.add(p);
      for (const id of ids) v.ids.add(id);
      areas.set(a, v);
    }
    const onlyAmbiguous = (ids: Set<string>) => [...ids].every((id) => id.startsWith("c"));
    L.push("| path or area | paths | holds | entries / candidates |", "|---|--:|---|---|");
    for (const [a, v] of [...areas].sort((x, y) => y[1].ids.size - x[1].ids.size || x[0].localeCompare(y[0]))) {
      L.push(`| \`${esc(a)}\` | ${v.paths.size} | ${onlyAmbiguous(v.ids) ? "ambiguous only" : "proposed people"} | ${[...v.ids].sort().join(", ")} |`);
    }
    L.push("");
    L.push(`Commit messages holding a candidate: ${commitHits.size}.`);
    for (const [sha, ids] of commitHits) L.push(`- \`${sha.slice(0, 10)}\`: ${[...ids].sort().join(", ")}`);
    L.push("");
    const scope = [...areas].filter(([, v]) => !onlyAmbiguous(v.ids)).map(([a]) => a);
    if (!scope.includes("knowledge/**")) scope.unshift("knowledge/**");
    L.push("**Proposed history-rewrite scope** (areas holding a proposed person; the minimum is `knowledge/**`):", "");
    for (const a of scope.sort()) L.push(`- \`${a}\``);
    L.push(`- commit messages: ${[...commitHits].filter(([, ids]) => !onlyAmbiguous(ids)).length} commit(s)`);
    L.push("");
    const lora = [...pathHits].filter(([p]) => p.startsWith("lab/lora/results/"));
    L.push(`**\`lab/lora/results/*\` flag:** ${lora.length} tracked path(s) hold a candidate${lora.length ? `: ${lora.map(([p, ids]) => `\`${p}\` (${[...ids].join(", ")})`).join(", ")}` : ""}. Frozen unless Kam puts it in scope.`, "");

    L.push("## 11. On-disk session sources not yet ingested", "");
    L.push(`${uningested.length} file(s)${uningested.length ? ":" : "."}`);
    for (const f of uningested) L.push(`- \`${f.replace(/^\/Users\/[^/]+\//, "~/")}\``);
    L.push("");

    L.push("## 12. Not a person (proposed), with evidence", "");
    const np = rows.filter((r) => r.klass === "notPerson" && (r.nets.size > 1 || r.capMid > 0 || r.nets.has(5)));
    L.push(`<details><summary>${np.length} rows: proposed not a person, but caught by 2+ nets, capitalised mid-sentence, or named by the LLM</summary>`, "");
    L.push("| id | name | why | nets | " + COLS.map((c) => c.label).join(" | ") + " | sample |");
    L.push("|---|---|---|---|" + COLS.map(() => "--:").join("|") + "|---|");
    for (const r of np) {
      const s = samplesOf(r, docs, 1)[0];
      L.push(`| ${r.id} | ${esc(r.display)} | ${r.why} | ${netsOf(r)} | ${occCells(r)} | ${s ? esc(s.text.slice(0, 140)) : ""} |`);
    }
    L.push("", "</details>", "");

    L.push("## 13. Dictionary and single-net hits, mostly lowercase or low evidence", "");
    const rest = rows.filter((r) => r.klass === "notPerson" && !np.includes(r));
    L.push(`<details><summary>${rest.length} rows (dictionary words used mostly in lowercase, one-off pattern hits)</summary>`, "");
    L.push("| id | name | nets | cap | lower | sample |", "|---|---|---|--:|--:|---|");
    for (const r of rest) {
      const s = samplesOf(r, docs, 1)[0];
      L.push(`| ${r.id} | ${esc(r.display)} | ${netsOf(r)} | ${r.cap} | ${r.lower} | ${s ? esc(s.text.slice(0, 100)) : ""} |`);
    }
    L.push("", "</details>", "");

    fs.writeFileSync(path.join(OUT, "report.md"), L.join("\n"));

    // stdout: counts only (PLAN §4)
    console.log(
      `candidates: ${fmt(rows.length)} (person ${count("person")}, persona ${count("persona")}, public ${count("public")}, kam ${count("kam")}, ` +
        `eponym ${count("eponym")}, ambiguous ${count("ambiguous")}, notPerson ${count("notPerson")})`
    );
    console.log(`draft: ${entries.length} people entries, ${draft.keep.length} keep, ${draft.notPerson.length} notPerson, ${ambiguous.length} ambiguous`);
    console.log(`identifier/path owners: ${identRows.length}; role collisions: ${collisions.length}; commits holding a candidate: ${commitHits.size}`);
    console.log(`llm_docs=${ldocs.length} llm_answered=${replies.size} llm_pending=${pending}`);
    console.log(`llm_sessions_cached=${sessionsCovered} sessions=${scan.sessions.length}`);
    console.log(`wrote ${path.join(OUT, "report.md")}, candidates.json, redact-people.draft.json${wroteList ? `, ${LIST}` : ""}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
