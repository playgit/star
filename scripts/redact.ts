/**
 * The redaction report and guard (`npm run redact:report` / `npm run redact:check`). It applies
 * src/lib/redact.ts to every text column of the DB and to the on-disk session sources, and says
 * what *would* change. It never writes: this script opens its own read-only connection rather
 * than calling getDb(), which would run initSchema and touch the file.
 *
 * Usage: npm run redact -- --report | --check | --changed-sessions | --stale-enriched | --people-files <path…>
 *   --report            the dry run: every rule with before/after prose, per-column row counts,
 *                       the on-disk files, and the `unclassified` domains to triage. Then the people
 *                       section (stage 4, list ids and counts only on stdout). Ends with the machine
 *                       lines `leaks=<n>` and `unclassified=<n>` (hostnames, unchanged), then
 *                       `people_leaks=<n>` and `people_unclassified=<n>` (the DB only), which
 *                       scripts/sync-data.sh's advisory step parses — keep their format. Without the
 *                       people list the people section is skipped with a warning and no people_ lines
 *   --wording FILE      with --report: write the name-bearing before/after wording report to FILE,
 *                       which must be under the gitignored data/people-survey/
 *   --people-files P…   the hygiene check for files about to be committed (files and directories):
 *                       every listed name and handle (stage 4 on the raw text, so a name inside an
 *                       email address counts) plus the unclassified candidates. Prints ids, never a
 *                       listed name; exits 1 on any listed hit. Lockfiles are skipped (base64)
 *   --check             the guard. Silent and 0 when clean; on any surviving leak in the DB it
 *                       prints the count and the first 10, and exits 1
 *   --sweep             the rows re-ingesting cannot reach: a project deleted from disk, a
 *                       git-derived session with no file. Lists them; with --apply, redacts them
 *                       in place. Ingest-owned text only — never the enrich-owned columns
 *                       (--stale-enriched owns those) and never chunks or kg_*, which embed and
 *                       graph:build regenerate and whose hashes would desync
 *   --changed-sessions  session ids whose text would change, one per line
 *   --stale-enriched    `session <id>` / `project <id>` for rows whose enrich-owned columns
 *                       (headline, value_bullets, tagline, overview, category) hold a leak.
 *                       With --apply, NULLs `enriched_at` on exactly those rows so the next
 *                       `npm run enrich` redoes them and only them — the one write this script
 *                       can make, and it touches no text.
 *   --ssh-targets       also treat dotless ssh targets (ks@evo) as leaks — off by default
 *   --samples N         before/after pairs per rule in the report (default 2)
 *   --no-files          report the DB only, skipping the on-disk scan
 * Env: STAR_DB_PATH
 */
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { loadLocalEnv } from "./lib/env";
import { givenNames, peopleRule } from "./lib/redactor";
import { PeopleCollector, printPeopleSummary, writeWordingReport, type Surface } from "./lib/people-report";
import { findPeopleLeaks, findPersonCandidates } from "../src/lib/redact-people";
import { DB_PATH } from "../src/lib/db";
import {
  EXEMPT_DOMAINS,
  HOST_ALIASES,
  PRIVATE_SUFFIXES,
  VENDOR_DOMAINS,
  classifyDomain,
  findDomains,
  findLeaks,
  isReportableDomain,
  redactText,
  type DomainClass,
  type RedactOptions,
} from "../src/lib/redact";

loadLocalEnv();

// --- arguments --------------------------------------------------------------------------------
const USAGE =
  "Usage: npm run redact -- --report [--wording FILE] | --check | --changed-sessions | --stale-enriched | --sweep [--apply] | --people-files <path…> [--ssh-targets] [--samples N] [--no-files]";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const MODES = ["report", "check", "changed-sessions", "stale-enriched", "sweep", "people-files"] as const;
type Mode = (typeof MODES)[number];

