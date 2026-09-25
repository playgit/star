/**
 * Sync knowledge/**\/*.md (curated narratives written via the build-knowledge skill)
 * into the `knowledge` table + knowledge_fts. Idempotent: upserts by slug, deletes
 * rows whose source file is gone, rebuilds the FTS index. Laptop-only — the deployed
 * dashboard receives the result inside star.db via `npm run push:db`.
 */
import fs from "fs";
import path from "path";
import matter from "gray-matter";
import { getDb, rebuildKnowledgeFts } from "../src/lib/db";
import { redact, peopleRuleOrExit } from "./lib/redactor";

const KNOWLEDGE_DIR = path.join(process.cwd(), "knowledge");
const KINDS = new Set(["overview", "project-brief", "theme", "faq"]);

interface KnowledgeFile {
  slug: string;
  kind: string;
  title: string;
  project_slug: string | null;
  content: string;
  sessions_through: string | null;
  generated_at: string | null;
}

/** YAML parses unquoted dates as Date objects — normalize either form to YYYY-MM-DD. */
function isoDate(v: unknown): string | null {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function walk(dir: string): string[] {
  let out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out = out.concat(walk(full));
    else if (entry.name.endsWith(".md")) out.push(full);
  }
  return out;
}

function loadFile(file: string): KnowledgeFile | null {
  const rel = path.relative(KNOWLEDGE_DIR, file);
  let data: Record<string, unknown>;
  let content: string;
  try {
    ({ data, content } = matter(fs.readFileSync(file, "utf8")));
  } catch (e) {
    console.warn(`skip ${rel}: frontmatter parse failed — ${(e as Error).message.split("\n")[0]}`);
    return null;
  }
  const kind = String(data.kind ?? "");
  if (!KINDS.has(kind)) {
    console.warn(`skip ${rel}: unknown kind "${kind}"`);
    return null;
  }
  const title = String(data.title ?? "").trim();
  if (!title || !content.trim()) {
    console.warn(`skip ${rel}: missing title or empty body`);
    return null;
  }
  // slug from path: projects/nexusos.md -> project-nexusos, themes/x.md -> theme-x
  const base = rel.replace(/\.md$/, "").split(path.sep).join("-");
  // Seam 4 of 4 (.planning/hostname-redaction PLAN §2). The seven affected briefs are also fixed
  // at source, but /build-knowledge regenerates them from the DB — so this is the guard that keeps
  // the next regeneration clean without a second human pass. All four stages, people included
  // (.planning/name-redaction PLAN §2): the files are scrubbed by hand, this is the backstop.
  return {
    slug: base,
    kind,
    title: redact(title),
    project_slug: data.project ? String(data.project) : null,
    content: redact(content.trim()),
    sessions_through: isoDate(data.sessions_through),
    generated_at: isoDate(data.generated),
  };
}

function main() {
  peopleRuleOrExit();
  if (!fs.existsSync(KNOWLEDGE_DIR)) {
    console.error(`No ${KNOWLEDGE_DIR} directory — nothing to sync.`);
    process.exit(1);
  }
  const db = getDb();
  const files = walk(KNOWLEDGE_DIR).map(loadFile).filter((f): f is KnowledgeFile => f !== null);

  const upsert = db.prepare(
    `INSERT INTO knowledge (slug, kind, title, project_slug, content, sessions_through, generated_at)
     VALUES (@slug, @kind, @title, @project_slug, @content, @sessions_through, @generated_at)
     ON CONFLICT(slug) DO UPDATE SET
       kind=excluded.kind, title=excluded.title, project_slug=excluded.project_slug,
       content=excluded.content, sessions_through=excluded.sessions_through,
       generated_at=excluded.generated_at`
  );
  const removed = db.transaction(() => {
    for (const f of files) upsert.run(f);
    const keep = files.map((f) => f.slug);
    const placeholders = keep.map(() => "?").join(",");
    const del = keep.length
      ? db.prepare(`DELETE FROM knowledge WHERE slug NOT IN (${placeholders})`).run(...keep)
      : db.prepare(`DELETE FROM knowledge`).run();
    return del.changes;
  })();
  rebuildKnowledgeFts(db);
  // The graph step's staleness check (sync-data.sh) reads this the same way it reads ingest.ts's
  // last_ingest: it can't tell whether content actually changed (every upsert fires regardless),
  // so it treats "synced" as "maybe changed" and rebuilds the graph — cheap (~2.5 s warm) either way.
  db.prepare(
    "INSERT INTO meta(key,value) VALUES('last_knowledge_sync', datetime('now')) ON CONFLICT(key) DO UPDATE SET value=datetime('now')"
  ).run();

  const byKind = new Map<string, number>();
  for (const f of files) byKind.set(f.kind, (byKind.get(f.kind) ?? 0) + 1);
  const parts = [...byKind.entries()].map(([k, n]) => `${k}: ${n}`).join(", ");
  console.log(`Synced ${files.length} knowledge docs (${parts}); removed ${removed} stale row(s).`);
}

main();
