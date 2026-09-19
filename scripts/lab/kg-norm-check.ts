/**
 * The unit test for src/lib/kg/norm.ts (`npm run lab:kg-norm`): names that must share a key,
 * names that must not, and quotes that must or must not verify. Pure, offline, no DB. Add a
 * case when a name surprises you (docs/lab/06-knowledge-graphs.md, Try 3).
 *
 * Usage: npm run lab:kg-norm [-- "Some Name" [Type]]   (the extra args print one name's key)
 */
import { canonicalKey, normName, verifyQuote } from "../../src/lib/kg/norm";
import type { NodeType } from "../../src/lib/kg/types";

type Case = { label: string; ok: boolean; detail: string };
const cases: Case[] = [];

function sameKey(type: NodeType, names: string[], slug?: string) {
  const keys = names.map((n) => canonicalKey(type, n, slug));
  cases.push({
    label: `same key: ${names.map((n) => JSON.stringify(n)).join(" = ")}`,
    ok: new Set(keys).size === 1,
    detail: [...new Set(keys)].join(" | "),
  });
}

function differentKey(type: NodeType, a: string, b: string, slug?: string) {
  const ka = canonicalKey(type, a, slug);
  const kb = canonicalKey(type, b, slug);
  cases.push({ label: `different keys: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`, ok: ka !== kb, detail: `${ka} | ${kb}` });
}

function norm(type: NodeType | undefined, s: string, want: string) {
  const got = normName(s, type);
  cases.push({ label: `normName(${JSON.stringify(s)}${type ? `, ${type}` : ""}) = ${JSON.stringify(want)}`, ok: got === want, detail: got });
}

function quote(q: string, source: string | Record<string, string>, want: boolean, field?: string) {
  const r = verifyQuote(q, source);
  const ok = r.ok === want && (field === undefined || r.field === field);
  cases.push({
    label: `${want ? "verified" : "rejected"}: ${JSON.stringify(q.length > 60 ? q.slice(0, 57) + "…" : q)}`,
    ok,
    detail: `ok=${r.ok} score=${r.score.toFixed(2)}${r.field ? ` field=${r.field}` : ""}`,
  });
}

// --- names ------------------------------------------------------------------------------------
sameKey("Technology", ["Next.js", "NextJS", "nextjs", "next js", "`Next.js`"]);
sameKey("Technology", ["Node.js", "node.js", "NodeJS"]);
sameKey("Technology", ["PostgreSQL", "postgresql", "  PostgreSQL  "]);
sameKey("ExternalSystem", ["LM Studio", "lm  studio", "the LM Studio"]);
sameKey("Concept", ["Reciprocal-rank fusion", "reciprocal-rank fusion"]);
sameKey("Concept", ["Café search", "cafe search"]);
differentKey("Technology", "C#", "C++");
differentKey("Technology", "S3/MinIO", "S3 MinIO");
norm("Concept", "The “hybrid” search", "hybrid search");
norm("Technology", "vec0.py", "vec0");
norm("Component", "search.ts", "search.ts");
norm("Concept", "RRF (k = 60)", "rrf k 60");
norm("Project", "🚀 LightRAG: Simple and Fast", "lightrag simple and fast");
cases.push({
  label: "project-scoped: Component keys differ across projects",
  ok: canonicalKey("Component", "search.ts", "star") !== canonicalKey("Component", "search.ts", "summit"),
  detail: `${canonicalKey("Component", "search.ts", "star")} | ${canonicalKey("Component", "search.ts", "summit")}`,
});
cases.push({
  label: "project-scoped: Technology key ignores the project",
  ok: canonicalKey("Technology", "React", "star") === canonicalKey("Technology", "React"),
  detail: canonicalKey("Technology", "React", "star"),
});
let threw = false;
try {
  canonicalKey("Decision", "use sqlite-vec");
} catch {
  threw = true;
}
cases.push({ label: "a Decision without a project slug throws", ok: threw, detail: String(threw) });

// --- quotes -----------------------------------------------------------------------------------
const summary =
  "Moved the vectors into **sqlite-vec** (`vec0`) inside `star.db`, so the deploy stays one\nread-only file. " +
  "Search now fuses [BM25](https://example.com) and KNN with *reciprocal-rank fusion* (k = 60).";
const decisions = "- Kept float32 at 2,560 dims — int8 would save 60 MB but shifts the tooltips' cosines.";
quote("Moved the vectors into sqlite-vec (vec0) inside star.db", summary, true);
quote("Search now fuses BM25 and KNN with reciprocal-rank fusion", summary, true);
quote("the deploy stays one read-only file", { summary, decisions }, true, "summary");
quote("Kept float32 at 2,560 dims - int8 would save 60 MB", { summary, decisions }, true, "decisions");
quote("Moved the vectors into sqlite-vec inside the star.db file", summary, true); // one word added, one dropped
quote("Switched the vector store to Postgres with pgvector for scale", summary, false); // fabricated
quote("Kept float32 because int8 broke search entirely", { summary, decisions }, false); // same words, new claim
quote("", summary, false);

// --- report -----------------------------------------------------------------------------------
const extra = process.argv.slice(2);
if (extra.length) {
  const [name, type = "Concept", slug = "star"] = extra;
  console.log(`normName → ${JSON.stringify(normName(name, type as NodeType))}`);
  console.log(`canonicalKey → ${canonicalKey(type as NodeType, name, slug)}\n`);
}
let failed = 0;
for (const c of cases) {
  if (!c.ok) failed++;
  console.log(`${c.ok ? "✓" : "✗"} ${c.label.padEnd(78)} ${c.detail}`);
}
console.log(`\n${cases.length - failed}/${cases.length} passed`);
if (failed) process.exit(1);
