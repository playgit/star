/**
 * The knowledge-graph tables. `initKgSchema` runs inside `initSchema` (src/lib/db.ts), so every
 * writable open creates them; `scripts/build-graph.ts` fills them. The CHECK lists come from
 * `src/lib/kg/types.ts`. See docs/lab/06-knowledge-graphs.md.
 */
import type Database from "better-sqlite3";
import { NODE_TYPES, RELS } from "./types";

const inList = (xs: readonly string[]) => xs.map((x) => `'${x}'`).join(",");

export const KG_DDL = `
  -- One row per entity or document. canonical_key is the exact-match identity:
  -- '<Type>:<normName>' ('Component:<project slug>/<normName>' for project-scoped types).
  CREATE TABLE IF NOT EXISTS kg_nodes (
    id INTEGER PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN (${inList(NODE_TYPES)})),
    name TEXT NOT NULL,
    canonical_key TEXT NOT NULL UNIQUE,
    description TEXT,
    project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    ref_id INTEGER,                  -- sessions.id / knowledge.id / projects.id for document-backed nodes
    first_seen TEXT,
    last_seen TEXT,
    mention_count INTEGER NOT NULL DEFAULT 0,
    session_count INTEGER NOT NULL DEFAULT 0,
    degree INTEGER NOT NULL DEFAULT 0 -- distinct neighbours, Session/Knowledge nodes not counted
  );
  CREATE INDEX IF NOT EXISTS idx_kg_nodes_type ON kg_nodes(type);
  CREATE INDEX IF NOT EXISTS idx_kg_nodes_project ON kg_nodes(project_id);
  CREATE INDEX IF NOT EXISTS idx_kg_nodes_ref ON kg_nodes(type, ref_id);

  -- Every surface form that resolves to a node, keyed like canonical_key.
  CREATE TABLE IF NOT EXISTS kg_aliases (
    alias_key TEXT PRIMARY KEY,
    node_id INTEGER NOT NULL REFERENCES kg_nodes(id) ON DELETE CASCADE,
    surface TEXT NOT NULL,           -- the text as first seen
    how TEXT NOT NULL,               -- 'seed' | 'exact' | 'override' | 'embed:<cos>' …
    n INTEGER NOT NULL DEFAULT 1     -- times seen
  );
  CREATE INDEX IF NOT EXISTS idx_kg_aliases_node ON kg_aliases(node_id);

  CREATE TABLE IF NOT EXISTS kg_edges (
    id INTEGER PRIMARY KEY,
    src INTEGER NOT NULL REFERENCES kg_nodes(id) ON DELETE CASCADE,
    dst INTEGER NOT NULL REFERENCES kg_nodes(id) ON DELETE CASCADE,
    rel TEXT NOT NULL CHECK (rel IN (${inList(RELS)})),
    source TEXT NOT NULL,            -- 'fk' | 'tech' | 'group' | 'fork' | 'link' | 'llm'
    weight REAL NOT NULL DEFAULT 1,
    evidence_count INTEGER NOT NULL DEFAULT 0,
    first_seen TEXT,
    last_seen TEXT,
    UNIQUE (src, dst, rel)
  );
  CREATE INDEX IF NOT EXISTS idx_kg_edges_src ON kg_edges(src);
  CREATE INDEX IF NOT EXISTS idx_kg_edges_dst ON kg_edges(dst);

  -- Provenance: the quote (and where it came from) behind an edge or a node.
  CREATE TABLE IF NOT EXISTS kg_mentions (
    id INTEGER PRIMARY KEY,
    edge_id INTEGER REFERENCES kg_edges(id) ON DELETE CASCADE,
    node_id INTEGER REFERENCES kg_nodes(id) ON DELETE CASCADE,
    session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
    knowledge_id INTEGER REFERENCES knowledge(id) ON DELETE CASCADE,
    quote TEXT,
    field TEXT                       -- the section the quote was found in
  );
  CREATE INDEX IF NOT EXISTS idx_kg_mentions_edge ON kg_mentions(edge_id);
  CREATE INDEX IF NOT EXISTS idx_kg_mentions_node ON kg_mentions(node_id);
  CREATE INDEX IF NOT EXISTS idx_kg_mentions_session ON kg_mentions(session_id);

  -- The LLM's reply per session (scripts/extract-graph.ts), checked against the session's text,
  -- so the graph can be rebuilt without re-asking. graph:build never deletes these, but deleting
  -- the session does (ON DELETE CASCADE), which is why ingest only prunes a session with --prune.
  CREATE TABLE IF NOT EXISTS kg_raw (
    session_id INTEGER PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    prompt_version TEXT NOT NULL,
    model TEXT,                      -- NULL: too little text to ask, stored empty
    json TEXT,                       -- StoredExtraction: kept entities + relations, dropped relations, stats
    input_chars INTEGER,
    prompt_tokens INTEGER,
    completion_tokens INTEGER,
    dropped_relations INTEGER NOT NULL DEFAULT 0, -- relations whose quote failed verifyQuote
    extracted_at TEXT
  );

  -- rowid = kg_nodes.id, like the other contentless FTS tables
  CREATE VIRTUAL TABLE IF NOT EXISTS kg_nodes_fts USING fts5(name, description, aliases, type, content='');
`;

export function initKgSchema(db: Database.Database): void {
  db.exec(KG_DDL);
}

/** Wipe and refill `kg_nodes_fts` from `kg_nodes` and their aliases' surfaces. */
export function rebuildKgFts(db: Database.Database): void {
  const rows = db
    .prepare(
      `SELECT n.id, n.name, n.description, n.type,
              (SELECT group_concat(a.surface, ' ') FROM kg_aliases a WHERE a.node_id = n.id) AS aliases
       FROM kg_nodes n`
    )
    .all() as { id: number; name: string; description: string | null; type: string; aliases: string | null }[];
  const ins = db.prepare(`INSERT INTO kg_nodes_fts(rowid, name, description, aliases, type) VALUES (?, ?, ?, ?, ?)`);
  db.transaction(() => {
    db.exec(`INSERT INTO kg_nodes_fts(kg_nodes_fts) VALUES('delete-all');`);
    for (const r of rows) ins.run(r.id, r.name, r.description ?? "", r.aliases ?? "", r.type);
  })();
}
