/**
 * Lab 01b: what chunking produces (`npm run lab:chunks`). Companion to
 * docs/lab/01-embeddings-and-chunking.md. A dry run: it reads the DB, never writes, and makes
 * no network call.
 *
 * It builds every chunk scripts/embed.ts would embed and prints:
 *   1. counts per kind and per section, with how many sections had to be split;
 *   2. a length histogram (characters and estimated tokens);
 *   3. the 10 longest chunks and the sessions that produce the most chunks;
 *   4. the vector storage this implies, including vec0's 1,024-slot blocks.
 * It also self-tests splitLong on a few inline cases and checks the invariants embed.ts relies
 * on (cap, unique keys, one card per parent), and exits non-zero if any fail.
 *
 * Try: `EMBED_SECTIONS=card,summary npm run lab:chunks`, or lower MAX_CHUNK_CHARS in
 * src/lib/chunking.ts and watch the split counts move.
 */
import Database from "better-sqlite3";
import fs from "fs";
import { DB_PATH } from "../../src/lib/db";
import { DEFAULT_EMBED_DIMS } from "../../src/lib/llm/config";
import {
  MAX_CHUNK_CHARS,
  parseSectionFilter,
  splitLong,
  stripHeader,
  tokenEstimate,
  type ChunkSpec,
} from "../../src/lib/chunking";
import { CHUNK_KINDS, loadChunkSpecs } from "../lib/chunk-source";

let failed = false;
function check(ok: boolean, message: string) {
  console.log(`${ok ? "✓" : "✗"} ${message}`);
  if (!ok) failed = true;
}

const squash = (s: string) => s.replace(/\s+/g, "");
const fmt = (n: number) => n.toLocaleString("en-GB");
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

// --- splitLong self-test ------------------------------------------------------------------
function selfTest() {
  const para = (n: number, words: number) =>
    Array.from({ length: n }, (_, i) =>
      Array.from({ length: words }, (_, w) => `word${i}_${w}`).join(" ") + "."
    ).join("\n\n");
  const cases: { name: string; text: string; budget: number; parts?: number }[] = [
    { name: "short text stays whole", text: "One line.", budget: 100, parts: 1 },
    { name: "paragraphs split on blank lines", text: para(6, 40), budget: 1000 },
    {
      name: "a list splits between items",
      text: Array.from({ length: 60 }, (_, i) => `- item ${i}: ${"x".repeat(40)}`).join("\n"),
      budget: 800,
    },
    { name: "a run with no separators is hard-cut", text: "y".repeat(2500), budget: 1000 },
    {
      name: "parts come out balanced, not full + tiny tail",
      text: Array.from({ length: 80 }, (_, i) => `Sentence number ${i} is here.`).join(" "),
      budget: 1500,
      parts: 2,
    },
  ];
  for (const c of cases) {
    const parts = splitLong(c.text, c.budget);
    const ok =
      parts.every((p) => p.length <= c.budget) &&
      squash(parts.join("")) === squash(c.text) &&
      (c.parts === undefined || parts.length === c.parts);
    const sizes = parts.map((p) => p.length).join(" + ");
    check(ok, `splitLong: ${c.name} (${fmt(c.text.length)} chars, budget ${c.budget} → ${parts.length} part(s): ${sizes})`);
    if (c.name.startsWith("a list")) {
      check(
        parts.every((p) => p.split("\n").every((line) => /^- item \d+: x+$/.test(line))),
        "splitLong: list items are never cut in half"
      );
    }
  }
}

// --- distribution ---------------------------------------------------------------------------
function table(rows: (string | number)[][], header: string[]) {
  const all = [header, ...rows.map((r) => r.map((c) => (typeof c === "number" ? fmt(c) : c)))];
  const widths = header.map((_, i) => Math.max(...all.map((r) => String(r[i]).length)));
  for (const [i, r] of all.entries()) {
    console.log(
      "  " + r.map((c, j) => (j === 0 ? String(c).padEnd(widths[j]) : String(c).padStart(widths[j]))).join("  ")
    );
    if (i === 0) console.log("  " + widths.map((w) => "-".repeat(w)).join("  "));
  }
}

