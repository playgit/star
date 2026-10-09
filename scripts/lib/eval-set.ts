/**
 * The eval set and what the eval (scripts/eval-retrieval.ts) and the storage labs
 * (scripts/lab/quantization.ts, scripts/lab/mrl-truncation.ts) share:
 * - loading eval/questions.jsonl and resolving each question's expected items to "kind:id" keys;
 * - the question vectors, cached in eval/.cache/embeddings.json so only the first run needs Wanda;
 * - the metrics: hit@k, recall@k and reciprocal rank (averaged, MRR).
 * Scripts only. See docs/lab/05-eval-and-quantization.md.
 */
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import type Database from "better-sqlite3";
import { embedBatch, withRetry } from "../../src/lib/llm/client";
import { getEmbedConfig } from "../../src/lib/llm/config";
import { fromBlob, queryText, toBlob } from "../../src/lib/llm/embed";
import { canonicalSessionPath } from "./session-files";

export const QUESTIONS_FILE = path.join("eval", "questions.jsonl");
const CACHE_FILE = path.join("eval", ".cache", "embeddings.json");

export interface Question {
  id: string;
  q: string;
  expect: { sessions?: number[]; session_files?: string[]; projects?: string[]; knowledge?: string[] };
  tags?: string[];
  note?: string;
}

/** A retrievable item as "kind:id", e.g. "session:454". Search hits are keyed the same way. */
export type ItemKey = string;
export const itemKey = (kind: string, id: number): ItemKey => `${kind}:${id}`;

export interface EvalQuestion extends Question {
  tags: string[];
  expected: ItemKey[]; // every expected item, of any kind, resolved against the current DB
}

export interface QuestionSet {
  file: string;
  sha: string; // of the file's bytes, so --compare can tell when two runs used different sets
  status: "validated" | "draft" | "unknown"; // from the file's header comment
  questions: EvalQuestion[];
  warnings: string[];
}

/**
 * Session file → id. Files are stored relative to their scan root, so the set survives a move of the roots.
 * A log /archive-roadmap retired is also found under the path it was written at
 * (`x/.planning/sessions/f.md` for `x/.planning/archive/<roadmap>/sessions/f.md`), so archiving never
 * breaks a question. An exact path always wins, and a written-at path that two rows claim resolves to
 * neither, which leaves the question's `expect.sessions` id to decide.
 */
function sessionFileIndex(db: Database.Database): Map<string, number> {
  let roots: string[] = [];
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join("config", "portfolio.json"), "utf8")) as { roots?: { path: string }[] };
    roots = (cfg.roots ?? []).map((r) => `${r.path.replace(/\/+$/, "")}/`);
  } catch {
    /* no config: only exact file_path matches (git://…) resolve */
  }
  const out = new Map<string, number>();
  const writtenAt = new Map<string, number[]>();
  for (const r of db.prepare(`SELECT id, file_path FROM sessions ORDER BY id`).all() as { id: number; file_path: string }[]) {
    const root = roots.find((p) => r.file_path.startsWith(p));
    const rel = root ? r.file_path.slice(root.length) : r.file_path;
    out.set(rel, r.id);
    const canon = canonicalSessionPath(rel);
    if (canon !== rel) writtenAt.set(canon, [...(writtenAt.get(canon) ?? []), r.id]);
  }
  for (const [rel, ids] of writtenAt) if (!out.has(rel) && ids.length === 1) out.set(rel, ids[0]);
  return out;
}

/**
 * A question's expected items as keys. A session is found by its file first (ids change when a
 * DB is rebuilt from scratch) and by its id only when it has no file entry.
 */
