/**
 * Put back session rows that a DB snapshot still holds and the DB has lost (`npm run restore:sessions`).
 *
 * Written after 2026-10-09: ingest's old prune deleted every session /archive-roadmap had moved (305), and
 * their enrichment, kg_raw and chunks went with them. An /export download (the .sqlite) or any `.backup`
 * still holds those rows. This copies each one back under its original id, with its headline, bullets
 * and kg_raw, at the path where its log is now. It finds that path with the walk ingest uses
 * (scripts/lib/session-files.ts), so enrich and graph:extract never redo the row. Chunks and vectors are
 * left to `npm run embed`, which makes them for the restored ids.
 *
 * Only logs still on disk come back, so a log deleted on purpose stays deleted. Run it BEFORE any ingest
 * reads the moved logs. That ingest would add them as new, unenriched rows, and this would then count them
 * as already present.
 *
 * Usage: npm run restore:sessions -- --from <snapshot.sqlite> [--apply]
 *   Dry run by default: it lists what it would restore, and why it skips the rest.
 * Env:   STAR_DB_PATH   the DB to restore into (default data/star.db)
 */
import os from "os";
import path from "path";
import Database from "better-sqlite3";
import { DB_PATH, getDb, rebuildFts } from "../src/lib/db";
import { peopleRuleOrExit, redact } from "./lib/redactor";
import { loadPortfolio, projectDirs, sessionFiles, sessionFingerprint, type SessionTextCols } from "./lib/session-files";

const argAfter = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const FROM = argAfter("--from");
const APPLY = process.argv.includes("--apply");
if (!FROM) {
  console.error("Usage: npm run restore:sessions -- --from <snapshot.sqlite> [--apply]");
  process.exit(2);
}
const snapPath = path.resolve(FROM.replace(/^~(?=\/|$)/, os.homedir()));
if (snapPath === path.resolve(DB_PATH)) {
  console.error(`--from is the DB being restored into (${DB_PATH}). Point it at a snapshot.`);
  process.exit(2);
}

// Restored headlines and bullets enter the DB here, so they go through the same seam as enrich's outputs.
peopleRuleOrExit();
const snap = new Database(snapPath, { readonly: true, fileMustExist: true });
const db = getDb();

// Explicit columns: both DBs gained `source` through an ALTER, so column order can't be trusted.
const SESSION_COLS = [
  "id", "project_id", "file_path", "date", "slug", "title", "branch", "commit_hash", "summary", "changes",
  "decisions", "remaining_work", "resumption", "word_count", "tech", "headline", "value_bullets",
  "enriched_at", "enrich_model", "source",
] as const;
const KG_COLS = [
  "session_id", "prompt_version", "model", "json", "input_chars", "prompt_tokens", "completion_tokens",
  "dropped_relations", "extracted_at",
] as const;

interface SnapRow extends SessionTextCols {
  id: number;
  project_id: number;
  file_path: string;
  tech: string;
  headline: string | null;
  value_bullets: string | null;
  enriched_at: string | null;
  enrich_model: string | null;
  source: string;
  project_slug: string;
}

// --- where every log is on disk now, and what the DB already holds ------------------------------

const onDisk = new Map<string, string[]>(); // "<project slug>/<file name>" → its path(s)
for (const d of projectDirs(loadPortfolio()).dirs) {
  for (const f of sessionFiles(d.path).files) {
    const key = `${d.slug}/${f.name}`;
    onDisk.set(key, [...(onDisk.get(key) ?? []), f.path]);
  }
}

const projectIds = new Map((db.prepare(`SELECT id, slug FROM projects`).all() as { id: number; slug: string }[]).map((p) => [p.slug, p.id]));
const curIds = new Set((db.prepare(`SELECT id FROM sessions`).all() as { id: number }[]).map((r) => r.id));
const curRows = db
  .prepare(
    `SELECT s.id, s.file_path, p.slug AS project_slug, s.title, s.date, s.slug, s.branch, s.commit_hash, s.summary,
            s.changes, s.decisions, s.remaining_work, s.resumption, s.word_count
     FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.source != 'git'`
  )
  .all() as (SessionTextCols & { id: number; file_path: string; project_slug: string })[];
const curPaths = new Set(curRows.map((r) => r.file_path));
const curByKey = new Map<string, { id: number; fp: string }[]>();
for (const r of curRows) {
  const key = `${r.project_slug}/${path.basename(r.file_path)}`;
  curByKey.set(key, [...(curByKey.get(key) ?? []), { id: r.id, fp: sessionFingerprint(r) }]);
}

// --- what the snapshot can give back -------------------------------------------------------------

