/**
 * Where session logs live on disk, and how a log that moved keeps its row. The one walk every script
 * that reads the sources shares: ingest, restore-sessions, redact's on-disk survey, people-survey, and
 * the eval's path resolution. Scripts only; src/ never imports it.
 *
 * A /wrapup log lives in one of two places (planning plugin ≥ 1.5):
 *   <project>/.planning/sessions/<date>-<slug>.md                        live
 *   <project>/.planning/archive/<roadmap>/sessions/<date>-<slug>.md      retired by /archive-roadmap
 * /archive-roadmap moves a log with `git mv`, byte-identical and under the same name. The archive
 * folder also holds DIGEST.md, PLAN.md, TRACKER.md and prompts/, and none of them is ever matched,
 * because only a `sessions/` directory is read. `*.local.md` files are credentials and are never read,
 * wherever they sit.
 *
 * Moves are the hard part. A session's row is keyed on its absolute path (`sessions.file_path`), so to
 * ingest a move once looked like a deletion plus a new file. The prune at the end of ingest dropped the
 * row, and its enrichment, chunks and kg_raw went with it: 305 archived sessions on 2026-10-09.
 * planMoves() is the fix. Before the upserts, a moved log takes its old row with it.
 */
import { createHash } from "crypto";
import fs from "fs";
import path from "path";

export interface PortfolioRoots {
  roots: { label: string; path: string }[];
  skipEntries: string[];
}

export function loadPortfolio<T extends PortfolioRoots = PortfolioRoots>(file = path.join("config", "portfolio.json")): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

// --- projects -----------------------------------------------------------------------------------

/** A direct child of a scan root, before choosing. */
export interface ProjectCandidate {
  rootLabel: string;
  name: string;
  path: string; // <root>/<name>: the path rows are stored under, even through a symlink
  isLink: boolean;
  real: string | null; // its realpath; null = a broken link, a loop, no permission
  isDir: boolean; // what it resolves to
}

export interface ProjectDir {
  rootLabel: string;
  slug: string;
  path: string;
  real: string;
}

export interface ProjectChoice {
  dirs: ProjectDir[];
  /** Links that resolve to nothing usable. Their rows are held by ingest, never pruned. */
  unreachable: { rootLabel: string; name: string; path: string }[];
  /** Left out on purpose, and why (an alias of another project, a link into a root, …). */
  dropped: { path: string; why: string }[];
  warnings: string[];
}

const within = (dir: string, p: string) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

/**
 * Which candidates are projects. Pure, so the lab can feed it made-up links. A real directory always
 * wins over a link that resolves to the same folder (open-translate → sovereign-translate). A folder
 * that only links reach goes to the first link by name, with a warning when there is more than one. A
 * link stays out when it leads to a skipped entry, or to a scan root or anything above one (that would
 * walk a root twice).
 */
export function chooseProjectDirs(
  candidates: ProjectCandidate[],
  opts: { skipReals: string[]; rootReals: string[] }
): ProjectChoice {
  const out: ProjectChoice = { dirs: [], unreachable: [], dropped: [], warnings: [] };
  const byReal = new Map<string, ProjectCandidate[]>();
  for (const c of candidates) {
    if (c.real === null) {
      out.unreachable.push({ rootLabel: c.rootLabel, name: c.name, path: c.path });
      continue;
    }
    if (!c.isDir) continue; // a file, or a link to one: not a project
    if (opts.skipReals.includes(c.real)) {
      out.dropped.push({ path: c.path, why: `leads to a skipped entry (${c.real})` });
      continue;
    }
    if (opts.rootReals.some((r) => within(c.real!, r))) {
      out.dropped.push({ path: c.path, why: `leads to a scan root or above one (${c.real})` });
      continue;
    }
    byReal.set(c.real, [...(byReal.get(c.real) ?? []), c]);
  }
  const chosen = new Set<ProjectCandidate>();
  for (const [real, group] of byReal) {
    const byName = [...group].sort((a, b) => a.name.localeCompare(b.name));
    const pick = byName.find((c) => !c.isLink) ?? byName[0];
    chosen.add(pick);
    for (const c of byName) if (c !== pick) out.dropped.push({ path: c.path, why: `an alias of ${pick.path}` });
    if (!byName.some((c) => !c.isLink) && byName.length > 1) {
      out.warnings.push(`${byName.map((c) => c.path).join(", ")} all link to ${real}; using ${pick.path}`);
    }
  }
  // Candidates keep their walk order (roots in config order, names sorted), so a slug in two roots
  // behaves as it always has: both are read, and the later root's metadata wins the project row.
  out.dirs = candidates
    .filter((c) => chosen.has(c))
    .map((c) => ({ rootLabel: c.rootLabel, slug: c.name, path: c.path, real: c.real! }));
  const seen = new Map<string, string>();
  for (const d of out.dirs) {
    const other = seen.get(d.slug);
    if (other) out.warnings.push(`project "${d.slug}" is in two roots (${other}, ${d.path}); they share one project row`);
    else seen.set(d.slug, d.path);
  }
  return out;
}