function parseArgs(argv: string[]) {
  const opts = {
    mode: undefined as Mode | undefined,
    sshTargets: false,
    samples: 2,
    files: true,
    apply: false,
    wording: undefined as string | undefined,
    paths: [] as string[],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const m = MODES.find((x) => a === `--${x}`);
    if (m) {
      if (opts.mode) fail(`Pick one mode; got --${opts.mode} and ${a}.\n${USAGE}`);
      opts.mode = m;
      // --people-files takes every following argument that is not a flag: `$(git diff --cached --name-only)`
      if (m === "people-files") while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) opts.paths.push(argv[++i]);
    } else if (a === "--wording") {
      const f = argv[++i];
      if (!f || f.startsWith("--")) fail(`--wording needs a file path\n${USAGE}`);
      opts.wording = f;
    } else if (a === "--ssh-targets") opts.sshTargets = true;
    else if (a === "--no-files") opts.files = false;
    else if (a === "--samples") {
      const n = Number(argv[++i]);
      if (!Number.isSafeInteger(n) || n < 0) fail(`--samples needs a non-negative integer\n${USAGE}`);
      opts.samples = n;
    } else if (a === "--apply") opts.apply = true;
    else if (a === "--help" || a === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else fail(`Unknown argument "${a}"\n${USAGE}`); // a typo must never run the wrong mode
  }
  if (!opts.mode) fail(`Pick a mode.\n${USAGE}`);
  // --apply is deliberately not a mode of its own: the only write this script makes is invalidating
  // enrichments, and it must be impossible to ask for it without also asking which rows.
  if (opts.apply && opts.mode !== "stale-enriched" && opts.mode !== "sweep") {
    fail(`--apply only applies to --stale-enriched and --sweep.\n${USAGE}`);
  }
  if (opts.wording && opts.mode !== "report") fail(`--wording only applies to --report.\n${USAGE}`);
  return opts as typeof opts & { mode: Mode };
}

const opts = parseArgs(process.argv.slice(2));
const redactOpts: RedactOptions = { sshTargets: opts.sshTargets };

// --- what gets scanned ------------------------------------------------------------------------

interface Target {
  table: string;
  /** The column that names a row in the report. */
  id: string;
  columns: string[];
}

/** Every text-bearing column. `projects.path`/`root` are local filesystem paths, not prose. */
const TARGETS: Target[] = [
  { table: "sessions", id: "id", columns: ["title", "summary", "decisions", "remaining_work", "resumption", "changes", "headline", "value_bullets"] },
  { table: "projects", id: "id", columns: ["name", "description", "readme_excerpt", "tagline", "overview", "category"] },
  { table: "knowledge", id: "id", columns: ["title", "content"] },
  { table: "chunks", id: "id", columns: ["text"] },
  { table: "kg_nodes", id: "id", columns: ["name", "description"] },
  { table: "kg_aliases", id: "alias_key", columns: ["surface"] },
  { table: "kg_mentions", id: "id", columns: ["quote"] },
  { table: "kg_raw", id: "session_id", columns: ["json"] },
];

/** Columns enrich owns: a leak here is not fixed by re-ingesting, it needs LM Studio again. */
const ENRICHED: Record<string, string[]> = {
  sessions: ["headline", "value_bullets"],
  projects: ["tagline", "overview", "category"],
};

/**
 * The domains the survey first flagged and the tracker classified on 2026-09-20. Every one must
 * be in a list; any ✗ here means the tables are wrong, which turns PLAN §5's "must not appear in
 * `unclassified`" gate into something mechanical rather than something Kam has to eyeball.
 */
const WATCHLIST: { domain: string; want: DomainClass }[] = [
  { domain: "kapa.group", want: "private" },
  { domain: "vinu.group", want: "private" },
  { domain: "tava.group", want: "private" },
  { domain: "qtz.ltd", want: "private" },
  { domain: "apipana.com", want: "private" },
  { domain: "nexusos.local", want: "private" },
  { domain: "pageassist.xyz", want: "private" },
  { domain: "careers.openwebui.com", want: "vendor" },
  { domain: "docs.boundaryless.io", want: "vendor" },
  { domain: "BeatAction.link", want: "exempt" },
];

