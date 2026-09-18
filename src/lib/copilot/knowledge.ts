/**
 * Knowledge-base access for the copilot: pre-synthesized narratives (project briefs,
 * portfolio overview, theme docs, FAQ) authored on the laptop via the build-knowledge
 * skill, synced into the `knowledge` table by scripts/knowledge-sync.ts, and read here.
 */
import { getDb } from "../db";
import { withOrFallback } from "../queries";

export interface KnowledgeRow {
  id: number;
  slug: string;
  kind: string;
  title: string;
  project_slug: string | null;
  content: string;
  sessions_through: string | null;
  generated_at: string | null;
}

const SECTION_CAP = 2400;

export function getProjectBrief(projectSlug: string): KnowledgeRow | undefined {
  return getDb()
    .prepare(`SELECT * FROM knowledge WHERE kind='project-brief' AND project_slug=?`)
    .get(projectSlug) as KnowledgeRow | undefined;
}

/** One knowledge doc by row id: what a knowledge chunk's `ref_id` points at. */
export function getKnowledgeById(id: number): KnowledgeRow | undefined {
  return getDb().prepare(`SELECT * FROM knowledge WHERE id=?`).get(id) as KnowledgeRow | undefined;
}

/**
 * Whole-document keyword search (FTS5 over `knowledge_fts`, AND then OR). The copilot's
 * search_knowledge no longer uses it: it runs the hybrid chunk search in src/lib/search.ts and
 * returns the matched section. This stays as the document-level keyword baseline for the eval.
 */
export function searchKnowledge(q: string, limit = 3): KnowledgeRow[] {
  const stmt = getDb().prepare(
    `SELECT k.* FROM knowledge_fts f JOIN knowledge k ON k.rowid = f.rowid
     WHERE knowledge_fts MATCH ? ORDER BY rank LIMIT ?`
  );
  const rows = withOrFallback(q, (match) => stmt.all(match, limit) as KnowledgeRow[]);
  return rows.map((r) => ({ ...r, content: r.content.slice(0, SECTION_CAP) }));
}
