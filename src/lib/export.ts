/**
 * "Download all my data": the readable archive behind `/export`.
 *
 * Everything here reads the DB, so the export holds exactly what the dashboard serves: text that
 * has already been through `redactText` at the write path and, on the box, `push-db.sh`'s guard.
 * The raw `.planning/sessions/*.md` files are not on the devserver, so each session log is rebuilt
 * from its row in the `/wrapup` shape. The `data/*.json` copies are the lossless version.
 */
import { strToU8, zipSync, type Zippable } from "fflate";
import { getDb } from "./db";

interface ProjectExportRow {
  id: number;
  slug: string;
  name: string;
  path: string;
  description: string | null;
  readme_excerpt: string | null;
  is_fork: number;
  is_git: number;
  group_slug: string | null;
  tech: string;
  first_session: string | null;
  last_session: string | null;
  session_count: number;
  tagline: string | null;
  overview: string | null;
  category: string | null;
  enriched_at: string | null;
  enrich_model: string | null;
}

interface SessionExportRow {
  id: number;
  project_id: number;
  project_slug: string;
  file_path: string;
  date: string | null;
  slug: string | null;
  title: string | null;
  branch: string | null;
  commit_hash: string | null;
  summary: string | null;
  changes: string;
  decisions: string | null;
  remaining_work: string | null;
  resumption: string | null;
  word_count: number;
  tech: string;
  source: string;
  headline: string | null;
  value_bullets: string | null;
  enriched_at: string | null;
  enrich_model: string | null;
}

interface KnowledgeExportRow {
  id: number;
  slug: string;
  kind: string;
  title: string;
  project_slug: string | null;
  content: string;
  sessions_through: string | null;
  generated_at: string | null;
}

interface SessionChange {
  path?: string;
  description?: string;
}

export interface ExportSummary {
  sessions: number;
  projects: number;
  knowledge: number;
  firstDate: string | null;
  lastDate: string | null;
  lastIngest: string | null;
}

function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

/** A YAML scalar that survives colons, quotes and leading symbols: JSON strings are valid YAML. */
function yamlValue(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => JSON.stringify(String(x))).join(", ")}]`;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(String(v));
}

function frontmatter(fields: Record<string, unknown>): string {
  const lines = Object.entries(fields)
    .filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => `${k}: ${yamlValue(v)}`);
  return `---\n${lines.join("\n")}\n---\n`;
}

function section(title: string, body: string | null | undefined): string {
  const text = body?.trim();
  return text ? `\n## ${title}\n\n${text}\n` : "";
}

/** A filesystem-safe path segment. */
function safe(s: string): string {
  return s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "untitled";
}

export function sessionMarkdown(s: SessionExportRow): string {
  const bullets = parseJson<string[]>(s.value_bullets, []);
  const changes = parseJson<SessionChange[]>(s.changes, []);
  const changesMd = changes
    .map((c) => (c.path ? `- \`${c.path}\`: ${c.description ?? ""}` : `- ${c.description ?? ""}`).trimEnd())
    .join("\n");
  return (
    frontmatter({
      id: s.id,
      date: s.date,
      project: s.project_slug,
      title: s.title,
      headline: s.headline,
      branch: s.branch,
      commit: s.commit_hash,
      source: s.source,
      tech: parseJson<string[]>(s.tech, []),
    }) +
    `\n# ${s.title ?? s.slug ?? `Session ${s.id}`}\n` +
    section("Summary", s.summary) +
    section("Value", bullets.map((b) => `- ${b}`).join("\n")) +
    section("Changes", changesMd) +
    section("Decisions", s.decisions) +
    section("Remaining work", s.remaining_work) +
    section("Resumption", s.resumption)
  );
}

export function projectMarkdown(p: ProjectExportRow): string {
  return (
    frontmatter({
      slug: p.slug,
      category: p.category,
      group: p.group_slug,
      fork: p.is_fork ? true : undefined,
      sessions: p.session_count,
      first_session: p.first_session,
      last_session: p.last_session,
      tech: parseJson<string[]>(p.tech, []),
    }) +
    `\n# ${p.name}\n` +
    (p.tagline?.trim() ? `\n_${p.tagline.trim()}_\n` : "") +
    section("Overview", p.overview) +
    section("Description", p.description)
  );
}

export function knowledgeMarkdown(k: KnowledgeExportRow): string {
  if (k.content.trimStart().startsWith("---")) return k.content;
  return (
    frontmatter({
      title: k.title,
      kind: k.kind,
      project: k.project_slug,
      sessions_through: k.sessions_through,
      generated_at: k.generated_at,
    }) +
    "\n" +
    k.content
  );
}