// --- collection -------------------------------------------------------------------------------

interface Sample {
  where: string;
  before: string;
  after: string;
}

interface RuleStat {
  hits: number;
  /** distinct source token → what it becomes */
  tokens: Map<string, string>;
  rows: Set<string>;
  samples: Sample[];
}

interface Unclassified {
  count: number;
  sample: string;
  where: string;
}

class Collector {
  readonly rules = new Map<string, RuleStat>();
  readonly columns = new Map<string, { changed: number; total: number }>();
  readonly unclassified = new Map<string, Unclassified>();
  readonly changedSessions = new Set<number>();
  readonly staleSessions = new Set<number>();
  readonly staleProjects = new Set<number>();
  readonly leaks: { where: string; rule: string; value: string; offset: number }[] = [];
  readonly files = new Map<string, number>();

  /** Returns true when the text would change. */
  add(text: string | null, where: string): boolean {
    if (!text) return false;
    const found = findLeaks(text, redactOpts);
    for (const l of found) {
      const stat: RuleStat = this.rules.get(l.rule) ?? { hits: 0, tokens: new Map(), rows: new Set(), samples: [] };
      stat.hits++;
      stat.tokens.set(l.value.toLowerCase(), l.redacted);
      stat.rows.add(where);
      if (stat.samples.length < opts.samples) {
        const before = excerpt(text, l.offset, l.value.length);
        stat.samples.push({ where, before, after: redactText(before, redactOpts) });
      }
      this.rules.set(l.rule, stat);
      this.leaks.push({ where, rule: l.rule, value: l.value, offset: l.offset });
    }
    // the triage list: a domain in none of the tables is left alone, but never silently.
    // A domain inside something already redacted (the host part of an `[email]`) is not one.
    for (const d of findDomains(text)) {
      if (d.cls !== "unclassified" || !isReportableDomain(d.value)) continue;
      if (found.some((l) => d.offset < l.offset + l.value.length && d.offset + d.value.length > l.offset)) continue;
      const key = d.value.toLowerCase();
      const seen = this.unclassified.get(key);
      if (seen) seen.count++;
      else this.unclassified.set(key, { count: 1, sample: excerpt(text, d.offset, d.value.length), where });
    }
    return found.length > 0;
  }
}

function excerpt(text: string, offset: number, len: number, pad = 52): string {
  const start = Math.max(0, offset - pad);
  const end = Math.min(text.length, offset + len + pad);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}

function hasTable(db: Database.Database, table: string): boolean {
  return !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`).get(table);
}

function scanDb(db: Database.Database, c: Collector): void {
  for (const t of TARGETS) {
    if (!hasTable(db, t.table)) continue;
    const rows = db.prepare(`SELECT ${t.id} AS __id, ${t.columns.join(", ")} FROM ${t.table}`).all() as Record<string, unknown>[];
    for (const col of t.columns) c.columns.set(`${t.table}.${col}`, { changed: 0, total: rows.length });
    for (const row of rows) {
      const id = row.__id;
      for (const col of t.columns) {
        const v = row[col];
        if (typeof v !== "string") continue;
        if (!c.add(v, `${t.table}.${col}#${id}`)) continue;
        c.columns.get(`${t.table}.${col}`)!.changed++;
        if (t.table === "sessions") c.changedSessions.add(Number(id));
        if (ENRICHED[t.table]?.includes(col)) {
          if (t.table === "sessions") c.staleSessions.add(Number(id));
          else c.staleProjects.add(Number(id));
        }
      }
    }
  }
}

// --- the on-disk sources ------------------------------------------------------------------------

interface PortfolioConfig {
  roots: { label: string; path: string }[];
  skipEntries: string[];
}

/**
 * The session sources scripts/ingest.ts reads (`:237-241`) — each project's
 * `.planning/sessions/*.md`, never `*.local.md` (those are credentials) — plus this repo's own
 * knowledge/**\/*.md. Read only; PLAN §3 decided these files are not rewritten.
 *
 * README.md and CLAUDE.md are deliberately **not** scanned whole. Only their first paragraph
 * reaches the DB, through describeFromMarkdown, as `projects.description` /
 * `projects.readme_excerpt` — and those are already counted as DB columns above. Scanning the
 * files would double-count them and bury the unclassified list under the READMEs of 30 vendored
 * third-party forks.
 */
