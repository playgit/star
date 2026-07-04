/**
 * Deterministic ingest: scan _Dev/_PRJ project roots, parse session summaries,
 * mine project metadata, and load everything into data/star.db.
 * Re-runnable: upserts by path, then rebuilds FTS.
 */
import fs from "fs";
import path from "path";
import { getDb, rebuildFts } from "../src/lib/db";
import { parseSession } from "../src/lib/parse-session";
import { extractTech, techFromManifest } from "../src/lib/tech";

interface Config {
  roots: { label: string; path: string }[];
  sessionsGlob: string;
  skipEntries: string[];
  forks: string[];
  groups: Record<string, string[]>;
}

const config: Config = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "config", "portfolio.json"), "utf8")
);

const groupOf = new Map<string, string>();
for (const [group, members] of Object.entries(config.groups)) {
  for (const m of members) groupOf.set(m, group);
}

const db = getDb();

const upsertProject = db.prepare(`
  INSERT INTO projects (slug, root, path, name, description, readme_excerpt, is_fork, is_git, group_slug, tech,
                        first_session, last_session, session_count)
  VALUES (@slug, @root, @path, @name, @description, @readme_excerpt, @is_fork, @is_git, @group_slug, @tech,
          @first_session, @last_session, @session_count)
  ON CONFLICT(slug) DO UPDATE SET
    root=@root, path=@path, name=@name, description=@description, readme_excerpt=@readme_excerpt,
    is_fork=@is_fork, is_git=@is_git, group_slug=@group_slug, tech=@tech,
    first_session=@first_session, last_session=@last_session, session_count=@session_count
`);

const upsertSession = db.prepare(`
  INSERT INTO sessions (project_id, file_path, date, slug, title, branch, commit_hash,
                        summary, changes, decisions, remaining_work, resumption, word_count, tech)
  VALUES (@project_id, @file_path, @date, @slug, @title, @branch, @commit_hash,
          @summary, @changes, @decisions, @remaining_work, @resumption, @word_count, @tech)
  ON CONFLICT(file_path) DO UPDATE SET
    project_id=@project_id, date=@date, slug=@slug, title=@title, branch=@branch, commit_hash=@commit_hash,
    summary=@summary, changes=@changes, decisions=@decisions, remaining_work=@remaining_work,
    resumption=@resumption, word_count=@word_count, tech=@tech
`);

