import { getDb } from "./db";

export interface ProjectRow {
  id: number;
  slug: string;
  root: string;
  path: string;
  name: string;
  description: string | null;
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
}

export interface SessionRow {
  id: number;
  project_id: number;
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
  source: "wrapup" | "git";
  headline: string | null;
  value_bullets: string | null;
  project_slug?: string;
  project_name?: string;
}

export function getStats() {
  const db = getDb();
  const s = db
    .prepare(
      // `first` ignores the lone 2025-02-25 it-assets session (a documented typo for
      // 2026-02-25, see CLAUDE.md) so the displayed range/month-span starts at the first
      // real session (2025-12-04); sessions/active_days still count it.
      `SELECT COUNT(*) AS sessions, COUNT(DISTINCT date) AS active_days,
              MIN(CASE WHEN date <> '2025-02-25' THEN date END) AS first, MAX(date) AS last
       FROM sessions WHERE date IS NOT NULL`
    )
    .get() as { sessions: number; active_days: number; first: string; last: string };
  const p = db
    .prepare(`SELECT COUNT(*) AS projects, SUM(CASE WHEN session_count > 0 THEN 1 ELSE 0 END) AS active_projects FROM projects`)
    .get() as { projects: number; active_projects: number };
  const techSet = new Set<string>();
  for (const row of db.prepare(`SELECT tech FROM projects`).all() as { tech: string }[]) {
    try {
      for (const t of JSON.parse(row.tech) as string[]) techSet.add(t);
    } catch {
      /* ignore */
    }
  }
  return { ...s, ...p, technologies: techSet.size };
}

/** date -> session count, for the contribution graph */
export function getDailyCounts(projectId?: number): Map<string, number> {
  const db = getDb();
  const rows = (
    projectId
      ? db.prepare(`SELECT date, COUNT(*) AS n FROM sessions WHERE date IS NOT NULL AND project_id=? GROUP BY date`).all(projectId)
      : db.prepare(`SELECT date, COUNT(*) AS n FROM sessions WHERE date IS NOT NULL GROUP BY date`).all()
  ) as { date: string; n: number }[];
  return new Map(rows.map((r) => [r.date, r.n]));
}

export type ProjectSort = "activity" | "recent" | "oldest" | "name";

export interface ProjectFilter {
  q?: string;
  category?: string;
  tech?: string;
  includeForks?: boolean;
  sort?: ProjectSort;
}

export function getProjects(filter: ProjectFilter = {}): ProjectRow[] {
  const db = getDb();
  let rows: ProjectRow[];
  if (filter.q) {
    const match = ftsQuery(filter.q);
    rows = db
      .prepare(
        `SELECT p.* FROM projects_fts f JOIN projects p ON p.rowid = f.rowid
         WHERE projects_fts MATCH ? ORDER BY rank`
      )
      .all(match) as ProjectRow[];
  } else {
    rows = db.prepare(`SELECT * FROM projects`).all() as ProjectRow[];
  }
  if (!filter.includeForks) rows = rows.filter((r) => !r.is_fork);
  if (filter.category) rows = rows.filter((r) => r.category === filter.category);
  if (filter.tech) {
    rows = rows.filter((r) => {
      try {
        return (JSON.parse(r.tech) as string[]).includes(filter.tech!);
      } catch {
        return false;
      }
    });
  }
  const sort = filter.sort ?? "activity";
  if (!filter.q || sort !== "activity") {
    rows.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "recent") return (b.last_session ?? "").localeCompare(a.last_session ?? "");
      if (sort === "oldest") return (a.first_session ?? "9999").localeCompare(b.first_session ?? "9999");
      return b.session_count - a.session_count || a.name.localeCompare(b.name);
    });
  }
  return rows;
}

export function getProject(slug: string): ProjectRow | undefined {
  return getDb().prepare(`SELECT * FROM projects WHERE slug=?`).get(slug) as ProjectRow | undefined;
}

export function getProjectSessions(projectId: number): SessionRow[] {
  return getDb()
    .prepare(`SELECT * FROM sessions WHERE project_id=? ORDER BY date DESC, id DESC`)
    .all(projectId) as SessionRow[];
}

export function getSession(id: number): SessionRow | undefined {
  return getDb()
    .prepare(
      `SELECT s.*, p.slug AS project_slug, p.name AS project_name
       FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id=?`
    )
    .get(id) as SessionRow | undefined;
}

export function getSessionsOnDate(date: string): SessionRow[] {
  return getDb()
    .prepare(
      `SELECT s.*, p.slug AS project_slug, p.name AS project_name
       FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.date=? ORDER BY p.slug`
    )
    .all(date) as SessionRow[];
}

export function getRecentSessions(limit = 15, offset = 0): SessionRow[] {
  return getDb()
    .prepare(
      `SELECT s.*, p.slug AS project_slug, p.name AS project_name
       FROM sessions s JOIN projects p ON p.id = s.project_id
       WHERE s.date IS NOT NULL ORDER BY s.date DESC, s.id DESC LIMIT ? OFFSET ?`
    )
    .all(limit, offset) as SessionRow[];
}

