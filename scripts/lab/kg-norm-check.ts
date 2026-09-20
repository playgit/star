/**
 * The unit test for src/lib/kg/norm.ts (`npm run lab:kg-norm`): names that must share a key,
 * names that must not, quotes that must or must not verify, what counts as personal data, and
 * one worked reply through the extraction validator. Pure, offline, no DB. Add a case when a
 * name surprises you (docs/lab/06-knowledge-graphs.md, Try 3).
 *
 * Usage: npm run lab:kg-norm [-- "Some Name" [Type]]   (the extra args print one name's key)
 */
import { canonicalKey, hasPersonalData, normName, validateExtraction, verifyQuote } from "../../src/lib/kg/norm";
import { findLeaks } from "../../src/lib/redact";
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

// --- privacy ----------------------------------------------------------------------------------
function personal(s: string, want: boolean) {
  const got = hasPersonalData(s);
  cases.push({ label: `personal data ${want ? "found" : "not found"}: ${JSON.stringify(s)}`, ok: got === want, detail: String(got) });
}
personal("mail kam@kamstar.net", true);
personal("ssh admin@gx10 and reboot", true); // a user@host is a username
personal("postgres://nexusos:secret@localhost:5432/nexus", true);
personal("rotate the HF token hf_MefHNpw…", true);
personal("the `@crunch/content` package", false); // npm scope
personal("pinned short-deck@1.0.0 and chrome@stable", false); // versions
personal("set HF_HUB_ENABLE_HF_TRANSFER for hf_transfer", false);

// Private hostnames (.planning/hostname-redaction, seam 5). Defence in depth: ingest redacts
// before the text reaches the DB, so with the seams in place none of these can reach the graph.
personal("the container on kampoc.gsq.internal:3050", true);
personal("embeddings from wanda-gpu-2.lat.internal.ru.com", true);
personal("the staging alias tm.expertsplus.ai", true);
personal("the service at 10.107.32.41:8000", true);
personal("deployed to devserver.internal.example:3050", false); // the pseudonym is what we WANT stored
personal("bound to 127.0.0.1:3000 and 0.0.0.0", false); // exempt IPs
personal("pulled the image from github.com/kstar/star", false); // vendor: neutralised at ingest, not a drop
personal("llama.cpp, window.confirm and chrome.storage.sync", false); // the survey's false positives
personal("app.kubernetes.io/name and socket.io", false); // exempt dotted names