const snapRows = snap
  .prepare(
    `SELECT ${SESSION_COLS.map((c) => `s.${c}`).join(", ")}, p.slug AS project_slug
     FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.source != 'git' ORDER BY s.id`
  )
  .all() as SnapRow[];
const hasKg = !!snap.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'kg_raw'`).get();
const kgOf = hasKg ? snap.prepare(`SELECT ${KG_COLS.join(", ")} FROM kg_raw WHERE session_id = ?`) : null;

interface Plan {
  row: SnapRow;
  to: string;
  id: number | null; // null: the original id is taken, so SQLite picks one
  kg: Record<string, unknown> | undefined;
}
const plan: Plan[] = [];
let present = 0;
const notOnDisk: SnapRow[] = [];
const twice: string[] = [];
const noProject: string[] = [];
for (const row of snapRows) {
  const key = `${row.project_slug}/${path.basename(row.file_path)}`;
  const at = onDisk.get(key) ?? [];
  const here = curByKey.get(key) ?? [];
  const fp = sessionFingerprint(row);
  if (here.some((r) => r.id === row.id || r.fp === fp) || (at.length === 1 && curPaths.has(at[0]))) present++;
  else if (!at.length) notOnDisk.push(row);
  else if (at.length > 1) twice.push(`${key} (${at.join(", ")})`);
  else if (!projectIds.has(row.project_slug)) noProject.push(key);
  else plan.push({ row, to: at[0], id: curIds.has(row.id) ? null : row.id, kg: kgOf?.get(row.id) as Record<string, unknown> | undefined });
}

const perProject = (slugs: string[]) => {
  const n = new Map<string, number>();
  for (const s of slugs) n.set(s, (n.get(s) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([s, c]) => `${s} ${c}`).join(", ");
};
console.log(`Snapshot ${snapPath}: ${snapRows.length} session logs`);
console.log(`Target   ${DB_PATH}: ${curRows.length} session logs\n`);
console.log(`Restorable: ${plan.length}${plan.length ? ` (${perProject(plan.map((p) => p.row.project_slug))})` : ""}`);
if (plan.length) {
  console.log(
    `  enriched: ${plan.filter((p) => p.row.enriched_at).length} · with kg_raw: ${plan.filter((p) => p.kg).length} · ` +
      `under a new id (original taken): ${plan.filter((p) => p.id === null).length}`
  );
}
console.log(`Already in the DB: ${present}`);
if (notOnDisk.length) {
  console.log(`Not on disk, left alone (deleted on purpose, or somewhere ingest doesn't read): ${notOnDisk.length} (${perProject(notOnDisk.map((r) => r.project_slug))})`);
}
if (twice.length) console.log(`On disk twice, left alone (which one?): ${twice.length}\n  ${twice.join("\n  ")}`);
if (noProject.length) console.log(`No such project in the DB, left alone: ${noProject.length}\n  ${noProject.join("\n  ")}`);

if (!APPLY) {
  console.log(plan.length ? "\nDry run: nothing written. Add --apply to restore them." : "\nNothing to restore.");
  process.exit(0);
}
if (!plan.length) process.exit(0);

// --- restore ------------------------------------------------------------------------------------

const insertSession = db.prepare(`INSERT INTO sessions (${SESSION_COLS.join(", ")}) VALUES (${SESSION_COLS.map((c) => `@${c}`).join(", ")})`);
const insertKg = db.prepare(`INSERT INTO kg_raw (${KG_COLS.join(", ")}) VALUES (${KG_COLS.map((c) => `@${c}`).join(", ")})`);
/** As scripts/enrich.ts writes them: each string bullet redacted, the array re-serialised. */
const redactBullets = (json: string | null) => {
  if (json == null) return null;
  try {
    return JSON.stringify((JSON.parse(json) as unknown[]).map((b) => (typeof b === "string" ? redact(b) : b)));
  } catch {
    return redact(json);
  }
};
let restored = 0;
let withKg = 0;
db.transaction(() => {
  for (const p of plan) {
    const params: Record<string, unknown> = {};
    for (const c of SESSION_COLS) params[c] = p.row[c];
    params.id = p.id;
    params.project_id = projectIds.get(p.row.project_slug);
    params.file_path = p.to;
    params.headline = p.row.headline == null ? null : redact(p.row.headline).slice(0, 200);
    params.value_bullets = redactBullets(p.row.value_bullets);
    const info = insertSession.run(params);
    const sessionId = p.id ?? Number(info.lastInsertRowid);
    if (p.kg) {
      insertKg.run({ ...p.kg, session_id: sessionId });
      withKg++;
    }
    restored++;
  }
})();
rebuildFts(db);
console.log(`\nRestored ${restored} session(s), ${withKg} with their kg_raw.`);
console.log("Next: npm run sync (or npm run ingest). Ingest finds them in place; embed makes their chunks.");
