/**
 * Deterministic ingest: scan _Dev/_PRJ project roots, parse session summaries,
 * mine project metadata, and load everything into data/star.db.
 * Re-runnable: upserts by path, then rebuilds FTS.
 */
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { getDb, rebuildFts } from "../src/lib/db";
import { parseSession, type ParsedSession } from "../src/lib/parse-session";
import { redact, peopleRuleOrExit } from "./lib/redactor";
import { extractTech, techFromManifest } from "../src/lib/tech";

// Opt-in: for git projects with no /wrapup session log, synthesize one session per
// commit-day from git history — only commits authored by config.gitAuthors, so other
// people's work in shared/cloned repos never enters the portfolio. Once created they
// stick across plain re-runs (their enrichments are expensive); they are replaced
// per-project the moment real .planning/sessions/ files appear.
const GIT_SESSIONS = process.argv.includes("--git-sessions");

interface Config {
  roots: { label: string; path: string }[];
  sessionsGlob: string;
  skipEntries: string[];
  gitAuthors?: string[];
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

// The people list first: without it every seam below would throw mid-ingest (PLAN §2).
peopleRuleOrExit();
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
                        summary, changes, decisions, remaining_work, resumption, word_count, tech, source)
  VALUES (@project_id, @file_path, @date, @slug, @title, @branch, @commit_hash,
          @summary, @changes, @decisions, @remaining_work, @resumption, @word_count, @tech, @source)
  ON CONFLICT(file_path) DO UPDATE SET
    project_id=@project_id, date=@date, slug=@slug, title=@title, branch=@branch, commit_hash=@commit_hash,
    summary=@summary, changes=@changes, decisions=@decisions, remaining_work=@remaining_work,
    resumption=@resumption, word_count=@word_count, tech=@tech, source=@source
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

/**
 * Seam 1 of 4 (.planning/hostname-redaction PLAN §2). Every field of a parsed session that reaches
 * the DB, redacted. Applied between `parseSession` and `extractTech` so tech extraction sees the
 * same text the DB will hold — `src/lib/parse-session.ts` is frozen, so redaction goes around it.
 *
 * `changes[].path` is included: a changed path can be a hostname-shaped config file
 * (`caddy/kampoc.gsq.internal.conf`), and it is the string `sessions.changes` JSON stores. So is
 * `branch`, which can carry a person's name (.planning/name-redaction PLAN §2). All four stages,
 * people included, come from scripts/lib/redactor.ts.
 */
function redactParsed<T extends ParsedSession>(p: T): T {
  const r = (s: string | null) => (s == null ? s : redact(s));
  return {
    ...p,
    title: redact(p.title),
    branch: r(p.branch),
    summary: r(p.summary),
    decisions: r(p.decisions),
    remainingWork: r(p.remainingWork),
    resumption: r(p.resumption),
    changes: p.changes.map((c) => ({ ...c, path: redact(c.path), description: redact(c.description) })),
  };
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
  // Seam 3 of 4: redact the assembled result, not the loop above. That filter only *skips lines*,
  // and only while !inPara — so a hostname inside the paragraph it does keep passes straight
  // through it. README.md and CLAUDE.md are full of them (Star's own especially).
  return { name: name === null ? null : redact(name), excerpt: excerpt === null ? null : redact(excerpt) };
}

interface GitDaySession {
  filePath: string;
  date: string;
  slug: string;
  title: string;
  branch: string | null;
  commit: string;
  summary: string;
  changes: { path: string; description: string }[];
  decisions: null;
  remainingWork: null;
  resumption: null;
  wordCount: number;
  tech: string[];
  source: "git";
}

const gitAuthors = new Set((config.gitAuthors ?? []).map((a) => a.toLowerCase()));
if (GIT_SESSIONS && gitAuthors.size === 0) {
  console.error("--git-sessions needs gitAuthors in config/portfolio.json (author emails to include); refusing to ingest everyone's commits.");
  process.exit(1);
}