function resolveExpect(db: Database.Database, q: Question, files: Map<string, number>, warnings: string[]): ItemKey[] {
  const e = q.expect ?? {};
  const ids = e.sessions ?? [];
  const byFile = e.session_files ?? [];
  const out: ItemKey[] = [];
  const hasSession = db.prepare(`SELECT 1 FROM sessions WHERE id = ?`);
  for (let i = 0; i < Math.max(ids.length, byFile.length); i++) {
    const file = byFile[i];
    const fileId = file === undefined ? undefined : files.get(file);
    if (file !== undefined && fileId === undefined) warnings.push(`${q.id}: session file ${file} is not in the DB`);
    if (fileId !== undefined && ids[i] !== undefined && ids[i] !== fileId) {
      warnings.push(`${q.id}: session ${ids[i]} is now ${fileId} (${file}), using ${fileId}`);
    }
    const id = fileId ?? ids[i];
    if (id === undefined) continue;
    if (fileId === undefined && !hasSession.get(id)) {
      warnings.push(`${q.id}: there is no session ${id}`);
      continue;
    }
    out.push(itemKey("session", id));
  }
  const bySlug = (table: "projects" | "knowledge", kind: string, slugs: string[] = []) => {
    const stmt = db.prepare(`SELECT id FROM ${table} WHERE slug = ?`);
    for (const slug of slugs) {
      const row = stmt.get(slug) as { id: number } | undefined;
      if (row) out.push(itemKey(kind, row.id));
      else warnings.push(`${q.id}: there is no ${kind} "${slug}"`);
    }
  };
  bySlug("projects", "project", e.projects);
  bySlug("knowledge", "knowledge", e.knowledge);
  return [...new Set(out)];
}

/** Load a question file: one JSON object per line, `#` comment lines and blank lines skipped. */
export function loadQuestionSet(db: Database.Database, file = QUESTIONS_FILE): QuestionSet {
  const raw = fs.readFileSync(file, "utf8");
  const header = raw
    .split("\n")
    .filter((l) => l.startsWith("#"))
    .join("\n");
  const status = /\bDRAFT\b/.test(header) ? "draft" : /\bvalidated\b/i.test(header) ? "validated" : "unknown";
  const files = sessionFileIndex(db);
  const warnings: string[] = [];
  const questions: EvalQuestion[] = [];
  const ids = new Set<string>();
  raw.split("\n").forEach((line, i) => {
    const text = line.trim();
    if (!text || text.startsWith("#")) return;
    const where = `${file}:${i + 1}`;
    let q: Question;
    try {
      q = JSON.parse(text) as Question;
    } catch (e) {
      throw new Error(`${where}: not valid JSON (${(e as Error).message})`);
    }
    if (typeof q.id !== "string" || typeof q.q !== "string" || !q.q.trim()) throw new Error(`${where}: needs a string "id" and "q"`);
    if (ids.has(q.id)) throw new Error(`${where}: duplicate id ${q.id}`);
    ids.add(q.id);
    const expected = resolveExpect(db, q, files, warnings);
    if (expected.length) questions.push({ ...q, tags: q.tags ?? [], expected });
    else warnings.push(`${q.id}: none of its expected items exist, so it is skipped`);
  });
  const sha = createHash("sha256").update(raw).digest("hex").slice(0, 12);
  return { file, sha, status, questions, warnings };
}

// --- question vectors --------------------------------------------------------------------------------

interface CacheEntry {
  model: string;
  q: string;
  b64: string; // float32 little-endian, the model's native width
}

/** Cached by model and the exact text sent (instruction included), so changing either re-embeds. */
const cacheKey = (model: string, text: string) => createHash("sha256").update(`${model}\n${text}`).digest("hex").slice(0, 24);

/**
 * Each question's query embedding at the model's native width, keyed by the question text. They
 * are embedded exactly as /search embeds a query (queryText: the instruction plus the question),
 * and cached in eval/.cache/embeddings.json, so a rerun makes no network call. Questions missing
 * from the cache go to the embedding endpoint in batches. Callers truncate to the width they need.
 */