function sourceFiles(): { repo: string; file: string }[] {
  const config = JSON.parse(fs.readFileSync("config/portfolio.json", "utf8")) as PortfolioConfig;
  const out: { repo: string; file: string }[] = [];
  for (const root of config.roots) {
    if (!fs.existsSync(root.path)) continue;
    for (const entry of fs.readdirSync(root.path, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || config.skipEntries.includes(entry.name)) continue;
      const proj = path.join(root.path, entry.name);
      const sessions = path.join(proj, ".planning", "sessions");
      if (fs.existsSync(sessions)) {
        for (const f of fs.readdirSync(sessions).sort()) {
          if (!f.endsWith(".md") || f.endsWith(".local.md")) continue;
          out.push({ repo: `${root.label}/${entry.name}`, file: path.join(sessions, f) });
        }
      }
    }
  }
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".md")) out.push({ repo: "star/knowledge", file: p });
    }
  };
  walk("knowledge");
  return out;
}

function scanFiles(c: Collector): number {
  const files = sourceFiles();
  for (const { repo, file } of files) {
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const before = c.leaks.length;
    c.add(text, `${repo}: ${path.basename(file)}`);
    if (c.leaks.length > before) c.files.set(file, c.leaks.length - before);
  }
  return files.length;
}

// --- the report ---------------------------------------------------------------------------------

const rule = (title: string) => `\n${title}\n${"─".repeat(Math.max(title.length, 60))}`;
const n = (x: number) => x.toLocaleString("en-GB");

/** Rules in table order, so the report reads like PLAN §2 rather than like a hash map. */
function ruleOrder(): string[] {
  const order = [
    ...Object.keys(HOST_ALIASES).map((d) => `alias:${d}`),
    ...PRIVATE_SUFFIXES.map((p) => `private:${p.suffix}`),
    ...PRIVATE_SUFFIXES.filter((p) => p.suffix.includes(".")).map((p) => `residual:${p.suffix}`),
    ...Object.keys(HOST_ALIASES).map((d) => `residual:${d}`),
    "email",
    "ssh",
    "ip",
    ...Object.keys(VENDOR_DOMAINS).map((d) => `vendor:${d}`),
  ];
  return order;
}

function printRules(c: Collector, heading: string, keys: string[]): void {
  const present = keys.filter((k) => c.rules.has(k));
  if (!present.length) return;
  console.log(rule(heading));
  for (const key of present) {
    const s = c.rules.get(key)!;
    console.log(`\n  ${key}   ${n(s.hits)} occurrence${s.hits === 1 ? "" : "s"} in ${n(s.rows.size)} place${s.rows.size === 1 ? "" : "s"}`);
    const tokens = [...s.tokens.entries()].sort();
    const shown = tokens.slice(0, 12);
    for (const [from, to] of shown) console.log(`      ${from}  →  ${to || "(needs a table entry — no automatic replacement)"}`);
    if (tokens.length > shown.length) console.log(`      … and ${n(tokens.length - shown.length)} more distinct`);
    for (const sample of s.samples) {
      console.log(`      · ${sample.where}`);
      console.log(`        before  ${sample.before}`);
      console.log(`        after   ${sample.after}`);
    }
  }
}

