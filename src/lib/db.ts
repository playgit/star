import Database from "better-sqlite3";
import path from "path";
import fs from "fs";

export const DB_PATH = process.env.STAR_DB_PATH ?? path.join(process.cwd(), "data", "star.db");

// In production (the deployed dashboard) the DB is a static artifact shipped
// from the laptop: open it read-only so there are no WAL/-shm sidecars and the
// bind mount can be :ro, making atomic file-swaps on enrichment pushes safe.
const READONLY = process.env.STAR_READONLY === "1";

let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (db) return db;
  if (READONLY) {
    db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
    return db;
  }
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  initSchema(db);
  return db;
}

function initSchema(db: Database.Database) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    root TEXT NOT NULL,
    path TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    readme_excerpt TEXT,
    is_fork INTEGER NOT NULL DEFAULT 0,
    is_git INTEGER NOT NULL DEFAULT 0,
    group_slug TEXT,
    tech TEXT NOT NULL DEFAULT '[]',
    first_session TEXT,
    last_session TEXT,
    session_count INTEGER NOT NULL DEFAULT 0,
    -- LLM-enriched fields
    tagline TEXT,
    overview TEXT,
    category TEXT,
    enriched_at TEXT,
    enrich_model TEXT
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL UNIQUE,
    date TEXT,
    slug TEXT,
    title TEXT,
    branch TEXT,
    commit_hash TEXT,
    summary TEXT,
    changes TEXT NOT NULL DEFAULT '[]',
    decisions TEXT,
    remaining_work TEXT,
    resumption TEXT,
    word_count INTEGER NOT NULL DEFAULT 0,
    tech TEXT NOT NULL DEFAULT '[]',
    -- 'wrapup' = parsed from .planning/sessions/*.md; 'git' = synthesized from commit history
    source TEXT NOT NULL DEFAULT 'wrapup',
    -- LLM-enriched fields
    headline TEXT,
    value_bullets TEXT,
    enriched_at TEXT,
    enrich_model TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_date ON sessions(date);
  CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id);

  CREATE VIRTUAL TABLE IF NOT EXISTS sessions_fts USING fts5(
    title, summary, headline, changes_text, project_slug, decisions, extra, bullets_text,
    content=''
  );

  CREATE VIRTUAL TABLE IF NOT EXISTS projects_fts USING fts5(
    slug, name, description, overview, tech_text, tagline, category, readme_excerpt,
    content=''
  );

  CREATE TABLE IF NOT EXISTS knowledge (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    project_slug TEXT,
    content TEXT NOT NULL,
    sessions_through TEXT,
    generated_at TEXT
  );

  CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
    slug, kind, title, project_slug, content,
    content=''
  );

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT
  );
  `);

  // migrate DBs created before the source column existed (preserves enrichments)
  const sessionCols = db.prepare(`PRAGMA table_info(sessions)`).all() as { name: string }[];
  if (!sessionCols.some((c) => c.name === "source")) {
    db.exec(`ALTER TABLE sessions ADD COLUMN source TEXT NOT NULL DEFAULT 'wrapup'`);
  }

  // FTS5 virtual tables can't ALTER-add columns: DBs created with the narrower
  // shape are dropped, recreated, and rebuilt in place (base tables are untouched).
  const sessionsFtsCols = db.prepare(`PRAGMA table_info(sessions_fts)`).all() as { name: string }[];
  const projectsFtsCols = db.prepare(`PRAGMA table_info(projects_fts)`).all() as { name: string }[];
  if (
    !sessionsFtsCols.some((c) => c.name === "decisions") ||
    !projectsFtsCols.some((c) => c.name === "tagline")
  ) {
    db.exec(`
    DROP TABLE sessions_fts;
    DROP TABLE projects_fts;
    CREATE VIRTUAL TABLE sessions_fts USING fts5(
      title, summary, headline, changes_text, project_slug, decisions, extra, bullets_text,
      content=''
    );
    CREATE VIRTUAL TABLE projects_fts USING fts5(
      slug, name, description, overview, tech_text, tagline, category, readme_excerpt,
      content=''
    );
    `);
    rebuildFts(db);
  }
}

export function rebuildFts(db: Database.Database) {
  db.exec(`INSERT INTO sessions_fts(sessions_fts) VALUES('delete-all');
           INSERT INTO projects_fts(projects_fts) VALUES('delete-all');`);
  const sessions = db
    .prepare(
      `SELECT s.rowid AS rid, s.title, s.summary, s.headline, s.changes, p.slug AS pslug,
              s.decisions, s.remaining_work, s.resumption, s.value_bullets
       FROM sessions s JOIN projects p ON p.id = s.project_id`
    )
    .all() as {
    rid: number;
    title: string | null;
    summary: string | null;
    headline: string | null;
    changes: string;
    pslug: string;
    decisions: string | null;
    remaining_work: string | null;
    resumption: string | null;
    value_bullets: string | null;
  }[];
  const insS = db.prepare(
    `INSERT INTO sessions_fts(rowid, title, summary, headline, changes_text, project_slug,
                              decisions, extra, bullets_text)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insP = db.prepare(
    `INSERT INTO projects_fts(rowid, slug, name, description, overview, tech_text,
                              tagline, category, readme_excerpt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  db.transaction(() => {
    for (const s of sessions) {
      let changesText = "";
      try {
        changesText = (JSON.parse(s.changes) as { path: string; description: string }[])
          .map((c) => `${c.path} ${c.description}`)
          .join("\n");
      } catch {
        /* ignore malformed changes JSON */
      }
      let bulletsText = "";
      try {
        bulletsText = (JSON.parse(s.value_bullets ?? "[]") as string[]).join("\n");
      } catch {
        /* ignore */
      }
      const extra = [s.remaining_work, s.resumption].filter(Boolean).join("\n");
      insS.run(
        s.rid,
        s.title ?? "",
        s.summary ?? "",
        s.headline ?? "",
        changesText,
        s.pslug,
        s.decisions ?? "",
        extra,
        bulletsText
      );
    }
    const projects = db
      .prepare(
        `SELECT rowid AS rid, slug, name, description, overview, tech,
                tagline, category, readme_excerpt FROM projects`
      )
      .all() as {
      rid: number;
      slug: string;
      name: string;
      description: string | null;
      overview: string | null;
      tech: string;
      tagline: string | null;
      category: string | null;
      readme_excerpt: string | null;
    }[];
    for (const p of projects) {
      let techText = "";
      try {
        techText = (JSON.parse(p.tech) as string[]).join(" ");
      } catch {
        /* ignore */
      }
      insP.run(
        p.rid,
        p.slug,
        p.name,
        p.description ?? "",
        p.overview ?? "",
        techText,
        p.tagline ?? "",
        p.category ?? "",
        p.readme_excerpt ?? ""
      );
    }
  })();
}

export function rebuildKnowledgeFts(db: Database.Database) {
  db.exec(`INSERT INTO knowledge_fts(knowledge_fts) VALUES('delete-all');`);
  const rows = db
    .prepare(`SELECT rowid AS rid, slug, kind, title, project_slug, content FROM knowledge`)
    .all() as {
    rid: number;
    slug: string;
    kind: string;
    title: string;
    project_slug: string | null;
    content: string;
  }[];
  const ins = db.prepare(
    `INSERT INTO knowledge_fts(rowid, slug, kind, title, project_slug, content)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  db.transaction(() => {
    for (const r of rows) ins.run(r.rid, r.slug, r.kind, r.title, r.project_slug ?? "", r.content);
  })();
}