/** One synthesized session per commit-day, mined from git history (newest-first log).
 *  Only commits whose author email is in config.gitAuthors count. */
function sessionsFromGitLog(projPath: string, slug: string): GitDaySession[] {
  let log: string;
  try {
    log = execFileSync(
      "git",
      ["log", "--no-merges", "--date=short", "--pretty=format:%x1e%H%x1f%ad%x1f%ae%x1f%s", "--name-only"],
      { cwd: projPath, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
    );
  } catch {
    return []; // empty repo or git error — nothing to synthesize
  }
  let branch: string | null = null;
  try {
    const b = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: projPath, encoding: "utf8" }).trim();
    branch = b ? redact(b) : null; // a branch can carry a person's name, like a commit subject
  } catch {
    /* detached/unborn HEAD */
  }

  const byDay = new Map<string, { lastHash: string; subjects: string[]; files: Set<string> }>();
  for (const rec of log.split("\x1e")) {
    if (!rec.trim()) continue;
    const [head, ...fileLines] = rec.split("\n");
    const [hash, date, email, subject] = head.split("\x1f");
    if (!hash || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) continue;
    if (!gitAuthors.has((email ?? "").toLowerCase())) continue;
    let day = byDay.get(date);
    if (!day) byDay.set(date, (day = { lastHash: hash, subjects: [], files: new Set() }));
    if (subject) day.subjects.unshift(subject.trim()); // log is newest-first; keep chronological order
    for (const f of fileLines) if (f.trim()) day.files.add(f.trim());
  }

  return [...byDay.entries()].map(([date, day]) => {
    // Seam 2 of 4: commit subjects become `title`/`summary` and changed paths become
    // `changes[].path`, so both are redacted here — before `extractTech` and before the upsert.
    const subjects = [...new Set(day.subjects)].map((s) => redact(s));
    const summary =
      `${day.subjects.length} commit${day.subjects.length === 1 ? "" : "s"} on ${date}:\n` +
      subjects.slice(0, 30).map((s) => `- ${s}`).join("\n");
    const files = [...day.files].slice(0, 20).map((f) => redact(f));
    return {
      filePath: `git://${slug}/${date}`,
      date,
      slug: `${date}-git`,
      title: subjects[0] + (subjects.length > 1 ? ` (+${subjects.length - 1} more)` : ""),
      branch,
      commit: day.lastHash,
      summary,
      changes: files.map((f) => ({ path: f, description: "" })),
      decisions: null,
      remainingWork: null,
      resumption: null,
      wordCount: summary.split(/\s+/).length,
      tech: extractTech(summary, files),
      source: "git" as const,
    };
  });
}