function report(db: Database.Database): void {
  const c = new Collector();
  scanDb(db, c);
  const dbLeaks = c.leaks.length; // --check is DB-only, so count before the on-disk scan adds to it
  const fileCount = opts.files ? scanFiles(c) : 0;

  console.log(rule("Redaction dry run"));
  console.log(`  DB              ${DB_PATH}`);
  console.log(`  rule            src/lib/redact.ts — ${PRIVATE_SUFFIXES.length} private suffixes, ${Object.keys(HOST_ALIASES).length} alias, ${Object.keys(VENDOR_DOMAINS).length} vendor, ${EXEMPT_DOMAINS.length} exempt`);
  console.log(`  ssh targets     ${opts.sshTargets ? "ON (--ssh-targets)" : "off — dotless `ks@evo` is left alone (PLAN §2 leaves the call to you)"}`);
  console.log(`  DRY RUN — nothing is written. Not the DB, not the source files.`);

  const order = ruleOrder();
  const known = new Set(order);
  const extra = [...c.rules.keys()].filter((k) => !known.has(k)).sort();
  printRules(c, "1. Private suffixes and the alias", order.filter((k) => k.startsWith("alias:") || k.startsWith("private:")));
  printRules(c, "2. Residuals — a private suffix HOST_RE could not read as a host. These want a table entry.", order.filter((k) => k.startsWith("residual:")));
  printRules(c, "3. Emails and IPs", ["email", "ssh", "ip"]);
  printRules(c, "4. Vendor domains — brand kept, resolvable domain dropped", order.filter((k) => k.startsWith("vendor:")));
  if (extra.length) printRules(c, "5. Rules not in table order (a bug if this is not empty)", extra);

  console.log(rule("Rows affected, per column"));
  for (const [key, v] of c.columns) {
    if (!v.changed) continue;
    console.log(`  ${key.padEnd(28)} ${String(n(v.changed)).padStart(6)} / ${n(v.total)}`);
  }
  const untouched = [...c.columns.entries()].filter(([, v]) => !v.changed).map(([k]) => k);
  if (untouched.length) console.log(`\n  unchanged: ${untouched.join(", ")}`);

  if (opts.files) {
    console.log(rule("On-disk sources (read only — PLAN §3 does not rewrite these)"));
    const byRepo = new Map<string, number>();
    for (const [file, hits] of c.files) {
      const repo = file.startsWith("knowledge") ? "star/knowledge" : file.split("/").slice(0, 5).join("/");
      byRepo.set(repo, (byRepo.get(repo) ?? 0) + hits);
    }
    console.log(`  ${n(c.files.size)} of ${n(fileCount)} scanned files hold at least one match, across ${n(byRepo.size)} repos`);
    for (const [repo, hits] of [...byRepo.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`      ${String(n(hits)).padStart(5)}  ${repo}`);
    }
  }

  console.log(rule("Unclassified — untouched, but listed so a new client domain surfaces"));
  const un = [...c.unclassified.entries()].sort((a, b) => b[1].count - a[1].count);
  if (!un.length) console.log("  (none)");
  for (const [domain, info] of un) {
    console.log(`  ${String(n(info.count)).padStart(4)}  ${domain}`);
    console.log(`        ${info.sample}`);
  }

  console.log(rule("Watchlist — the domains classified on 2026-09-20 (PLAN §2, TRACKER)"));
  let wrong = 0;
  for (const w of WATCHLIST) {
    const got = classifyDomain(w.domain);
    if (got !== w.want) wrong++;
    console.log(`  ${got === w.want ? "✓" : "✗"} ${w.domain.padEnd(26)} ${got}${got === w.want ? "" : ` (expected ${w.want})`}`);
  }
  console.log(`\n  ${wrong === 0 ? "✓ all classified — none of these can reach the unclassified list" : `✗ ${wrong} misclassified: the tables are wrong`}`);

  console.log(rule("What this would mean downstream"));
  console.log(`  sessions whose text changes    ${n(c.changedSessions.size)}   (npm run redact -- --changed-sessions)`);
  console.log(`  enrich-owned columns to redo   ${n(c.staleSessions.size)} sessions, ${n(c.staleProjects.size)} projects   (--stale-enriched)`);
  console.log(`  leaks npm run redact:check would report   ${n(dbLeaks)}   (DB only; the ${n(c.leaks.length - dbLeaks)} in source files are not a gate)`);

  const people = reportPeople(db);

  // The machine lines, last and unpunctuated, exactly like embed.ts --plan's `pending=<n>`:
  // scripts/sync-data.sh's advisory step parses these, so keep the format. The people lines come
  // after the hostname ones, whose meaning is unchanged.
  console.log("");
  console.log(`leaks=${dbLeaks}`);
  console.log(`unclassified=${c.unclassified.size}`);
  if (people) {
    console.log(`people_leaks=${people.dbLeaks}`);
    console.log(`people_unclassified=${people.candidates.size}`);
  }
}

