/**
 * The people half of `npm run redact -- --report` (and the collector behind `--people-files`):
 * what stage 4 of the rule would do to every text it is shown, counted per list entry and per
 * column, with before/after prose a reviewer can judge the wording from.
 *
 * Two outputs, kept apart on purpose:
 *   - `printPeopleSummary` writes to stdout and prints **entry ids and counts only**. It runs inside
 *     `npm run sync` (scripts/sync-data.sh step 1), whose terminal output is not a place for names.
 *   - `writeWordingReport` writes the name-bearing detail to a file the caller names, which must be
 *     under the gitignored `data/people-survey/`.
 */
import fs from "fs";
import path from "path";
import { findLeaks, redactSpans, redactText, type RedactSpan } from "../../src/lib/redact";
import { findDeclined, findPersonCandidates, type CompiledPeople } from "../../src/lib/redact-people";

export type Surface = "db" | "knowledge" | "sources";

interface Sample {
  where: string;
  column: string;
  how: string;
  before: string;
  after: string;
}

interface EntryStat {
  occurrences: number;
  rows: Set<string>;
  columns: Map<string, number>;
  hows: Map<string, number>;
  surfaces: Map<Surface, number>;
  /** the spelling as it appears → count; only ever written to the wording report */
  spellings: Map<string, number>;
  samples: Sample[];
  sampled: Set<string>;
}

interface Candidate {
  count: number;
  nets: Set<string>;
  where: string;
  sample: string;
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * The before/after of one window of `text`, the after taken from the *whole* text's edits: a
 * person's wording depends on the rest of the text, so an excerpt must not be re-redacted alone.
 */
export function windowed(text: string, spans: readonly RedactSpan[], from: number, to: number): { before: string; after: string } {
  let a = Math.max(0, from);
  let b = Math.min(text.length, to);
  for (const sp of spans) {
    if (sp.start < a && sp.end > a) a = sp.start;
    if (sp.start < b && sp.end > b) b = sp.end;
  }
  let out = "";
  let at = a;
  for (const sp of spans) {
    if (sp.start < a || sp.end > b) continue;
    out += text.slice(at, sp.start) + sp.text;
    at = sp.end;
  }
  out += text.slice(at, b);
  const pre = a > 0 ? "…" : "";
  const post = b < text.length ? "…" : "";
  return { before: `${pre}${flat(text.slice(a, b))}${post}`, after: `${pre}${flat(out)}${post}` };
}

function applySpans(text: string, spans: readonly RedactSpan[]): string {
  let out = "";
  let at = 0;
  for (const sp of spans) {
    out += text.slice(at, sp.start) + sp.text;
    at = sp.end;
  }
  return out + text.slice(at);
}

export class PeopleCollector {
  readonly entries = new Map<string, EntryStat>();
  /** Unlisted name-shaped tokens in the DB: `people_unclassified` is their count. */
  readonly candidates = new Map<string, Candidate>();
  /** The same, in the on-disk files: shown, never counted into the machine line. */
  readonly fileCandidates = new Map<string, Candidate>();
  readonly declined: { id: string; value: string; where: string; sample: string }[] = [];
  /** A listed single-word name followed by an unlisted capitalised word: a surname the list lacks? */
  readonly surnames: { id: string; pair: string; where: string; before: string; after: string }[] = [];
  readonly collisions: { where: string; role: string; ids: string[]; before: string; after: string }[] = [];
  readonly columns = new Map<string, { changed: number; total: number }>();
  readonly surfaceRows = new Map<Surface, Set<string>>();
  dbLeaks = 0;
  fileLeaks = 0;
  checked = 0;
  notIdempotent = 0;
  notClean = 0;
  jsonBroken = 0;
  private readonly roleOf = new Map<string, string>();

  constructor(
    readonly rule: CompiledPeople,
    readonly dict: ReadonlySet<string> | undefined,
    readonly maxSamples = 5
  ) {
    for (const e of rule.entries) this.roleOf.set(e.id, e.role.bare);
  }

  /** Count a column's row whether or not it changes, so the per-column table has a denominator. */
  row(column: string): void {
    const c = this.columns.get(column) ?? { changed: 0, total: 0 };
    c.total++;
    this.columns.set(column, c);
  }