/** One row either side of a session in the global (date DESC, id DESC) sequence. */
export interface SessionNeighbour {
  id: number;
  date: string;
  title: string | null;
  project_slug: string;
}

/**
 * Neighbours are found with a row-value comparison, not a date comparison: `date` is only
 * day-resolution and dozens of sessions share one, so comparing on date alone would skip
 * every same-day sibling. "older"/"newer" follow the day page's direction convention.
 */
export function getAdjacentSessions(
  date: string | null,
  id: number
): { older?: SessionNeighbour; newer?: SessionNeighbour } {
  // A session with no date has no place in the sequence.
  if (!date) return {};
  const pick = (cmp: "<" | ">", dir: "DESC" | "ASC") =>
    getDb()
      .prepare(
        `SELECT s.id, s.date, s.title, p.slug AS project_slug
         FROM sessions s JOIN projects p ON p.id = s.project_id
         WHERE s.date IS NOT NULL AND (s.date, s.id) ${cmp} (?, ?)
         ORDER BY s.date ${dir}, s.id ${dir} LIMIT 1`
      )
      .get(date, id) as SessionNeighbour | undefined;
  return { older: pick("<", "DESC"), newer: pick(">", "ASC") };
}

export interface SearchHit extends SessionRow {
  snippet: string;
}

/** Escape user input into a safe FTS5 MATCH expression (quoted prefix terms). */
export function ftsQuery(q: string): string {
  const terms = q
    .replace(/["'*():^\-]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);
  if (!terms.length) return '""';
  return terms.map((t) => `"${t}"*`).join(" ");
}

export function searchSessions(q: string, opts: { project?: string; limit?: number } = {}): SearchHit[] {
  const db = getDb();
  const match = ftsQuery(q);
  let rows = db
    .prepare(
      `SELECT s.*, p.slug AS project_slug, p.name AS project_name,
              snippet(sessions_fts, -1, '<mark>', '</mark>', '…', 24) AS snippet
       FROM sessions_fts f
       JOIN sessions s ON s.rowid = f.rowid
       JOIN projects p ON p.id = s.project_id
       WHERE sessions_fts MATCH ?
       ORDER BY rank LIMIT ?`
    )
    .all(match, opts.limit ?? 100) as SearchHit[];
  if (opts.project) rows = rows.filter((r) => r.project_slug === opts.project);
  return rows;
}

export interface TechStat {
  tech: string;
  projects: number;
  sessions: number;
}

export function getTechStats(): TechStat[] {
  const db = getDb();
  const byTech = new Map<string, { projects: Set<string>; sessions: number }>();
  const projs = db.prepare(`SELECT slug, tech FROM projects WHERE is_fork=0`).all() as { slug: string; tech: string }[];
  for (const p of projs) {
    try {
      for (const t of JSON.parse(p.tech) as string[]) {
        if (!byTech.has(t)) byTech.set(t, { projects: new Set(), sessions: 0 });
        byTech.get(t)!.projects.add(p.slug);
      }
    } catch {
      /* ignore */
    }
  }
  const sess = db
    .prepare(`SELECT s.tech FROM sessions s JOIN projects p ON p.id=s.project_id WHERE p.is_fork=0`)
    .all() as { tech: string }[];
  for (const s of sess) {
    try {
      for (const t of JSON.parse(s.tech) as string[]) {
        if (!byTech.has(t)) byTech.set(t, { projects: new Set(), sessions: 0 });
        byTech.get(t)!.sessions++;
      }
    } catch {
      /* ignore */
    }
  }
  return [...byTech.entries()]
    .map(([tech, v]) => ({ tech, projects: v.projects.size, sessions: v.sessions }))
    .sort((a, b) => b.sessions - a.sessions || b.projects - a.projects);
}

export function getCategories(): { category: string; n: number }[] {
  return getDb()
    .prepare(
      `SELECT category, COUNT(*) AS n FROM projects
       WHERE category IS NOT NULL AND is_fork=0 GROUP BY category ORDER BY n DESC`
    )
    .all() as { category: string; n: number }[];
}

/** Per-project weekly counts for sparklines: array of counts, oldest→newest. */
export function getWeeklyActivity(projectId: number, weeks = 26): number[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT strftime('%Y-%W', date) AS wk, COUNT(*) AS n FROM sessions
       WHERE project_id=? AND date IS NOT NULL GROUP BY wk ORDER BY wk`
    )
    .all(projectId) as { wk: string; n: number }[];
  if (!rows.length) return [];
  const byWeek = new Map(rows.map((r) => [r.wk, r.n]));
  const out: number[] = [];
  const now = new Date();
  for (let i = weeks - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 7 * 86400000);
    const wk = `${d.getFullYear()}-${String(getWeekNum(d)).padStart(2, "0")}`;
    out.push(byWeek.get(wk) ?? 0);
  }
  return out;
}

function getWeekNum(d: Date): number {
  // matches SQLite strftime('%W'): week of year, Monday-based, 00-53
  const jan1 = new Date(d.getFullYear(), 0, 1);
  const days = Math.floor((d.getTime() - jan1.getTime()) / 86400000);
  return Math.floor((days + ((jan1.getDay() + 6) % 7)) / 7);
}