const realOrNull = (p: string): string | null => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return null; // broken link, ELOOP, EACCES
  }
};

/** Every direct child of every root, links included. A missing root is reported, not skipped. */
export function projectCandidates(cfg: PortfolioRoots): { candidates: ProjectCandidate[]; skipReals: string[]; rootReals: string[]; missingRoots: string[] } {
  const candidates: ProjectCandidate[] = [];
  const skipReals: string[] = [];
  const rootReals: string[] = [];
  const missingRoots: string[] = [];
  for (const root of cfg.roots) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root.path, { withFileTypes: true });
    } catch {
      missingRoots.push(root.path);
      continue;
    }
    rootReals.push(realOrNull(root.path) ?? root.path);
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(root.path, e.name);
      if (e.name.startsWith(".") || cfg.skipEntries.includes(e.name)) {
        const real = realOrNull(p);
        if (real) skipReals.push(real);
        continue;
      }
      const isLink = e.isSymbolicLink();
      if (!isLink && !e.isDirectory()) continue;
      const real = realOrNull(p);
      let isDir = false;
      try {
        isDir = fs.statSync(p).isDirectory();
      } catch {
        /* real is null too: unreachable */
      }
      candidates.push({ rootLabel: root.label, name: e.name, path: p, isLink, real, isDir });
    }
  }
  return { candidates, skipReals, rootReals, missingRoots };
}

/** The projects to read: real folders and symlinked ones (the gx10 repos), aliases left out. */
export function projectDirs(cfg: PortfolioRoots): ProjectChoice & { missingRoots: string[] } {
  const { candidates, skipReals, rootReals, missingRoots } = projectCandidates(cfg);
  return { ...chooseProjectDirs(candidates, { skipReals, rootReals }), missingRoots };
}

// --- session files ------------------------------------------------------------------------------

export interface SessionFile {
  path: string; // absolute, under the project's (possibly symlinked) path
  name: string; // e.g. 2026-10-02-evidence-highlights.md
  archive: string | null; // the archive folder (the roadmap's slug) when retired, else null
  content: string;
}

export const isSessionFileName = (f: string) => f.endsWith(".md") && !f.endsWith(".local.md") && !f.startsWith(".");

function logsIn(dir: string, archive: string | null, out: SessionFile[], problems: string[]) {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return; // no such folder
  }
  for (const e of entries) {
    if (!isSessionFileName(e.name) || !(e.isFile() || e.isSymbolicLink())) continue;
    const p = path.join(dir, e.name);
    try {
      out.push({ path: p, name: e.name, archive, content: fs.readFileSync(p, "utf8") });
    } catch (err) {
      problems.push(`${p}: ${(err as Error).message}`);
    }
  }
}

/**
 * A project's session logs, live and archived, sorted by name (so by date) then path. An archived
 * file byte-identical to a log already read under the same name (the live one first) is a copy, not
 * a second session, and is skipped. Two different files with one name (`foo` and `foo-2` archives
 * of one roadmap) are both read, and warned about.
 */
export function sessionFiles(projPath: string): { files: SessionFile[]; copiesSkipped: number; warnings: string[]; problems: string[] } {
  const live: SessionFile[] = [];
  const archived: SessionFile[] = [];
  const problems: string[] = [];
  logsIn(path.join(projPath, ".planning", "sessions"), null, live, problems);
  const archiveRoot = path.join(projPath, ".planning", "archive");
  let folders: fs.Dirent[] = [];
  try {
    folders = fs.readdirSync(archiveRoot, { withFileTypes: true });
  } catch {
    /* nothing archived */
  }
  for (const d of folders) {
    if (!d.isDirectory() || d.name.startsWith(".")) continue; // loose files there are not logs (ma-crm)
    logsIn(path.join(archiveRoot, d.name, "sessions"), d.name, archived, problems);
  }
  // Live first, so a copy is always the archived one; archived folders in name order after that.
  archived.sort((a, b) => a.path.localeCompare(b.path));
  const kept = new Map<string, string[]>(); // name → the contents already kept under it
  let copiesSkipped = 0;
  const files: SessionFile[] = [];
  for (const f of [...live, ...archived]) {
    const same = kept.get(f.name) ?? [];
    if (same.includes(f.content)) {
      copiesSkipped++;
      continue;
    }
    kept.set(f.name, [...same, f.content]);
    files.push(f);
  }
  files.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
  const warnings: string[] = [];
  for (let i = 1; i < files.length; i++) {
    if (files[i].name === files[i - 1].name) warnings.push(`two different logs named ${files[i].name}: ${files[i - 1].path} and ${files[i].path}`);
  }
  return { files, copiesSkipped, warnings, problems };
}

const ARCHIVED_SEGMENT = /\/\.planning\/archive\/[^/]+\/sessions\/(?=[^/]+$)/;

