/**
 * The chunk specs the index *should* hold, built from the current DB rows. scripts/embed.ts
 * reconciles the `chunks` table against this, and scripts/lab/chunk-stats.ts profiles it.
 * Scripts only: the runtime reads `chunks`, never the source rows.
 */
import type Database from "better-sqlite3";
import {
  knowledgeChunks,
  projectChunks,
  sessionChunks,
  type ChunkKind,
  type ChunkSpec,
  type KnowledgeChunkInput,
  type ProjectChunkInput,
  type SessionChunkInput,
  type SessionSection,
} from "../../src/lib/chunking";

export const CHUNK_KINDS: readonly ChunkKind[] = ["session", "project", "knowledge"];

/** Narrows a run to one kind, or to one parent row (`ref` needs `kind`: ids repeat across tables). */
export interface ChunkScope {
  kind?: ChunkKind;
  ref?: number;
}

export function loadChunkSpecs(
  db: Database.Database,
  scope: ChunkScope,
  sections: ReadonlySet<SessionSection>
): ChunkSpec[] {
  const wants = (k: ChunkKind) => !scope.kind || scope.kind === k;
  const refFilter = (col: string) => (scope.ref === undefined ? "" : `WHERE ${col} = ?`);
  const params = scope.ref === undefined ? [] : [scope.ref];
  const out: ChunkSpec[] = [];

  if (wants("session")) {
    const rows = db
      .prepare(
        `SELECT s.id, s.project_id, s.date, s.title, s.summary, s.decisions, s.remaining_work,
                s.resumption, s.changes, s.headline, s.value_bullets,
                p.slug AS project_slug, p.name AS project_name
         FROM sessions s JOIN projects p ON p.id = s.project_id ${refFilter("s.id")} ORDER BY s.id`
      )
      .all(...params) as SessionChunkInput[];
    for (const r of rows) out.push(...sessionChunks(r, sections));
  }

  if (wants("project")) {
    const rows = db
      .prepare(
        `SELECT id, slug, name, category, tagline, tech, overview, description, readme_excerpt, last_session
         FROM projects ${refFilter("id")} ORDER BY id`
      )
      .all(...params) as ProjectChunkInput[];
    for (const r of rows) out.push(...projectChunks(r));
  }

  if (wants("knowledge")) {
    const rows = db
      .prepare(
        `SELECT k.id, p.id AS project_id, k.kind, k.title, k.project_slug, k.content, k.sessions_through
         FROM knowledge k LEFT JOIN projects p ON p.slug = k.project_slug ${refFilter("k.id")} ORDER BY k.id`
      )
      .all(...params) as KnowledgeChunkInput[];
    for (const r of rows) out.push(...knowledgeChunks(r));
  }

  return out;
}