// --- people (stage 4) -----------------------------------------------------------------------------

/**
 * The columns the people section reads: every hostname TARGET, plus the two the hostname guard
 * does not cover yet (S3 adds them to TARGETS): the atlas cluster names and git branches.
 */
const PEOPLE_TARGETS: Target[] = [
  ...TARGETS.map((t) => (t.table === "sessions" ? { ...t, columns: [...t.columns, "branch"] } : t)),
  { table: "atlas_clusters", id: "id", columns: ["label", "description"] },
];

/**
 * The people half of the dry run. Returns undefined — and the report prints no people_ lines —
 * when the list cannot be loaded, so that until S3 wires the list into the guard a laptop without
 * it still gets its hostname report (sync-data.sh runs this on every sync).
 */
function reportPeople(db: Database.Database): PeopleCollector | undefined {
  let compiled;
  try {
    compiled = peopleRule();
  } catch (e) {
    console.error(`\n[redact] people section skipped — ${(e as Error).message.split("\n")[0]}`);
    return undefined;
  }
  const pc = new PeopleCollector(compiled, givenNames(), Math.max(opts.samples, 5));
  for (const t of PEOPLE_TARGETS) {
    if (!hasTable(db, t.table)) continue;
    const rows = db.prepare(`SELECT ${t.id} AS __id, ${t.columns.join(", ")} FROM ${t.table}`).all() as Record<string, unknown>[];
    for (const row of rows) {
      for (const col of t.columns) {
        const v = row[col];
        pc.row(`${t.table}.${col}`);
        if (typeof v !== "string") continue;
        pc.add(v, `${t.table}.${col}#${row.__id}`, `${t.table}.${col}`, "db", { json: t.table === "sessions" && col === "changes" });
      }
    }
  }
  if (opts.files) {
    for (const { repo, file } of sourceFiles()) {
      let text: string;
      try {
        text = fs.readFileSync(file, "utf8");
      } catch {
        continue;
      }
      const surface: Surface = repo === "star/knowledge" ? "knowledge" : "sources";
      const where = surface === "knowledge" ? file : `${repo}: ${path.basename(file)}`;
      pc.add(text, where, surface === "knowledge" ? "knowledge/" : "sources", surface);
    }
  }
  printPeopleSummary(pc, opts.wording, rule);
  if (opts.wording) {
    writeWordingReport(opts.wording, pc, { db: DB_PATH, files: opts.files, generated: new Date().toISOString().slice(0, 16).replace("T", " ") });
  }
  return pc;
}

// --- the other modes ------------------------------------------------------------------------------

function check(db: Database.Database): void {
  const c = new Collector();
  scanDb(db, c);
  if (!c.leaks.length) return; // silent on success
  console.error(`redact:check FAILED — ${n(c.leaks.length)} leak${c.leaks.length === 1 ? "" : "s"} in ${DB_PATH}`);
  for (const l of c.leaks.slice(0, 10)) console.error(`  ${l.where} @${l.offset}  ${l.rule}  ${JSON.stringify(l.value)}`);
  if (c.leaks.length > 10) console.error(`  … and ${n(c.leaks.length - 10)} more`);
  process.exit(1);
}

function changedSessions(db: Database.Database): void {
  const c = new Collector();
  scanDb(db, c);
  for (const id of [...c.changedSessions].sort((a, b) => a - b)) console.log(id);
}

