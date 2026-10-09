import Database from "better-sqlite3";
import path from "path";
import fs from "fs";
import * as sqliteVec from "sqlite-vec";
import { DEFAULT_EMBED_DIMS, getEmbedConfig } from "./llm/config";
import { initKgSchema } from "./kg/schema";

export const DB_PATH = process.env.STAR_DB_PATH ?? path.join(process.cwd(), "data", "star.db");

// In production (the deployed dashboard) the DB is a static artifact shipped
// from the laptop: open it read-only so there are no WAL/-shm sidecars and the
// bind mount can be :ro, making atomic file-swaps on enrichment pushes safe.
const READONLY = process.env.STAR_READONLY === "1";

export const VEC_DIMS_DEFAULT = DEFAULT_EMBED_DIMS;

let db: Database.Database | null = null;
let vecLoaded = false;

export function getDb(): Database.Database {
  if (db) return db;
  if (READONLY) {
    db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
    vecLoaded = loadVec(db);
    return db;
  }
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  vecLoaded = loadVec(db);
  initSchema(db);
  return db;
}

/**
 * Load sqlite-vec into a connection. SQLite extensions are per connection, so every open
 * needs this, read-only ones included. A failure is not fatal: vec0 tables and vec_*
 * functions are simply missing, and search degrades to keyword.
 */
export function loadVec(conn: Database.Database): boolean {
  try {
    sqliteVec.load(conn);
    return true;
  } catch (e) {
    console.warn(`[db] sqlite-vec not loaded (${(e as Error).message}) — semantic search disabled`);
    return false;
  }
}

/** Whether the main connection has sqlite-vec loaded. */
export function vecAvailable(): boolean {
  getDb();
  return vecLoaded;
}

let vecIndexMemo: { stamp: string; value: boolean } | null = null;

/** Changes whenever the DB's contents might have, WAL included. It keys the vec-index memo. */
function fileStamp(file: string): string {
  const mtime = (f: string) => {
    try {
      return String(fs.statSync(f).mtimeMs);
    } catch {
      return "-";
    }
  };
  return `${mtime(file)}|${mtime(`${file}-wal`)}`;
}

/**
 * Whether there is anything for semantic search to search: `vec_chunks` exists and holds at
 * least one vector. False when the table is missing (a DB from before embeddings), empty,
 * or sqlite-vec didn't load. Memoised for the main connection until the file changes, so a
 * dev server notices a fresh `npm run embed`.
 */
export function hasVecIndex(conn: Database.Database = getDb()): boolean {
  const isMain = conn === db;
  if (isMain && !vecLoaded) return false;
  const stamp = isMain ? fileStamp(DB_PATH) : null;
  if (stamp && vecIndexMemo?.stamp === stamp) return vecIndexMemo.value;
  let value = false;
  try {
    value = conn.prepare(`SELECT 1 FROM vec_chunks LIMIT 1`).get() !== undefined;
  } catch {
    value = false; // no such table, or no vec0 module on this connection
  }
  if (stamp) vecIndexMemo = { stamp, value };
  return value;
}

/**
 * The vector index. `kind` is a partition key (one KNN index per kind), `project_id` /
 * `is_card` / `ref_id` are metadata usable in a KNN's WHERE, and `+section` is auxiliary
 * (stored, not filterable). Its width is fixed at creation, and changing it later is
 * `npm run embed -- --rebuild`'s job. Bind chunk_id and the INTEGER metadata as BigInt:
 * better-sqlite3 binds a JS number as REAL, which vec0 rejects for these columns. Metadata
 * can't be NULL either, so a knowledge doc about no single project has project_id 0 here
 * (chunks.project_id keeps the NULL).
 *
 * chunk_size=256 is storage, not accuracy: vec0 preallocates whole blocks per partition, so the
 * default 1024 rounded 5.8k vectors up to 8 blocks (80 MB). At 256 the same vectors fit ~60 MB and
 * the KNN is unchanged - it is exact either way (measured in Session 5, npm run lab:quant).
 */