let totalSessions = 0;
let totalGitSessions = 0;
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

    const isFork = config.forks.includes(slug);
    const isGit = fs.existsSync(path.join(projPath, ".git"));

    // --- sessions ---
    const sessionsDir = path.join(projPath, ".planning", "sessions");
    type Parsed = ReturnType<typeof parseSession> & { filePath: string; tech: string[]; source: "wrapup" | "git" };
    const parsed: Parsed[] = [];
    if (fs.existsSync(sessionsDir)) {
      for (const f of fs.readdirSync(sessionsDir).sort()) {
        if (!f.endsWith(".md") || f.endsWith(".local.md")) continue;
        const filePath = path.join(sessionsDir, f);
        try {
          const content = fs.readFileSync(filePath, "utf8");
          // Seam 1 of 4: redact between parseSession (frozen) and extractTech, so tech extraction
          // reads the same text the DB stores. With this in place a plain re-ingest IS the sweep.
          const p = redactParsed(parseSession(f, content));
          const tech = extractTech(
            [p.summary ?? "", p.decisions ?? "", p.changes.map((c) => c.description).join("\n")].join("\n"),
            p.changes.map((c) => c.path)
          );
          parsed.push({ ...p, filePath, tech, source: "wrapup" });
        } catch (e) {
          problems.push(`${filePath}: ${(e as Error).message}`);
        }
      }
    }

    // fall back to commit history for own git projects with no session log (forks
    // are skipped — their history is upstream's, not portfolio work)
    const hasWrapupSessions = parsed.length > 0;
    if (GIT_SESSIONS && !hasWrapupSessions && isGit && !isFork) {
      const synthesized = sessionsFromGitLog(projPath, slug);
      parsed.push(...synthesized);
      totalGitSessions += synthesized.length;
    }
    const gitFilePaths = new Set(parsed.filter((p) => p.source === "git").map((p) => p.filePath));

    const dates = parsed.map((p) => p.date).filter(Boolean).sort() as string[];
    const sessionTech = new Set<string>(manifestTech);
    for (const p of parsed) for (const t of p.tech) sessionTech.add(t);
    if (!GIT_SESSIONS && !hasWrapupSessions) {
      // sticky git-derived sessions from an earlier --git-sessions run still count
      const kept = db
        .prepare(
          `SELECT tech FROM sessions WHERE source='git' AND project_id=(SELECT id FROM projects WHERE slug=?)`
        )
        .all(slug) as { tech: string }[];
      for (const row of kept) {
        try {
          for (const t of JSON.parse(row.tech) as string[]) sessionTech.add(t);
        } catch {
          /* ignore */
        }
      }
    }

    const info = upsertProject.run({
      slug,
      root: root.label,
      path: projPath,
      name: fromReadme.name ?? fromClaude.name ?? slug,
      description: fromReadme.excerpt ?? fromClaude.excerpt ?? null,
      readme_excerpt: fromReadme.excerpt,
      is_fork: isFork ? 1 : 0,
      is_git: isGit ? 1 : 0,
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
      // a real session log supersedes any previously synthesized git sessions; a
      // --git-sessions refresh drops days that no longer qualify (e.g. after the
      // author filter changed) without touching surviving rows' enrichments
      if (hasWrapupSessions) {
        db.prepare("DELETE FROM sessions WHERE project_id=? AND source='git'").run(projectId);
      } else if (GIT_SESSIONS) {
        const old = db.prepare("SELECT id, file_path FROM sessions WHERE project_id=? AND source='git'").all(projectId) as {
          id: number;
          file_path: string;
        }[];
        for (const row of old) {
          if (!gitFilePaths.has(row.file_path)) db.prepare("DELETE FROM sessions WHERE id=?").run(row.id);
        }
      }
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
          source: p.source,
        });
        totalSessions++;
      }
    })();
  }
}

// prune sessions whose files vanished (git-derived rows have no file on disk — keep them)
const stale = db.prepare("SELECT id, file_path FROM sessions WHERE source != 'git'").all() as {
  id: number;
  file_path: string;
}[];
let pruned = 0;
for (const s of stale) {
  if (!fs.existsSync(s.file_path)) {
    db.prepare("DELETE FROM sessions WHERE id=?").run(s.id);
    pruned++;
  }
}

// recount from the DB so sticky git-derived sessions stay reflected in project stats
db.exec(`UPDATE projects SET
  session_count = (SELECT COUNT(*) FROM sessions s WHERE s.project_id = projects.id),
  first_session = (SELECT MIN(s.date) FROM sessions s WHERE s.project_id = projects.id),
  last_session  = (SELECT MAX(s.date) FROM sessions s WHERE s.project_id = projects.id)`);

rebuildFts(db);
db.prepare("INSERT INTO meta(key,value) VALUES('last_ingest', datetime('now')) ON CONFLICT(key) DO UPDATE SET value=datetime('now')").run();

console.log(
  `Ingest complete: ${totalProjects} projects, ${totalSessions} sessions upserted` +
    (GIT_SESSIONS ? ` (${totalGitSessions} synthesized from git)` : "") +
    `, ${pruned} pruned.`
);
const keptGit = (db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE source='git'").get() as { n: number }).n;
if (!GIT_SESSIONS && keptGit > 0) {
  console.log(`Note: ${keptGit} git-derived sessions kept from an earlier --git-sessions run (re-run with the flag to refresh).`);
}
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