function staleEnriched(db: Database.Database): void {
  const c = new Collector();
  scanDb(db, c);
  const sessions = [...c.staleSessions].sort((a, b) => a - b);
  const projects = [...c.staleProjects].sort((a, b) => a - b);
  for (const id of sessions) console.log(`session ${id}`);
  for (const id of projects) console.log(`project ${id}`);
  if (!opts.apply) return;

  // The write. `enriched_at IS NULL` is the *only* thing scripts/enrich.ts looks at, so NULLing it
  // on exactly these rows is how a re-enrich stays targeted. The enriched text itself is left in
  // place: enrich overwrites it, and leaving it means a run that dies half way is still readable.
  // CLAUDE.md's rule that enrich owns these columns is why ingest cannot do this.
  if (!sessions.length && !projects.length) {
    console.log("\n--apply: nothing stale — no rows changed.");
    return;
  }
  const w = new Database(DB_PATH, { fileMustExist: true });
  try {
    const run = w.transaction(() => {
      let n = 0;
      const ids = (xs: number[]) => xs.map(() => "?").join(",");
      if (sessions.length) n += w.prepare(`UPDATE sessions SET enriched_at = NULL WHERE id IN (${ids(sessions)})`).run(...sessions).changes;
      if (projects.length) n += w.prepare(`UPDATE projects SET enriched_at = NULL WHERE id IN (${ids(projects)})`).run(...projects).changes;
      return n;
    });
    const changed = run();
    console.log(`\n--apply: NULLed enriched_at on ${n(changed)} row(s) — ${n(sessions.length)} session(s), ${n(projects.length)} project(s).`);
    console.log("Run npm run enrich to redo exactly those.");
  } finally {
    w.close();
  }
}

/**
 * The columns the sweep may rewrite: the ones `scripts/ingest.ts` and `scripts/knowledge-sync.ts`
 * own. Deliberately not `chunks` or `kg_*` (embed and graph:build rebuild those from these, and a
 * text edit without a matching `text_hash` would desync the vectors) and not the enrich-owned
 * columns (`--stale-enriched --apply` invalidates those so LM Studio redoes them properly).
 */
const SWEEPABLE: Record<string, string[]> = {
  sessions: ["title", "summary", "decisions", "remaining_work", "resumption", "changes"],
  projects: ["name", "description", "readme_excerpt"],
  knowledge: ["title", "content"],
};

/**
 * PLAN §2's claim is that "re-ingesting IS the sweep", and for every row with a source file it is.
 * It is not for a row whose source is gone: `scripts/ingest.ts` walks the disk, so a project
 * deleted from `~/_Dev` (matomo, matomo-tags) and a sticky git-derived session with no `.md` keep
 * whatever text they were last written with, and no number of re-ingests will touch them. Those
 * rows would hold the guard shut for ever. This is the instrument for exactly them.
 *
 * It is safe to run at any time: on a row the write path *does* reach, the seam has already
 * produced this result, so the sweep is a no-op. Idempotent, by redactText's own idempotence.
 */
function sweep(db: Database.Database): void {
  const found: { table: string; id: unknown; col: string; before: string; after: string }[] = [];
  for (const [table, columns] of Object.entries(SWEEPABLE)) {
    if (!hasTable(db, table)) continue;
    const rows = db.prepare(`SELECT id AS __id, ${columns.join(", ")} FROM ${table}`).all() as Record<string, unknown>[];
    for (const row of rows) {
      for (const col of columns) {
        const v = row[col];
        if (typeof v !== "string" || !v) continue;
        const after = redactText(v, redactOpts);
        if (after !== v) found.push({ table, id: row.__id, col, before: v, after });
      }
    }
  }
  if (!found.length) {
    console.log("sweep: nothing to rewrite — every ingest-owned column is already clean.");
    return;
  }
  for (const f of found) {
    const at = f.before.split("").findIndex((ch, i) => ch !== f.after[i]);
    console.log(`  ${f.table}.${f.col}#${f.id}`);
    console.log(`    before  ${excerpt(f.before, Math.max(0, at), 0)}`);
    console.log(`    after   ${excerpt(f.after, Math.max(0, at), 0)}`);
  }
  console.log(`\n${n(found.length)} column value(s) in ${n(new Set(found.map((f) => `${f.table}#${f.id}`)).size)} row(s).`);
  if (!opts.apply) {
    console.log("Dry run — nothing written. Re-run with --apply to rewrite them.");
    return;
  }
  const w = new Database(DB_PATH, { fileMustExist: true });
  try {
    const run = w.transaction(() => {
      for (const f of found) w.prepare(`UPDATE ${f.table} SET ${f.col} = ? WHERE id = ?`).run(f.after, f.id);
    });
    run();
    console.log(`--apply: rewrote ${n(found.length)} value(s).`);
    console.log("Run npm run embed (chunks re-hash) and npm run graph:build after this.");
  } finally {
    w.close();
  }
}

// --- the hygiene check for files ----------------------------------------------------------------

/** Lockfiles are base64 integrity hashes, not prose: a two-letter handle matches inside them. */
const LOCKFILE = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock)$/;
const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "data", "export", "adapters"]);