  add(text: string | null, where: string, column: string, surface: Surface, opts: { json?: boolean } = {}): void {
    if (!text) return;
    const people = this.rule;
    const spans = redactSpans(text, { people });
    const personSpans = spans.filter((sp) => sp.members);

    // the detector, and the word-names the guard declined
    const cands = findPersonCandidates(text, people, this.dict);
    const bucket = surface === "db" ? this.candidates : this.fileCandidates;
    for (const c of cands) {
      const seen = bucket.get(c.key);
      if (seen) {
        seen.count++;
        c.nets.forEach((n) => seen.nets.add(n));
      } else bucket.set(c.key, { count: 1, nets: new Set(c.nets), where, sample: windowed(text, [], c.offset - 70, c.offset + c.value.length + 70).before });
    }
    for (const d of findDeclined(text, people)) {
      this.declined.push({ id: d.id, value: d.value, where, sample: windowed(text, [], d.start - 70, d.end + 70).before });
    }
    if (!personSpans.length) return;

    if (surface === "db") this.dbLeaks += personSpans.reduce((n, sp) => n + sp.members!.length, 0);
    else this.fileLeaks += personSpans.reduce((n, sp) => n + sp.members!.length, 0);
    const col = this.columns.get(column);
    if (col) col.changed++;
    const rows = this.surfaceRows.get(surface) ?? new Set<string>();
    rows.add(where);
    this.surfaceRows.set(surface, rows);

    for (const sp of personSpans) {
      for (const m of sp.members!) {
        const st: EntryStat = this.entries.get(m.id) ?? {
          occurrences: 0,
          rows: new Set(),
          columns: new Map(),
          hows: new Map(),
          surfaces: new Map(),
          spellings: new Map(),
          samples: [],
          sampled: new Set(),
        };
        st.occurrences++;
        st.rows.add(where);
        st.columns.set(column, (st.columns.get(column) ?? 0) + 1);
        st.hows.set(sp.how!, (st.hows.get(sp.how!) ?? 0) + 1);
        st.surfaces.set(surface, (st.surfaces.get(surface) ?? 0) + 1);
        st.spellings.set(m.value, (st.spellings.get(m.value) ?? 0) + 1);
        // diverse samples first: one per column × grammar, then any, up to the cap
        const key = `${column}|${sp.how}`;
        if (st.samples.length < this.maxSamples && (!st.sampled.has(key) || st.samples.length < 2)) {
          st.sampled.add(key);
          st.samples.push({ where, column, how: sp.how!, ...windowed(text, spans, sp.start - 90, sp.end + 90) });
        }
        this.entries.set(m.id, st);
      }
    }

    // "<First> <Unlisted>": the rule rewrites the first name and leaves what may be a surname
    for (const sp of personSpans) {
      if (sp.how !== "prose" || sp.members!.length !== 1) continue;
      const m = sp.members![0];
      if (/\s/.test(m.value) || this.rule.byHandle.has(m.value) || /['’]s?$/.test(sp.value)) continue;
      const next = /^[ \t]+(\p{Lu}[\p{Ll}\p{M}]+)(?![\p{L}])/u.exec(text.slice(sp.end, sp.end + 40));
      if (!next || this.rule.quiet.has(next[1].toLowerCase())) continue;
      this.surnames.push({ id: m.id, pair: `${m.value} ${next[1]}`, where, ...windowed(text, spans, sp.start - 70, sp.end + 90) });
    }

    // two people who share a role in one text: how the wording keeps them apart
    const ids = new Map<string, string[]>();
    for (const sp of personSpans) {
      if (sp.how === "ident") continue;
      for (const m of sp.members!) {
        const role = this.roleOf.get(m.id)!;
        const list = ids.get(role) ?? [];
        if (!list.includes(m.id)) list.push(m.id);
        ids.set(role, list);
      }
    }
    for (const [role, list] of ids) {
      if (list.length < 2) continue;
      const second = personSpans.find((sp) => sp.how !== "ident" && sp.members!.some((m) => m.id === list[1]))!;
      const first = personSpans.find((sp) => sp.how !== "ident" && sp.members!.some((m) => m.id === list[0]))!;
      const from = second.start - first.start < 260 ? first.start - 60 : second.start - 120;
      this.collisions.push({ where, role, ids: list, ...windowed(text, spans, from, second.end + 90) });
    }

    // the properties the guard rests on, over every text the rule changes
    this.checked++;
    const once = applySpans(text, spans);
    if (redactText(once, { people }) !== once) this.notIdempotent++;
    if (findLeaks(once, { people }).some((l) => l.rule.startsWith("person:"))) this.notClean++;
    if (opts.json) {
      try {
        JSON.parse(text);
        try {
          JSON.parse(once);
        } catch {
          this.jsonBroken++;
        }
      } catch {
        /* not JSON to begin with */
      }
    }
  }
}

const n = (x: number) => x.toLocaleString("en-GB");
const top = (m: Map<string, number>, k = 6) =>
  [...m.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
    .map(([key, v]) => `${key} ${n(v)}`)
    .join(", ");

/** stdout: ids and counts only — this runs inside `npm run sync`. */
export function printPeopleSummary(c: PeopleCollector, wordingPath: string | undefined, heading: (t: string) => string): void {
  console.log(heading("People (stage 4) — ids and counts only; the wording is in the file below"));
  const ids = c.rule.entries.map((e) => e.id);
  const hit = ids.filter((id) => c.entries.has(id));
  console.log(`  list          ${n(c.rule.entries.length)} entries, ${n(c.rule.spellings.length)} spellings — ${n(hit.length)} occur, ${n(ids.length - hit.length)} have 0 occurrences`);
  for (const id of hit) {
    const s = c.entries.get(id)!;
    console.log(`  ${id.padEnd(5)} ${String(n(s.occurrences)).padStart(5)} in ${String(n(s.rows.size)).padStart(4)} places   ${top(s.columns, 4)}`);
  }
  console.log(`\n  per column (rows the people stage changes):`);
  for (const [key, v] of c.columns) if (v.changed) console.log(`    ${key.padEnd(28)} ${String(n(v.changed)).padStart(6)} / ${n(v.total)}`);
  for (const [surface, rows] of c.surfaceRows) if (surface !== "db") console.log(`    ${`${surface} files`.padEnd(28)} ${String(n(rows.size)).padStart(6)}`);
  console.log(`\n  role collisions (two listed people sharing a role in one text)   ${n(c.collisions.length)}`);
  console.log(`  word-names left alone by the wordGuard                            ${n(c.declined.length)}`);
  console.log(`  listed first names followed by an unlisted capitalised word       ${n(c.surnames.length)}`);
  console.log(`  idempotence failures / leaks after redaction / broken JSON        ${n(c.notIdempotent)} / ${n(c.notClean)} / ${n(c.jsonBroken)}   (over ${n(c.checked)} changed texts)`);
  console.log(`  unclassified name-shaped tokens: ${n(c.candidates.size)} in the DB, ${n(c.fileCandidates.size)} in files`);
  if (wordingPath) console.log(`\n  wording report → ${wordingPath}  (gitignored; holds names)`);
}

/** The name-bearing detail, for the reviewer. Refuses to write outside data/people-survey/. */
export function writeWordingReport(file: string, c: PeopleCollector, meta: { db: string; files: boolean; generated: string }): void {
  const abs = path.resolve(file);
  if (!abs.startsWith(path.resolve("data", "people-survey") + path.sep)) {
    throw new Error(`the wording report holds names: write it under data/people-survey/ (gitignored), not ${file}`);
  }
  const L: string[] = [];
  const names = new Map<string, string[]>();
  for (const s of c.rule.spellings) names.set(s.id, [...(names.get(s.id) ?? []), s.handle ? `@${s.text} (handle)` : s.text]);
  const q = (s: string) => s.replace(/\|/g, "\\|");

  L.push(`# People redaction: the wording report (${meta.generated})`, "");
  L.push(
    "Local and gitignored. **This file holds real names; never commit, paste or quote it.** Produced by",
    "`npm run redact -- --report --wording <this file>` for gate 2 of `.planning/name-redaction/`. It is a dry",
    "run: nothing was written, not the DB, not `knowledge/`, not the sources.",
    ""
  );
  L.push("## Summary", "");
  L.push(`- DB: \`${meta.db}\`. Files scanned: ${meta.files ? "`knowledge/**` and every on-disk session source" : "none (--no-files)"}.`);
  L.push(`- Listed entries: ${c.rule.entries.length}; with an occurrence: ${c.entries.size}.`);
  L.push(`- Occurrences the rule rewrites: ${n(c.dbLeaks)} in the DB (\`people_leaks\`), ${n(c.fileLeaks)} in files.`);
  for (const [surface, rows] of c.surfaceRows) L.push(`- ${surface}: ${n(rows.size)} ${surface === "db" ? "column values" : "files"} change.`);
  L.push(`- Properties over the ${n(c.checked)} changed texts: ${c.notIdempotent} not idempotent, ${c.notClean} still leaking after redaction, ${c.jsonBroken} \`sessions.changes\` values no longer valid JSON.`);
  L.push(`- Role collisions: ${n(c.collisions.length)}. Word-names left alone: ${n(c.declined.length)}. Unclassified candidates: ${n(c.candidates.size)} in the DB (\`people_unclassified\`), ${n(c.fileCandidates.size)} in files.`);
  L.push("");
  L.push("### How the wording works", "");
  L.push(
    "- **Prose** becomes the entry's role: the first mention in a text is indefinite (\"a tester\"), a later one",
    "  definite (\"the tester\"). After a determiner it is the bare noun (\"the tester review\"). A possessive",
    "  keeps its apostrophe; a sentence, line, bullet, table cell or JSON string start is capitalised; an all-caps",
    "  name stays all-caps.",
    "- **Two people with the same role in one text**: the second is \"another tester\", and nobody becomes \"the",
    "  tester\", which would merge them. A list of people sharing a role collapses: \"two testers\".",
    "- **Identifiers, paths, `@handles`, backticked tokens and email-style `name@`** take the slug (`notes-tester.md`,",
    "  `@tester`). An underscore neighbour turns the slug's hyphens into underscores; SCREAMING_CASE stays upper.",
    "- **wordGuard** names match only Title-case, never before a number, after a calendar preposition (months",
    "  only), before a verb-object word (\"as\", \"the\", \"it\", \"this\"…), as a modal before a bare verb, or next to a",
    "  playing card.",
    "- Names match case-insensitively at word boundaries, longest first; handles case-sensitively. Emails, hosts",
    "  and IPs run first, so a name inside an address is already `[email]`.",
    ""
  );

  L.push("## 1. Every listed entry", "");
  for (const e of c.rule.entries) {
    const s = c.entries.get(e.id);
    L.push(`### ${e.id} — ${names.get(e.id)!.join(", ")} (${e.kind}${e.wordGuard ? ", wordGuard" : ""})`, "");
    L.push(`→ prose **${e.role.indefinite}** / ${e.role.definite} / ${e.role.another} / plural ${e.role.plural}; identifiers \`${e.slug}\``, "");
    if (!s) {
      L.push("**0 occurrences** in the DB" + (meta.files ? ", `knowledge/` and the sources." : "."), "");
      continue;
    }
    L.push(`${n(s.occurrences)} occurrences in ${n(s.rows.size)} places — ${top(s.columns, 8)}. Grammar: ${top(s.hows)}. As written: ${top(s.spellings)}.`, "");
    for (const sm of s.samples) {
      L.push(`- \`${sm.where}\` (${sm.how})`);
      L.push(`  - before: ${sm.before}`);
      L.push(`  - after:  ${sm.after}`);
    }
    L.push("");
  }

  L.push("## 2. Role collisions", "");
  L.push("Two different listed people with the same role in one text. Read these for \"another\" and the collapsed lists.", "");
  if (!c.collisions.length) L.push("None.", "");
  const byRole = new Map<string, number>();
  for (const x of c.collisions) byRole.set(x.role, (byRole.get(x.role) ?? 0) + 1);
  if (byRole.size) L.push(`By role: ${top(byRole, 20)}.`, "");
  const shown = new Set<string>();
  for (const x of c.collisions) {
    const key = `${x.role}|${x.ids.join("+")}`;
    if (shown.has(key)) continue; // one sample per pair of people is enough to judge the wording
    shown.add(key);
    L.push(`- \`${x.where}\` — ${x.role}: ${x.ids.join(", ")}`);
    L.push(`  - before: ${x.before}`);
    L.push(`  - after:  ${x.after}`);
  }
  L.push("");

  L.push("## 3. Word-names the wordGuard left alone", "");
  L.push("Not redacted and not a leak. If one of these is the person, the list entry needs `wordGuard: false` or a handle.", "");
  if (!c.declined.length) L.push("None.", "");
  for (const d of c.declined) L.push(`- ${d.id} \`${d.value}\` in \`${d.where}\`: ${d.sample}`);
  L.push("");

  L.push("## 3b. A listed first name followed by an unlisted capitalised word", "");
  L.push(
    "The rule rewrites the first name and leaves the next word. When that word is a surname, the surname ships",
    "(and may be someone else's full name): add the full name to the list, or confirm it is not a surname.",
    ""
  );
  if (!c.surnames.length) L.push("None.", "");
  const pairs = new Map<string, number>();
  for (const x of c.surnames) pairs.set(x.pair, (pairs.get(x.pair) ?? 0) + 1);
  const shownPair = new Set<string>();
  for (const x of c.surnames) {
    if (shownPair.has(x.pair)) continue;
    shownPair.add(x.pair);
    L.push(`- ${x.id} **${x.pair}** ×${pairs.get(x.pair)} — \`${x.where}\``);
    L.push(`  - before: ${x.before}`);
    L.push(`  - after:  ${x.after}`);
  }
  L.push("");

  const cand = (title: string, m: Map<string, Candidate>, limit: number) => {
    L.push(title, "");
    const rows = [...m.entries()].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]));
    if (!rows.length) L.push("None.", "");
    else {
      L.push("| candidate | count | nets | first seen | sample |", "|---|--:|---|---|---|");
      for (const [key, v] of rows.slice(0, limit)) L.push(`| ${q(key)} | ${v.count} | ${[...v.nets].join("+")} | \`${q(v.where)}\` | ${q(v.sample)} |`);
      if (rows.length > limit) L.push("", `… and ${n(rows.length - limit)} more.`);
      L.push("");
    }
  };
  cand("## 4. Unclassified candidates in the DB (`people_unclassified`) — warn-only", c.candidates, 400);
  cand("## 5. Unclassified candidates in `knowledge/` and the sources", c.fileCandidates, 200);

  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, L.join("\n") + "\n");
}