/** `x/.planning/archive/<one folder>/sessions/f.md` → `x/.planning/sessions/f.md`: where it was written. */
export const canonicalSessionPath = (p: string): string => p.replace(ARCHIVED_SEGMENT, "/.planning/sessions/");

// --- moves --------------------------------------------------------------------------------------

/** The ingest-owned columns a session row stores, as ingest writes them. */
export interface SessionTextCols {
  title: string | null;
  date: string | null;
  slug: string | null;
  branch: string | null;
  commit_hash: string | null;
  summary: string | null;
  changes: string; // JSON, as stored
  decisions: string | null;
  remaining_work: string | null;
  resumption: string | null;
  word_count: number;
}

/**
 * What a session says, as a hash of the stored ingest-owned columns. `tech` is left out: it is derived,
 * and the tech map changes. A byte-identical move gives the same fingerprint, because the row and the
 * moved file parse to the same columns.
 */
export function sessionFingerprint(c: SessionTextCols): string {
  const cols = [c.title, c.date, c.slug, c.branch, c.commit_hash, c.summary, c.changes, c.decisions, c.remaining_work, c.resumption, Number(c.word_count)];
  return createHash("sha256").update(JSON.stringify(cols)).digest("hex").slice(0, 32);
}

export interface MoveFile {
  path: string;
  name: string;
  fp: string;
}
export interface MoveRow {
  id: number;
  file_path: string;
  fp: string;
}
export interface Move {
  id: number;
  from: string;
  to: string;
  how: "same text" | "file gone";
}

/**
 * Which of a project's rows a discovered file takes over. Pure. Ingest applies the moves before its
 * upserts, so the row and its id, enrichment, chunks and kg_raw follow the file.
 *
 * Only a file with no row at its path is considered. That check is global (`rowAt`), because
 * `file_path` is unique across projects. Its candidates are the project's rows with the same file name
 * and a different path, minus any row still sitting on a discovered file that holds its text: that row
 * has not moved. Then:
 *   1. "same text": exactly one candidate has the file's fingerprint. The file was moved (an archive, a
 *      root move, an unarchive). Run over every file first, so a match never loses to a guess.
 *   2. "file gone": exactly one candidate's file has vanished, and no other discovered file has that
 *      name. The file was moved and then edited.
 * Anything else is reported as ambiguous and nothing moves. The row is then held by the prune guard,
 * never lost.
 *
 * Name reuse is covered. When A is archived and a new log B is written at A's old path, A's row
 * follows A (its text matches) and B becomes a new row.
 */
export function planMoves(args: {
  files: MoveFile[];
  rows: MoveRow[];
  rowAt: (p: string) => number | undefined;
  exists: (p: string) => boolean;
}): { moves: Move[]; ambiguous: { file: string; rows: number[] }[] } {
  const { files, rows } = args;
  const fileAt = new Map(files.map((f) => [f.path, f]));
  const nameCount = new Map<string, number>();
  for (const f of files) nameCount.set(f.name, (nameCount.get(f.name) ?? 0) + 1);
  const orphans = files.filter((f) => args.rowAt(f.path) === undefined);
  const claimed = new Set<number>();
  const placed = new Set<string>();
  const moves: Move[] = [];
  const ambiguous: { file: string; rows: number[] }[] = [];
  const candidates = (f: MoveFile) =>
    rows.filter(
      (r) =>
        !claimed.has(r.id) &&
        r.file_path !== f.path &&
        path.basename(r.file_path) === f.name &&
        fileAt.get(r.file_path)?.fp !== r.fp // still on a discovered file that holds its text: not moved
    );
  const take = (f: MoveFile, r: MoveRow, how: Move["how"]) => {
    claimed.add(r.id);
    placed.add(f.path);
    moves.push({ id: r.id, from: r.file_path, to: f.path, how });
  };

  for (const f of orphans) {
    const same = candidates(f).filter((r) => r.fp === f.fp);
    if (same.length === 1) take(f, same[0], "same text");
    else if (same.length > 1) {
      placed.add(f.path);
      ambiguous.push({ file: f.path, rows: same.map((r) => r.id) });
    }
  }
  for (const f of orphans) {
    if (placed.has(f.path)) continue;
    const gone = candidates(f).filter((r) => !args.exists(r.file_path));
    if (gone.length === 1 && nameCount.get(f.name) === 1) take(f, gone[0], "file gone");
    else if (gone.length) ambiguous.push({ file: f.path, rows: gone.map((r) => r.id) });
  }

  // Each row moves at most once and each target is distinct and free: the UNIQUE(file_path) update
  // can then never collide. Asserted, because a collision would abort the project's transaction.
  const targets = new Set(moves.map((m) => m.to));
  if (targets.size !== moves.length || new Set(moves.map((m) => m.id)).size !== moves.length) {
    throw new Error(`planMoves: conflicting moves ${JSON.stringify(moves)}`);
  }
  return { moves, ambiguous };
}