function readAll() {
  const db = getDb();
  const projects = db.prepare(`SELECT * FROM projects ORDER BY slug`).all() as ProjectExportRow[];
  const sessions = db
    .prepare(
      `SELECT s.*, p.slug AS project_slug FROM sessions s JOIN projects p ON p.id = s.project_id
       ORDER BY p.slug, s.date, s.id`,
    )
    .all() as SessionExportRow[];
  const knowledge = db.prepare(`SELECT * FROM knowledge ORDER BY kind, slug`).all() as KnowledgeExportRow[];
  const meta = Object.fromEntries(
    (db.prepare(`SELECT key, value FROM meta ORDER BY key`).all() as { key: string; value: string }[]).map(
      (r) => [r.key, r.value],
    ),
  );
  return { projects, sessions, knowledge, meta };
}

export function getExportSummary(): ExportSummary {
  const db = getDb();
  const count = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
  const range = db
    .prepare(`SELECT MIN(date) AS first, MAX(date) AS last FROM sessions WHERE date IS NOT NULL`)
    .get() as { first: string | null; last: string | null };
  const lastIngest = db.prepare(`SELECT value FROM meta WHERE key = 'last_ingest'`).get() as
    | { value: string }
    | undefined;
  return {
    sessions: count("sessions"),
    projects: count("projects"),
    knowledge: count("knowledge"),
    firstDate: range.first,
    lastDate: range.last,
    lastIngest: lastIngest?.value ?? null,
  };
}

function readme(stamp: string, s: ExportSummary): string {
  return `# Star export — ${stamp}

Everything the Star portfolio dashboard holds, as of the last sync (${s.lastIngest ?? "unknown"}).

- \`sessions/<project>/<date>-<slug>.md\` — ${s.sessions} session logs, rebuilt from the database in the
  /wrapup shape, with the enriched headline and value bullets added.
- \`projects/<slug>.md\` — ${s.projects} projects: tagline, overview, description, tech.
- \`knowledge/<kind>/<slug>.md\` — ${s.knowledge} knowledge-base documents (briefs, overview, themes, FAQ).
- \`data/*.json\` — every row of sessions, projects, knowledge and meta, JSON columns parsed.
  This is the lossless copy; the Markdown is for reading.

The text is **redacted**: hostnames, emails, IPs and people's names were replaced at ingest,
exactly as the dashboard shows them. The full database (vectors, search index, graph) is the
separate \`.sqlite\` download on the same page.
`;
}

/** Today's date as YYYY-MM-DD, for filenames. */
export function exportStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export function buildExportZip(stamp = exportStamp()): Uint8Array {
  const { projects, sessions, knowledge, meta } = readAll();
  const root = `star-export-${stamp}`;
  const files: Zippable = {};
  const put = (p: string, text: string) => {
    files[`${root}/${p}`] = strToU8(text);
  };

  const used = new Set<string>();
  for (const s of sessions) {
    const base = `sessions/${safe(s.project_slug)}/${s.date ?? "undated"}-${safe(s.slug ?? s.title ?? String(s.id))}`;
    const p = used.has(`${base}.md`) ? `${base}-${s.id}.md` : `${base}.md`;
    used.add(p);
    put(p, sessionMarkdown(s));
  }
  for (const p of projects) put(`projects/${safe(p.slug)}.md`, projectMarkdown(p));
  for (const k of knowledge) put(`knowledge/${safe(k.kind)}/${safe(k.slug)}.md`, knowledgeMarkdown(k));

  const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
  put(
    "data/sessions.json",
    json(
      sessions.map((s) => ({
        ...s,
        changes: parseJson(s.changes, []),
        tech: parseJson(s.tech, []),
        value_bullets: parseJson(s.value_bullets, null),
      })),
    ),
  );
  put("data/projects.json", json(projects.map((p) => ({ ...p, tech: parseJson(p.tech, []) }))));
  put("data/knowledge.json", json(knowledge));
  put("data/meta.json", json(meta));

  const summary: ExportSummary = {
    sessions: sessions.length,
    projects: projects.length,
    knowledge: knowledge.length,
    firstDate: null,
    lastDate: null,
    lastIngest: meta.last_ingest ?? null,
  };
  put("README.md", readme(stamp, summary));

  return zipSync(files, { level: 6 });
}