function readFirst(dir: string, names: string[]): string | null {
  for (const n of names) {
    const p = path.join(dir, n);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      try {
        return fs.readFileSync(p, "utf8");
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** First H1 + first substantive paragraph of a markdown doc. */
function describeFromMarkdown(md: string): { name: string | null; excerpt: string | null } {
  const lines = md.split("\n");
  let name: string | null = null;
  const paraLines: string[] = [];
  let inPara = false;
  for (const line of lines) {
    const t = line.trim();
    if (!name && t.startsWith("# ")) {
      name = t.replace(/^#\s+/, "").trim();
      continue;
    }
    if (t.startsWith("#")) {
      if (inPara) break;
      continue;
    }
    if (t === "" || t.startsWith("![") || t.startsWith("[!") || t.startsWith(">") || t.startsWith("|") || t.startsWith("```") || t.startsWith("---") || t.startsWith("**") || t.startsWith("<")) {
      if (inPara) break;
      continue;
    }
    // never surface credential/setup noise as a project description:
    // keyword-flagged lines, or blob-like lines (any unbroken run >40 chars, e.g. JWTs/hashes)
    if (!inPara && (/jwt|token|password|secret|api.?key|credential|localhost:\d|curl /i.test(t) || /\S{40,}/.test(t))) {
      continue;
    }
    inPara = true;
    paraLines.push(t);
    if (paraLines.join(" ").length > 400) break;
  }
  const excerpt = paraLines.length ? paraLines.join(" ").slice(0, 600) : null;
  return { name, excerpt };
}

let totalSessions = 0;
let totalProjects = 0;
const problems: string[] = [];

for (const root of config.roots) {
  const entries = fs
    .readdirSync(root.path, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !config.skipEntries.includes(e.name));

  for (const entry of entries) {
    const projPath = path.join(root.path, entry.name);
    const slug = entry.name;

    // --- project metadata ---
    const readme = readFirst(projPath, ["README.md", "readme.md", "Readme.md"]);
    const claudeMd = readFirst(projPath, ["CLAUDE.md", "AGENTS.md"]);
    const fromReadme = readme ? describeFromMarkdown(readme) : { name: null, excerpt: null };
    const fromClaude = !fromReadme.excerpt && claudeMd ? describeFromMarkdown(claudeMd) : { name: null, excerpt: null };

    let pkg: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> } | null = null;
    try {
      const pkgRaw = readFirst(projPath, ["package.json"]);
      if (pkgRaw) pkg = JSON.parse(pkgRaw);
    } catch {
      /* malformed package.json */
    }
    const manifestTech = techFromManifest({
      packageJson: pkg,
      hasPyproject: fs.existsSync(path.join(projPath, "pyproject.toml")),
      hasRequirementsTxt: fs.existsSync(path.join(projPath, "requirements.txt")),
      hasGoMod: fs.existsSync(path.join(projPath, "go.mod")),
      hasDockerfile: fs.existsSync(path.join(projPath, "Dockerfile")),
      hasDockerCompose:
        fs.existsSync(path.join(projPath, "docker-compose.yml")) ||
        fs.existsSync(path.join(projPath, "docker-compose.yaml")) ||
        fs.existsSync(path.join(projPath, "compose.yml")),
    });

    // --- sessions ---
    const sessionsDir = path.join(projPath, ".planning", "sessions");
    type Parsed = ReturnType<typeof parseSession> & { filePath: string; tech: string[] };
    const parsed: Parsed[] = [];
    if (fs.existsSync(sessionsDir)) {
      for (const f of fs.readdirSync(sessionsDir).sort()) {
        if (!f.endsWith(".md") || f.endsWith(".local.md")) continue;
        const filePath = path.join(sessionsDir, f);
        try {
          const content = fs.readFileSync(filePath, "utf8");
          const p = parseSession(f, content);
          const tech = extractTech(
            [p.summary ?? "", p.decisions ?? "", p.changes.map((c) => c.description).join("\n")].join("\n"),
            p.changes.map((c) => c.path)
          );
          parsed.push({ ...p, filePath, tech });
        } catch (e) {
          problems.push(`${filePath}: ${(e as Error).message}`);
        }
      }
    }

    const dates = parsed.map((p) => p.date).filter(Boolean).sort() as string[];
    const sessionTech = new Set<string>(manifestTech);
    for (const p of parsed) for (const t of p.tech) sessionTech.add(t);

    const info = upsertProject.run({
      slug,
      root: root.label,
      path: projPath,
      name: fromReadme.name ?? fromClaude.name ?? slug,
      description: fromReadme.excerpt ?? fromClaude.excerpt ?? null,
      readme_excerpt: fromReadme.excerpt,
      is_fork: config.forks.includes(slug) ? 1 : 0,
      is_git: fs.existsSync(path.join(projPath, ".git")) ? 1 : 0,
      group_slug: groupOf.get(slug) ?? null,
      tech: JSON.stringify([...sessionTech].sort()),
      first_session: dates[0] ?? null,
      last_session: dates[dates.length - 1] ?? null,
      session_count: parsed.length,
    });
    totalProjects++;

    const projectId =
      info.lastInsertRowid && info.changes === 1 && !db.prepare("SELECT id FROM projects WHERE slug=?").get(slug)
        ? (info.lastInsertRowid as number)
        : (db.prepare("SELECT id FROM projects WHERE slug=?").get(slug) as { id: number }).id;

    db.transaction(() => {
      for (const p of parsed) {
        upsertSession.run({
          project_id: projectId,
          file_path: p.filePath,
          date: p.date,
          slug: p.slug,
          title: p.title,
          branch: p.branch,
          commit_hash: p.commit,
          summary: p.summary,
          changes: JSON.stringify(p.changes),
          decisions: p.decisions,
          remaining_work: p.remainingWork,
          resumption: p.resumption,
          word_count: p.wordCount,
          tech: JSON.stringify(p.tech),
        });
        totalSessions++;
      }
    })();
  }
}

// prune sessions whose files vanished
const stale = db.prepare("SELECT id, file_path FROM sessions").all() as { id: number; file_path: string }[];
let pruned = 0;
for (const s of stale) {
  if (!fs.existsSync(s.file_path)) {
    db.prepare("DELETE FROM sessions WHERE id=?").run(s.id);
    pruned++;
  }
}

rebuildFts(db);
db.prepare("INSERT INTO meta(key,value) VALUES('last_ingest', datetime('now')) ON CONFLICT(key) DO UPDATE SET value=datetime('now')").run();

console.log(`Ingest complete: ${totalProjects} projects, ${totalSessions} sessions upserted, ${pruned} pruned.`);
if (problems.length) {
  console.log(`Problems (${problems.length}):`);
  for (const p of problems.slice(0, 20)) console.log("  " + p);
}

// quick sanity report
const counts = db
  .prepare(
    `SELECT p.slug, p.session_count FROM projects p WHERE p.session_count > 0 ORDER BY p.session_count DESC LIMIT 10`
  )
  .all() as { slug: string; session_count: number }[];
console.log("Top projects:", counts.map((c) => `${c.slug}(${c.session_count})`).join(", "));
const range = db.prepare(`SELECT MIN(date) AS lo, MAX(date) AS hi, COUNT(*) AS n FROM sessions`).get() as {
  lo: string;
  hi: string;
  n: number;
};
console.log(`Sessions in DB: ${range.n}, date range ${range.lo} .. ${range.hi}`);