function main() {
  if (!fs.existsSync(DB_PATH)) {
    console.error(`No DB at ${DB_PATH}. Run npm run ingest first.`);
    process.exit(1);
  }
  const sections = parseSectionFilter(process.env.EMBED_SECTIONS);
  const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
  const specs = loadChunkSpecs(db, {}, sections);

  console.log(`\nChunking ${DB_PATH}`);
  console.log(`  MAX_CHUNK_CHARS ${fmt(MAX_CHUNK_CHARS)} · session sections: ${[...sections].join(", ")}\n`);

  selfTest();
  console.log();

  // 1. per kind
  const byKind = CHUNK_KINDS.map((kind) => {
    const cs = specs.filter((c) => c.kind === kind);
    const parents = new Set(cs.map((c) => c.ref_id)).size;
    return [
      kind,
      parents,
      cs.length,
      cs.filter((c) => c.is_card).length,
      cs.filter((c) => c.seq > 0).length,
      Math.round(cs.reduce((s, c) => s + c.text.length, 0) / Math.max(cs.length, 1)),
      cs.reduce((s, c) => s + tokenEstimate(c.text), 0),
    ];
  });
  const totalTokens = specs.reduce((s, c) => s + tokenEstimate(c.text), 0);
  console.log("Per kind:");
  table(
    [...byKind, ["total", "", specs.length, specs.filter((c) => c.is_card).length, specs.filter((c) => c.seq > 0).length, Math.round(specs.reduce((s, c) => s + c.text.length, 0) / specs.length), totalTokens]],
    ["kind", "parents", "chunks", "cards", "extra parts", "avg chars", "token_est"]
  );

  // 1b. per session section (knowledge sections are headings, so they are pooled)
  const sectionKey = (c: ChunkSpec) => (c.kind === "session" ? `session · ${c.section}` : `${c.kind} · ${c.kind === "knowledge" ? (c.section === "intro" ? "intro" : "## heading") : c.section}`);
  const bySection = new Map<string, ChunkSpec[]>();
  for (const c of specs) bySection.set(sectionKey(c), [...(bySection.get(sectionKey(c)) ?? []), c]);
  console.log("\nPer section:");
  table(
    [...bySection.entries()].map(([k, cs]) => {
      const lens = cs.map((c) => c.text.length).sort((a, b) => a - b);
      return [k, cs.length, cs.filter((c) => c.seq > 0).length, lens[Math.floor(lens.length / 2)], lens[Math.floor(lens.length * 0.9)], lens[lens.length - 1]];
    }),
    ["section", "chunks", "extra parts", "p50 chars", "p90 chars", "max chars"]
  );

  // 2. histogram
  const edges = [250, 500, 1000, 1500, 2000, 2500, MAX_CHUNK_CHARS];
  console.log("\nLength histogram (chars; tokens ≈ chars/4):");
  let lo = 0;
  const widest = Math.max(...edges.map((hi, i) => specs.filter((c) => c.text.length > (i ? edges[i - 1] : 0) && c.text.length <= hi).length));
  for (const hi of edges) {
    const n = specs.filter((c) => c.text.length > lo && c.text.length <= hi).length;
    const bar = "█".repeat(Math.round((n / widest) * 40));
    console.log(`  ${String(lo + 1).padStart(5)}–${String(hi).padEnd(5)} ~${String(Math.round(hi / 4)).padStart(4)} tok  ${String(n).padStart(5)}  ${bar}`);
    lo = hi;
  }
  const over = specs.filter((c) => c.text.length > MAX_CHUNK_CHARS).length;
  if (over) console.log(`  > ${MAX_CHUNK_CHARS}: ${over}`);

  // 3. extremes
  console.log("\n10 longest chunks:");
  table(
    [...specs]
      .sort((a, b) => b.text.length - a.text.length)
      .slice(0, 10)
      .map((c) => [`${c.kind}:${c.ref_id}`, c.section.slice(0, 28), c.seq, c.text.length, c.text.split("\n")[0].slice(0, 60)]),
    ["ref", "section", "seq", "chars", "header"]
  );
  const perSession = new Map<number, ChunkSpec[]>();
  for (const c of specs.filter((c) => c.kind === "session")) perSession.set(c.ref_id, [...(perSession.get(c.ref_id) ?? []), c]);
  console.log("\nSessions with the most chunks:");
  table(
    [...perSession.entries()]
      .sort((a, b) => b[1].length - a[1].length || b[1].reduce((s, c) => s + c.text.length, 0) - a[1].reduce((s, c) => s + c.text.length, 0))
      .slice(0, 5)
      .map(([id, cs]) => [`session:${id}`, cs.length, cs.reduce((s, c) => s + c.text.length, 0), cs.map((c) => `${c.section}${c.seq ? `#${c.seq}` : ""}`).join(" ")]),
    ["ref", "chunks", "chars", "sections"]
  );

  // 4. storage
  const dims = DEFAULT_EMBED_DIMS;
  const vecBytes = specs.length * dims * 4;
  const blocks = CHUNK_KINDS.reduce((s, k) => s + Math.ceil(specs.filter((c) => c.kind === k).length / 1024), 0);
  console.log(`\nStorage at ${fmt(dims)} dims (float32 = 4 bytes each):`);
  console.log(`  vectors:   ${fmt(specs.length)} × ${fmt(dims * 4)} bytes = ${mb(vecBytes)}`);
  console.log(`  vec0 file: ${blocks} block(s) of 1,024 slots (one partition per kind) = ${mb(blocks * 1024 * dims * 4)}`);
  console.log(`  text:      ${mb(specs.reduce((s, c) => s + Buffer.byteLength(c.text), 0))} in chunks.text, once more in chunks_fts's index`);

  // invariants embed.ts relies on
  console.log();
  const keys = new Set(specs.map((c) => `${c.kind}:${c.ref_id}:${c.section}:${c.seq}`));
  check(keys.size === specs.length, `every chunk key is unique (${fmt(keys.size)})`);
  const longest = Math.max(...specs.map((c) => c.text.length));
  check(longest <= MAX_CHUNK_CHARS, `longest chunk ${fmt(longest)} chars ≤ MAX_CHUNK_CHARS ${fmt(MAX_CHUNK_CHARS)}`);
  check(specs.every((c) => stripHeader(c.text).trim().length > 0), "no chunk has an empty body");
  if (sections.has("card")) {
    const parents =
      (db.prepare(`SELECT (SELECT COUNT(*) FROM sessions) + (SELECT COUNT(*) FROM projects) + (SELECT COUNT(*) FROM knowledge) n`).get() as { n: number }).n;
    const cards = specs.filter((c) => c.is_card).length;
    check(cards === parents, `one card per parent (${fmt(cards)} cards, ${fmt(parents)} sessions + projects + knowledge docs)`);
  }
  process.exit(failed ? 1 : 0);
}

main();
