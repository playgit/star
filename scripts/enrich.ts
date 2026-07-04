/**
 * LLM enrichment pass against LM Studio (OpenAI-compatible API).
 * Resumable: only processes rows with enriched_at IS NULL (or --force).
 *
 * Sessions  -> headline (one-line value statement) + value_bullets (what was delivered)
 * Projects  -> tagline + overview (value language) + category
 *
 * Usage: npm run enrich [-- --sessions-only|--projects-only] [--limit N] [--force]
 * Env:   LMSTUDIO_URL, LMSTUDIO_MODEL override config/portfolio.json
 */
import fs from "fs";
import path from "path";
import { getDb, rebuildFts } from "../src/lib/db";

const config = JSON.parse(fs.readFileSync(path.join(process.cwd(), "config", "portfolio.json"), "utf8"));
const BASE_URL: string = process.env.LMSTUDIO_URL ?? config.lmstudio.baseUrl;
let MODEL: string = process.env.LMSTUDIO_MODEL ?? config.lmstudio.model;

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const limitIdx = args.indexOf("--limit");
const LIMIT = limitIdx >= 0 ? parseInt(args[limitIdx + 1], 10) : Infinity;
const FORCE = flag("--force");

const db = getDb();
const CONCURRENCY = Number(process.env.ENRICH_CONCURRENCY ?? 4);

/** Run tasks over items with a fixed-size worker pool. */
async function pool<T>(items: T[], worker: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        await worker(item);
      }
    })
  );
}

async function chatOnce(system: string, user: string, maxTokens: number): Promise<string> {
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.3,
      max_tokens: maxTokens,
    }),
  });
  if (!res.ok) throw new Error(`LM Studio ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const j = (await res.json()) as { choices: { message: { content: string } }[] };
  let text = j.choices[0]?.message?.content ?? "";
  // strip <think> blocks some local models emit
  text = text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  return text;
}

/** Thinking models sometimes burn the whole budget on reasoning — retry once with a bigger cap. */
async function chat(system: string, user: string, maxTokens: number): Promise<string> {
  const first = await chatOnce(system, user, maxTokens);
  if (first.includes("{")) return first;
  return chatOnce(system, user, maxTokens * 2);
}

/** Extract the first JSON object/array from a model reply (handles code fences and prose). */
function parseJsonReply<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in reply");
  // walk to matching close
  const open = candidate[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  for (let i = start; i < candidate.length; i++) {
    if (candidate[i] === open) depth++;
    else if (candidate[i] === close) depth--;
    if (depth === 0) return JSON.parse(candidate.slice(start, i + 1)) as T;
  }
  throw new Error("unbalanced JSON in reply");
}

const SESSION_SYSTEM = `You summarize software work sessions for an executive portfolio dashboard.
Given a session log, respond with ONLY a JSON object:
{"headline": "<one sentence, <=140 chars, active voice, value delivered — what capability/outcome now exists, no file names, no jargon overload>",
 "bullets": ["<2-4 short bullets of concrete things delivered or decided, value language, no file paths>"]}
Never mention markdown files, commits, branches, or the session itself. Write like a portfolio highlight.`;

const PROJECT_SYSTEM = `You write executive portfolio copy for software projects.
Given project metadata and sample work-session summaries, respond with ONLY a JSON object:
{"tagline": "<one line, <=100 chars, what this project IS and its value>",
 "overview": "<2-4 sentences: the problem it addresses, what was built, and its standout capabilities. Value language, confident, concrete. No file paths.>",
 "category": "<one of: AI Platform | Meetings & Speech | Analytics | Developer Tooling | Enterprise App | Infrastructure | Knowledge & RAG | Framework & Standards | Browser Extension | Prototype/POC | Other>"}`;

async function pickModel(): Promise<void> {
  if (MODEL) return;
  const res = await fetch(`${BASE_URL}/models`);
  if (!res.ok) throw new Error(`Cannot list models at ${BASE_URL} (HTTP ${res.status}). Is LM Studio's server running?`);
  const j = (await res.json()) as { data: { id: string }[] };
  const chatModels = j.data.map((m) => m.id).filter((id) => !/embed/i.test(id));
  if (!chatModels.length) throw new Error("No chat model loaded in LM Studio. Load one (e.g. `lms load <model>`).");
  MODEL = chatModels[0];
  console.log(`Using model: ${MODEL}`);
}