// --- the extraction validator -----------------------------------------------------------------
const vsource = {
  summary:
    "Moved the vectors into **sqlite-vec** (`vec0`) inside `star.db`, so the deploy stays one\nread-only file. " +
    "The list uses `@tanstack/react-virtual`. Then admin@gx10 rebuilt it.",
  decisions: "- Kept float32 at 2,560 dims — int8 would save 60 MB.",
};
const v = validateExtraction(
  {
    entities: [
      { name: "sqlite-vec", type: "Technology", description: "Vector search inside SQLite." },
      { name: "Postgres", type: "Technology", description: "Never mentioned." }, // its only relation fails → unanchored
      { name: "kam@example.com", type: "ExternalSystem", description: "" }, // privacy: email
      { name: "Kam's laptop", type: "ExternalSystem", description: "" }, // privacy: a person's word
      { name: "Secret Sauce", type: "Technology", description: "" }, // privacy: the typed ban entry
      { name: "`@tanstack/react-virtual`", type: "Technology", description: "Virtual lists." }, // kept as tanstack/react-virtual
      { name: "Keep float32 vectors", type: "Decision", description: "Sent to kam@example.com." }, // kept, description blanked
    ],
    relations: [
      { src: "Star", rel: "USES", dst: "sqlite-vec", quote: "Moved the vectors into **sqlite-vec** (`vec0`)" }, // Star made from the project
      { src: "Star", rel: "USES", dst: "Postgres", quote: "Switched the vector store to Postgres with pgvector" }, // quote
      { src: "star", rel: "DECIDED", dst: "Keep float32 vectors", quote: "Kept float32 at 2,560 dims" }, // the slug is the project
      { src: "Star", rel: "DECIDED", dst: "One read-only file", quote: "the deploy stays one\nread-only file" }, // dst made a Decision
      { src: "sqlite-vec", rel: "USES", dst: "BM25", quote: "Moved the vectors into sqlite-vec" }, // BM25 could be 2 types → endpoint
      { src: "Kam's laptop", rel: "USES", dst: "sqlite-vec", quote: "Moved the vectors into sqlite-vec" }, // privacy
      { src: "sqlite-vec", rel: "DEPENDS_ON", dst: "Star", quote: "inside `star.db`, so the deploy" }, // Technology → Project: RELATES_TO
      { src: "Star", rel: "USES", dst: "sqlite-vec", quote: "Moved the vectors into **sqlite-vec** (`vec0`)" }, // duplicate
      { src: "Star", rel: "USES", dst: "star", quote: "Moved the vectors into sqlite-vec" }, // self
      { src: "Star", rel: "USES", dst: "sqlite-vec", quote: "Then admin@gx10 rebuilt it." }, // privacy: user@host in the quote
    ],
  },
  { source: vsource, project: { name: "Star", slug: "star" }, people: ["kam", "kstar"], ban: ["Technology:Secret Sauce"] }
);
const kept = v.relations.map((r) => `${r.src} ${r.rel}${r.was ? `(${r.was})` : ""} ${r.dst} [${r.field}]`);
const wantKept = [
  "Star USES sqlite-vec [summary]",
  "Star DECIDED Keep float32 vectors [decisions]",
  "Star DECIDED One read-only file [summary]",
  "sqlite-vec RELATES_TO(DEPENDS_ON) Star [summary]",
];
cases.push({ label: "validator: the relations kept, with rel, field and downgrade", ok: kept.join(" | ") === wantKept.join(" | "), detail: kept.join(" | ") });
const drops = JSON.stringify(v.stats.droppedRelations);
cases.push({
  label: "validator: relation drops by reason",
  ok: drops === JSON.stringify({ quote: 1, endpoint: 1, privacy: 2, duplicate: 1, self: 1 }),
  detail: drops,
});
const names = v.entities.map((e) => `${e.name}:${e.type}`).sort().join(", ");
cases.push({
  label: "validator: entities kept (made, anchored, Decision)",
  ok: names === "Keep float32 vectors:Decision, One read-only file:Decision, Star:Project, sqlite-vec:Technology, tanstack/react-virtual:Technology",
  detail: names,
});
cases.push({
  label: "validator: entity drops by reason",
  ok: JSON.stringify(v.stats.droppedEntities) === JSON.stringify({ privacy: 3, unanchored: 1 }),
  detail: JSON.stringify(v.stats.droppedEntities),
});
cases.push({
  label: "validator: nothing personal is stored (no @, no Kam, no leak the rule knows)",
  // The catch-all over everything kg_raw would hold. findLeaks is the same function the guard
  // (`npm run redact:check`) runs, so this case and the gate can never disagree.
  ok: !/@|kam/i.test(JSON.stringify(v)) && findLeaks(JSON.stringify(v)).length === 0,
  detail: `${JSON.stringify(v).length} chars, dropped list: ${v.dropped.map((d) => d.why).join(",")}`,
});

// --- the dropped[] record is stored, so it is redacted too ------------------------------------
// A privacy drop is counted only, but every other reason keeps src/rel/dst/quote in kg_raw.json.
// A private host in a quote is already caught as "privacy" above; what survives that is a VENDOR
// domain, which is not personal data but is still neutralised. A "quote" drop is the risky one:
// the quote failed verification, so it is text the stored session does not contain.
const dsource = { summary: "Pushed the image and moved on." };
const dropTest = validateExtraction(
  {
    entities: [{ name: "Registry", type: "ExternalSystem", description: "" }],
    relations: [
      { src: "Star", rel: "USES", dst: "Registry", quote: "Pushed the image to ghcr.io/kstar/star from github.com" },
      { src: "Star", rel: "USES", dst: "Registry", quote: "Pushed it to kampoc.gsq.internal, a private box" },
    ],
  },
  { source: dsource, project: { name: "Star", slug: "star" } }
);
const droppedJson = JSON.stringify(dropTest.dropped);
cases.push({
  label: "validator: a stored dropped[] quote is redacted (vendor domain neutralised)",
  ok: droppedJson.includes("ghcr.example") && droppedJson.includes("github.example") && !droppedJson.includes("ghcr.io"),
  detail: droppedJson.slice(0, 160),
});
cases.push({
  label: "validator: a private host in a failed quote is a privacy drop, never stored",
  ok: !droppedJson.includes("gsq.internal") && dropTest.stats.droppedRelations.privacy === 1,
  detail: JSON.stringify(dropTest.stats.droppedRelations),
});
cases.push({
  label: "validator: findLeaks finds nothing in the whole dropped[] record",
  ok: findLeaks(droppedJson).length === 0,
  detail: `${dropTest.dropped.length} dropped, ${findLeaks(droppedJson).length} leaks`,
});
let threwOnArray = false;
try {
  validateExtraction([], { source: vsource, project: { name: "Star", slug: "star" } });
} catch {
  threwOnArray = true;
}
cases.push({ label: "validator: a reply that isn't an object throws", ok: threwOnArray, detail: String(threwOnArray) });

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