export async function questionVectors(questions: { q: string }[]): Promise<Map<string, Float32Array>> {
  const cfg = getEmbedConfig();
  const model = cfg.endpoint.model;
  let cache: Record<string, CacheEntry> = {};
  try {
    cache = (JSON.parse(fs.readFileSync(CACHE_FILE, "utf8")) as { vectors: Record<string, CacheEntry> }).vectors ?? {};
  } catch {
    /* no cache yet */
  }
  const out = new Map<string, Float32Array>();
  const missing: { q: string; key: string; text: string }[] = [];
  for (const { q } of questions) {
    if (out.has(q) || missing.some((m) => m.q === q)) continue;
    const text = queryText(q, cfg.queryInstruct);
    const key = cacheKey(model, text);
    const hit = cache[key];
    if (hit) out.set(q, fromBlob(Buffer.from(hit.b64, "base64")));
    else missing.push({ q, key, text });
  }
  if (!missing.length) return out;

  const host = (() => {
    try {
      return new URL(cfg.endpoint.baseUrl).host;
    } catch {
      return cfg.endpoint.baseUrl || "(no URL)";
    }
  })();
  console.log(`Embedding ${missing.length} question(s) not in ${CACHE_FILE} → ${model} @ ${host}`);
  for (let i = 0; i < missing.length; i += 32) {
    const batch = missing.slice(i, i + 32);
    let vectors: Float32Array[];
    try {
      vectors = await withRetry(() => embedBatch(cfg.endpoint, batch.map((m) => m.text), { timeoutMs: 60_000 }), { attempts: 3 });
    } catch (e) {
      throw new Error(
        `can't embed the questions (${(e as Error).message}). Wanda is reachable only on the VPN, with COPILOT_API_KEY ` +
          "in .env.local. Once they are cached, no connection is needed; keyword-only runs never need one " +
          "(--systems keyword-doc,keyword-chunk)."
      );
    }
    batch.forEach((m, j) => {
      out.set(m.q, vectors[j]);
      cache[m.key] = { model, q: m.q, b64: toBlob(vectors[j]).toString("base64") };
    });
  }
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify({ note: "eval question vectors: see scripts/lib/eval-set.ts", vectors: cache }));
  return out;
}

// --- metrics ------------------------------------------------------------------------------------------

export interface Scores {
  hit5: number; // 1 if any expected item is in the top 5
  hitK: number; // … in the top k
  recall5: number; // share of the expected items in the top 5
  recallK: number; // … in the top k
  rr: number; // reciprocal rank: 1 / the rank of the first expected item, 0 if none in the top k
}

export const METRICS: (keyof Scores)[] = ["hit5", "hitK", "recall5", "recallK", "rr"];

/** Score one ranked list (best first) against a question's expected items. */
export function scoreRanking(ranked: ItemKey[], expected: ItemKey[], k: number): Scores {
  const want = new Set(expected);
  const top = ranked.slice(0, k);
  const found = (n: number) => new Set(top.slice(0, n).filter((key) => want.has(key))).size;
  const first = top.findIndex((key) => want.has(key));
  return {
    hit5: found(5) > 0 ? 1 : 0,
    hitK: found(k) > 0 ? 1 : 0,
    recall5: found(5) / want.size,
    recallK: found(k) / want.size,
    rr: first < 0 ? 0 : 1 / (first + 1),
  };
}

/** The mean of each metric over a set of questions (the mean of `rr` is MRR). */
export function meanScores(rows: Scores[]): Scores {
  const out: Scores = { hit5: 0, hitK: 0, recall5: 0, recallK: 0, rr: 0 };
  if (!rows.length) return out;
  for (const r of rows) for (const m of METRICS) out[m] += r[m];
  for (const m of METRICS) out[m] /= rows.length;
  return out;
}

/** The width vec_chunks was created with, from its DDL; null when there is no vector table. */
export function vecTableDims(db: Database.Database): number | null {
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'vec_chunks'`).get() as { sql: string } | undefined;
  const m = row?.sql.match(/FLOAT\[(\d+)\]/i);
  return m ? Number(m[1]) : null;
}