/**
 * `--people-files <path…>`: what the name-hygiene rule (PLAN §4) runs over the staged files before
 * every commit. Stage 4 runs on the *raw* text here — not after the email stage — because a file
 * about to be committed must not hold a listed name even inside an address. Listed hits print as
 * `file:line  <id>`; unclassified candidates print as tokens, for triage. Exit 1 on a listed hit.
 */
function peopleFiles(paths: string[]): void {
  const rule = peopleRule();
  const dict = givenNames();
  const files: string[] = [];
  const skipped: string[] = [];
  const walk = (p: string) => {
    let st: fs.Stats;
    try {
      st = fs.statSync(p);
    } catch {
      skipped.push(`${p} (gone — a staged deletion?)`);
      return;
    }
    if (st.isDirectory()) {
      for (const e of fs.readdirSync(p).sort()) if (!SKIP_DIRS.has(e)) walk(path.join(p, e));
    } else if (LOCKFILE.test(p)) skipped.push(`${p} (lockfile)`);
    else files.push(p);
  };
  for (const p of paths) walk(p);

  let listed = 0;
  const cands = new Map<string, { count: number; at: string }>();
  for (const f of files) {
    const buf = fs.readFileSync(f);
    if (buf.includes(0)) {
      skipped.push(`${f} (binary)`);
      continue;
    }
    const text = buf.toString("utf8");
    const lineAt = (off: number) => text.slice(0, off).split("\n").length;
    for (const l of findPeopleLeaks(text, rule)) {
      listed++;
      console.log(`  ✗ ${f}:${lineAt(l.offset)}  ${l.id} (${l.how})`);
    }
    for (const c of findPersonCandidates(text, rule, dict)) {
      const seen = cands.get(c.key);
      if (seen) seen.count++;
      else cands.set(c.key, { count: 1, at: `${f}:${lineAt(c.offset)}` });
    }
  }
  for (const s of skipped) console.log(`  · skipped ${s}`);
  if (cands.size) {
    console.log(`  unclassified candidates (warn-only; triage any real name into the list):`);
    for (const [key, v] of [...cands.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 40)) {
      console.log(`    ${String(v.count).padStart(3)}  ${key.padEnd(24)} ${v.at}`);
    }
    if (cands.size > 40) console.log(`    … and ${n(cands.size - 40)} more`);
  }
  console.log(`people-files: ${n(files.length)} file(s), ${listed} listed name(s), ${n(cands.size)} unclassified candidate(s)`);
  if (listed) process.exit(1);
}

async function main(): Promise<void> {
  if (opts.mode === "people-files") return peopleFiles(opts.paths);
  if (!fs.existsSync(DB_PATH)) fail(`No database at ${DB_PATH}. Run npm run ingest first.`);
  // our own connection, never getDb(): getDb() runs initSchema, which writes.
  const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
  try {
    if (opts.mode === "report") report(db);
    else if (opts.mode === "check") check(db);
    else if (opts.mode === "changed-sessions") changedSessions(db);
    else if (opts.mode === "sweep") sweep(db);
    else staleEnriched(db);
  } finally {
    db.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