async function enrichSessions() {
  const where = FORCE ? "" : "WHERE s.enriched_at IS NULL";
  const rows = db
    .prepare(
      `SELECT s.id, s.title, s.date, s.summary, s.changes, p.slug AS project
       FROM sessions s JOIN projects p ON p.id = s.project_id ${where} ORDER BY s.date`
    )
    .all() as { id: number; title: string; date: string; summary: string | null; changes: string; project: string }[];
  const todo = rows.slice(0, LIMIT);
  console.log(`Sessions to enrich: ${todo.length} (of ${rows.length} pending)`);
  const update = db.prepare(
    `UPDATE sessions SET headline=?, value_bullets=?, enriched_at=datetime('now'), enrich_model=? WHERE id=?`
  );
  let done = 0,
    failed = 0;
  await pool(todo, async (r) => {
    const changes = (() => {
      try {
        return (JSON.parse(r.changes) as { path: string; description: string }[])
          .map((c) => `- ${c.description || c.path}`)
          .slice(0, 15)
          .join("\n");
      } catch {
        return "";
      }
    })();
    const user = `Project: ${r.project}\nSession title: ${r.title}\nDate: ${r.date}\n\nSummary:\n${(r.summary ?? "").slice(0, 2500)}\n\nChanges:\n${changes}`;
    try {
      const reply = await chat(SESSION_SYSTEM, user, 2000);
      const parsed = parseJsonReply<{ headline: string; bullets: string[] }>(reply);
      update.run(parsed.headline?.slice(0, 200) ?? null, JSON.stringify(parsed.bullets ?? []), MODEL, r.id);
      done++;
    } catch (e) {
      failed++;
      console.error(`  session ${r.id} (${r.project} ${r.date}): ${(e as Error).message.slice(0, 120)}`);
    }
    if ((done + failed) % 25 === 0) console.log(`  ...${done + failed}/${todo.length} (${failed} failed)`);
  });
  console.log(`Sessions enriched: ${done}, failed: ${failed}`);
}

async function enrichProjects() {
  const where = FORCE ? "" : "WHERE enriched_at IS NULL";
  const rows = db
    .prepare(`SELECT id, slug, name, description, tech, session_count FROM projects ${where} ORDER BY session_count DESC`)
    .all() as { id: number; slug: string; name: string; description: string | null; tech: string; session_count: number }[];
  const todo = rows.slice(0, LIMIT);
  console.log(`Projects to enrich: ${todo.length}`);
  const update = db.prepare(
    `UPDATE projects SET tagline=?, overview=?, category=?, enriched_at=datetime('now'), enrich_model=? WHERE id=?`
  );
  const sampleStmt = db.prepare(
    `SELECT title, COALESCE(headline, substr(summary,1,300)) AS gist FROM sessions
     WHERE project_id=? AND summary IS NOT NULL ORDER BY word_count DESC LIMIT 8`
  );
  let done = 0,
    failed = 0;
  await pool(todo, async (r) => {
    const samples = (sampleStmt.all(r.id) as { title: string; gist: string }[])
      .map((s) => `- ${s.title}: ${s.gist}`)
      .join("\n");
    const user = `Project folder: ${r.slug}\nName: ${r.name}\nREADME description: ${r.description ?? "(none)"}\nTech: ${r.tech}\nSessions logged: ${r.session_count}\n\nSample session summaries:\n${samples || "(no sessions — judge from name/description/tech)"}`;
    try {
      const reply = await chat(PROJECT_SYSTEM, user, 2200);
      const parsed = parseJsonReply<{ tagline: string; overview: string; category: string }>(reply);
      update.run(parsed.tagline?.slice(0, 160) ?? null, parsed.overview ?? null, parsed.category ?? "Other", MODEL, r.id);
      done++;
    } catch (e) {
      failed++;
      console.error(`  project ${r.slug}: ${(e as Error).message.slice(0, 120)}`);
    }
  });
  console.log(`Projects enriched: ${done}, failed: ${failed}`);
}

(async () => {
  await pickModel();
  if (!flag("--projects-only")) await enrichSessions();
  if (!flag("--sessions-only")) await enrichProjects();
  rebuildFts(db);
  console.log("FTS rebuilt. Done.");
})();