export function createVecTable(conn: Database.Database, dims: number): void {
  if (!Number.isInteger(dims) || dims <= 0) throw new Error(`invalid vector width: ${dims}`);
  conn.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS vec_chunks USING vec0(
    chunk_id INTEGER PRIMARY KEY,
    embedding FLOAT[${dims}] distance_metric=cosine,
    kind TEXT PARTITION KEY,
    project_id INTEGER, is_card INTEGER, ref_id INTEGER,
    +section TEXT,
    chunk_size=256
  )`);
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
    -- 'wrapup' = parsed from .planning/sessions/*.md or .planning/archive/*/sessions/*.md;
    -- 'git' = synthesized from commit history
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

  -- Embedding chunks: what was (or will be) embedded, one row per piece of a session /
  -- project / knowledge doc. text_hash drives the resumable reconcile in scripts/embed.ts.
  CREATE TABLE IF NOT EXISTS chunks (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,              -- 'session' | 'project' | 'knowledge'
    ref_id INTEGER NOT NULL,         -- the parent row's id
    project_id INTEGER,              -- owning project, when there is one
    section TEXT NOT NULL,           -- 'card' | 'summary' | 'decisions' | … | a ## heading
    seq INTEGER NOT NULL DEFAULT 0,  -- part number when a long section is split
    is_card INTEGER NOT NULL DEFAULT 0,
    text TEXT NOT NULL,              -- exactly what was embedded
    text_hash TEXT NOT NULL,
    token_est INTEGER NOT NULL,
    date TEXT,
    embedded_at TEXT,
    embed_model TEXT,
    UNIQUE(kind, ref_id, section, seq)
  );
  CREATE INDEX IF NOT EXISTS idx_chunks_ref ON chunks(kind, ref_id);
  CREATE INDEX IF NOT EXISTS idx_chunks_project ON chunks(project_id);
  CREATE INDEX IF NOT EXISTS idx_chunks_pending ON chunks(embedded_at);

  -- rowid = chunks.id, like the other contentless FTS tables
  CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, section, content='');

  -- The atlas (scripts/atlas.ts): every card chunk (or every chunk, with --level chunks) placed on
  -- a 2D map by UMAP and grouped by k-means. Rewritten wholesale on each run; the runtime only reads.
  CREATE TABLE IF NOT EXISTS atlas_points (
    chunk_id INTEGER PRIMARY KEY,    -- chunks.id when the map was built
    kind TEXT NOT NULL,              -- 'session' | 'project' | 'knowledge'
    ref_id INTEGER NOT NULL,         -- the parent row's id
    project_id INTEGER,              -- owning project; NULL for portfolio-wide knowledge docs
    x REAL NOT NULL,                 -- map position, both axes in [0, 1]
    y REAL NOT NULL,
    cluster_id INTEGER NOT NULL      -- atlas_clusters.id
  );
  CREATE INDEX IF NOT EXISTS idx_atlas_points_ref ON atlas_points(kind, ref_id);

  CREATE TABLE IF NOT EXISTS atlas_clusters (
    id INTEGER PRIMARY KEY,          -- 0 = the largest cluster
    label TEXT NOT NULL,             -- ≤ 4 words, written by an LLM from the points nearest the centre
    description TEXT,                -- ≤ 20 words
    cx REAL NOT NULL,                -- the centroid on the map, where the label is drawn
    cy REAL NOT NULL,
    size INTEGER NOT NULL,
    model TEXT,                      -- what wrote the label ('fallback' when no LLM answered)
    generated_at TEXT NOT NULL
  );
  `);

  initKgSchema(db);

  if (vecLoaded) createVecTable(db, getEmbedConfig().dims);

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

export function rebuildChunksFts(db: Database.Database) {
  const rows = db.prepare(`SELECT id, text, section FROM chunks`).all() as {
    id: number;
    text: string;
    section: string;
  }[];
  const ins = db.prepare(`INSERT INTO chunks_fts(rowid, text, section) VALUES (?, ?, ?)`);
  db.transaction(() => {
    db.exec(`INSERT INTO chunks_fts(chunks_fts) VALUES('delete-all');`);
    for (const r of rows) ins.run(r.id, r.text, r.section);
  })();
}
