/**
 * Report which copilot project briefs have fallen behind the session data.
 *
 * Shared by two callers so the staleness rule lives in exactly one place:
 *   - the /build-knowledge skill (step 1 worklist)  -> `--json`
 *   - scripts/sync-data.sh (closing nudge)          -> the default one-liner
 *
 * Reads the brief FILES (not the `knowledge` table) so the answer is correct
 * whether or not `npm run knowledge:sync` has run since they were last edited.
 * Always exits 0 — a stale brief is a nudge, never a pipeline failure.
 */
import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import matter from "gray-matter";
import { DB_PATH } from "../src/lib/db";

const BRIEF_DIR = path.join(process.cwd(), "knowledge", "projects");

/** Briefs are only written for projects with a real history — mirror that bar here. */
const MIN_SESSIONS = 5;

interface Project {
  slug: string;
  name: string;
  last_session: string | null;
  session_count: number;
}

type Status = "fresh" | "stale" | "missing";

interface Entry extends Project {
  status: Status;
  sessions_through: string | null;
}

/** YAML parses an unquoted date as a Date — normalize either form to YYYY-MM-DD. */
function isoDate(v: unknown): string | null {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function sessionsThrough(slug: string): { exists: boolean; through: string | null } {
  const file = path.join(BRIEF_DIR, `${slug}.md`);
  if (!fs.existsSync(file)) return { exists: false, through: null };
  try {
    return { exists: true, through: isoDate(matter(fs.readFileSync(file, "utf8")).data.sessions_through) };
  } catch {
    // Unparseable frontmatter can't prove freshness — treat it as needing a rewrite.
    return { exists: true, through: null };
  }
}

function main() {
  const asJson = process.argv.includes("--json");

  if (!fs.existsSync(DB_PATH)) {
    if (asJson) console.log(JSON.stringify({ error: "no-db", entries: [] }, null, 1));
    else console.log(`no ${path.relative(process.cwd(), DB_PATH)} yet - run 'npm run ingest' first.`);
    return;
  }

  const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
  const projects = db
    .prepare(
      `SELECT slug, name, last_session, session_count FROM projects
       WHERE is_fork = 0 AND session_count >= ? ORDER BY session_count DESC`
    )
    .all(MIN_SESSIONS) as Project[];
  db.close();

  const entries: Entry[] = projects.map((p) => {
    const { exists, through } = sessionsThrough(p.slug);
    const status: Status = !exists ? "missing" : !through || (p.last_session ?? "") > through ? "stale" : "fresh";
    return { ...p, status, sessions_through: through };
  });

  if (asJson) {
    console.log(JSON.stringify({ minSessions: MIN_SESSIONS, entries }, null, 1));
    return;
  }

  const behind = entries.filter((e) => e.status !== "fresh");
  if (!behind.length) {
    console.log(`all ${entries.length} project briefs are current.`);
    return;
  }
  const names = behind.slice(0, 5).map((e) => e.slug).join(", ");
  const more = behind.length > 5 ? `, +${behind.length - 5} more` : "";
  console.log(`${behind.length} of ${entries.length} project briefs need rebuilding (${names}${more})`);
}

main();
