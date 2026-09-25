/**
 * People redaction — stage 4 of src/lib/redact.ts's `redactText` (emails → hosts → IPs → people).
 * Pure: no DB, no network, no file access. **The list is passed in**, because it is the names
 * themselves: it lives only in the gitignored `config/redact-people.local.json`, which
 * `scripts/lib/redactor.ts` loads for every writer. `scripts/lab/redact-people-check.ts` is its
 * test (fictional names only); `scripts/redact.ts --report` its wording report. See
 * .planning/name-redaction/PLAN.md §2.
 *
 * Hostnames have a shape (the last label); names don't. So the instrument is a deny-list Kam
 * approved, plus a cheap candidate detector (`findPersonCandidates`) that only *warns*, so a new
 * name surfaces as `people_unclassified` instead of shipping silently.
 *
 * What a match becomes depends on where it sits:
 *   - prose: the entry's role. The first mention in a text is indefinite ("a tester"), a later one
 *     definite ("the tester"); after a determiner it is the bare noun ("the tester review"). When
 *     two people with the same role share a text, the second is "another tester" and nobody
 *     becomes "the tester", which would merge them. A list of people who share a role collapses
 *     ("two testers"). A possessive keeps its apostrophe, a sentence start is capitalised.
 *   - an identifier, a path, an `@handle` or a backticked token: the entry's slug
 *     (`notes-<name>.md` → `notes-tester.md`, `@<name>` → `@tester`).
 * Every replacement is letters, spaces, hyphens and the source's own apostrophe, so the JSON
 * string that is `sessions.changes` stays parseable.
 */

// --- the list ----------------------------------------------------------------------------------

export type PersonKind = "person" | "persona" | "public";

export interface PersonEntry {
  /** A stable, name-free id (`p01`): what logs, errors and reports print instead of the name. */
  id: string;
  kind: PersonKind;
  /** Matched case-insensitively at word boundaries, longest first. */
  names: string[];
  /** Matched case-sensitively, so a two-letter handle never hits `lg:` or a lowercase word. */
  handles?: string[];
  /** What a prose mention becomes: "a tester", "an executive" (or "the facilitator"). */
  role: string;
  /** What an identifier, path or @handle mention becomes: `tester`. */
  slug: string;
  /** A name that is also an ordinary word: matched only capitalised, outside calendar/verb/card contexts. */
  wordGuard?: boolean;
}

export interface PeopleList {
  /** Kam's spellings: never redacted, never a candidate. */
  keep: string[];
  people: PersonEntry[];
  /** Triaged as not a person: silences the detector, never redacts anything. */
  notPerson?: string[];
}

/** A list the engine refuses. The message names entry ids, never the names. */
export class PeopleListError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PeopleListError";
  }
}

interface RoleForms {
  /** "a tester" */
  indefinite: string;
  /** "the tester" */
  definite: string;
  /** "another tester" */
  another: string;
  /** "tester", after a determiner already in the text */
  bare: string;
  /** "testers" */
  plural: string;
}

interface CompiledEntry {
  id: string;
  kind: PersonKind;
  role: RoleForms;
  slug: string;
  wordGuard: boolean;
  /** An all-caps mention may take an all-caps role only if no handle hides in it (a handle ON, a role "… on call"). */
  upperRoleOk: boolean;
  /** Likewise a SCREAMING_CASE identifier's slug. */
  upperSlugOk: boolean;
}

export interface CompiledPeople {
  readonly entries: readonly CompiledEntry[];
  /** Every name, longest first, case-insensitive. Null when the list has none. */
  readonly namesRe: RegExp | null;
  /** Every handle, longest first, case-sensitive. */
  readonly handlesRe: RegExp | null;
  /** Kam's spellings, case-insensitive: claimed before any name is looked for. */
  readonly keepRe: RegExp | null;
  /** normalised name (lowercase, single spaces) → entry */
  readonly byName: ReadonlyMap<string, CompiledEntry>;
  /** exact handle → entry */
  readonly byHandle: ReadonlyMap<string, CompiledEntry>;
  /** Lowercase keep, names, handles and notPerson: what the detector stays quiet about. */
  readonly quiet: ReadonlySet<string>;
  /** The spellings, for FTS probes and byte-greps: names (as listed) and handles. */
  readonly spellings: readonly { text: string; id: string; handle: boolean }[];
}

// --- compiling ---------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A word boundary that treats `_`, `-`, `.` and `/` as separators: letters and digits are the word. */
const L = String.raw`(?<![\p{L}\p{N}])`;
const R = String.raw`(?![\p{L}\p{N}])`;
const normKey = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

function alternation(spellings: string[], flags: string): RegExp | null {
  if (!spellings.length) return null;
  const sorted = [...new Set(spellings)].sort((a, b) => b.length - a.length || a.localeCompare(b));
  const body = sorted.map((s) => esc(s.trim()).replace(/\s+/g, String.raw`\s+`)).join("|");
  return new RegExp(`${L}(?:${body})${R}`, flags);
}

function pluralWord(w: string): string {
  if (/(?:s|x|z|ch|sh)$/i.test(w)) return `${w}es`;
  if (/[^aeiou]y$/i.test(w)) return `${w.slice(0, -1)}ies`;
  return `${w}s`;
}

/** "a name on a sample invoice" → "names on a sample invoice"; "a GitHub user" → "GitHub users". */
function pluralNoun(noun: string): string {
  const words = noun.split(" ");
  const prep = words.findIndex((w, i) => i > 0 && ["on", "of", "in", "for", "from", "at", "with"].includes(w));
  const head = prep > 0 ? prep - 1 : words.length - 1;
  words[head] = pluralWord(words[head]);
  return words.join(" ");
}

function roleForms(role: string): RoleForms {
  const r = role.trim().replace(/\s+/g, " ");
  const m = /^(a|an|the)\s+(.+)$/i.exec(r);
  const noun = m ? m[2] : r;
  // a role with no article ("someone") is used as it is; "the facilitator" is always definite
  const article = m?.[1].toLowerCase();
  return {
    indefinite: article === "the" ? `the ${noun}` : r,
    definite: m ? `the ${noun}` : r,
    another: `another ${noun}`,
    bare: noun,
    plural: pluralNoun(noun),
  };
}

const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Validate and compile the list. Throws a PeopleListError when:
 *   - an entry is malformed (id, kind, role, slug, spellings)
 *   - a role or slug, in any form the engine emits, contains a listed name or handle — this is
 *     what makes `redactPeople` idempotent and `findPeopleLeaks(redactPeople(s))` empty
 *   - two entries share a spelling (a name case-insensitively, a handle exactly, or a name and a
 *     handle case-insensitively), because a match could then not say whose role it takes
 *   - a `keep` spelling contains a listed name or handle
 */
export function compilePeople(list: PeopleList): CompiledPeople {
  if (!list || !Array.isArray(list.people) || !Array.isArray(list.keep)) {
    throw new PeopleListError("the people list needs `keep` and `people` arrays");
  }
  const entries: CompiledEntry[] = [];
  const byName = new Map<string, CompiledEntry>();
  const byHandle = new Map<string, CompiledEntry>();
  /** Lowercase spelling → owning id, across names and handles, for the overlap check. */
  const owner = new Map<string, string>();
  const names: string[] = [];
  const handles: string[] = [];
  const spellings: { text: string; id: string; handle: boolean }[] = [];
  const ids = new Set<string>();

  for (const [i, p] of list.people.entries()) {
    const at = `people[${i}]${p?.id ? ` (${p.id})` : ""}`;
    if (!p || typeof p.id !== "string" || !/^[\w-]+$/.test(p.id)) throw new PeopleListError(`${at}: needs a name-free \`id\``);
    if (ids.has(p.id)) throw new PeopleListError(`${at}: duplicate id`);
    ids.add(p.id);
    if (!["person", "persona", "public"].includes(p.kind)) throw new PeopleListError(`${at}: kind must be person, persona or public`);
    if (typeof p.role !== "string" || !/^[\p{L}][\p{L}\p{N} '-]*[\p{L}\p{N}]$/u.test(p.role.trim())) {
      throw new PeopleListError(`${at}: role must be words (letters, digits, spaces, hyphens)`);
    }
    if (typeof p.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug)) {
      throw new PeopleListError(`${at}: slug must be lowercase kebab-case`);
    }
    const pn = p.names ?? [];
    const ph = p.handles ?? [];
    if (!Array.isArray(pn) || !Array.isArray(ph) || [...pn, ...ph].some((s) => typeof s !== "string" || !s.trim())) {
      throw new PeopleListError(`${at}: names and handles must be non-empty strings`);
    }
    if (!pn.length && !ph.length) throw new PeopleListError(`${at}: has no names and no handles`);
    const entry: CompiledEntry = {
      id: p.id,
      kind: p.kind,
      role: roleForms(p.role),
      slug: p.slug,
      wordGuard: !!p.wordGuard,
      upperRoleOk: true,
      upperSlugOk: true,
    };
    entries.push(entry);
    for (const [spelling, handle] of [...pn.map((n) => [n, false] as const), ...ph.map((h) => [h, true] as const)]) {
      const key = normKey(spelling);
      const prev = owner.get(key);
      if (prev && prev !== p.id) throw new PeopleListError(`${at}: shares a spelling with ${prev} — entries must not overlap`);
      owner.set(key, p.id);
      if (handle) {
        byHandle.set(spelling.trim(), entry);
        handles.push(spelling.trim());
      } else {
        byName.set(key, entry);
        names.push(spelling.trim());
      }
      spellings.push({ text: spelling.trim(), id: p.id, handle });
    }
  }

  const namesRe = alternation(names, "giu");
  const handlesRe = alternation(handles, "gu");
  const hits = (s: string): string[] => {
    const out: string[] = [];
    for (const re of [namesRe, handlesRe]) {
      if (!re) continue;
      for (const m of s.matchAll(re)) {
        const e = re === namesRe ? byName.get(normKey(m[0])) : byHandle.get(m[0]);
        if (e) out.push(e.id);
      }
    }
    return out;
  };

  // Every string the engine can emit must be free of every spelling, or a second pass would
  // change it again (and the guard would flag the redactor's own output).
  for (const e of entries) {
    const r = e.role;
    const forms: [string, string][] = [
      ["role", r.indefinite],
      ["definite role", r.definite],
      ["'another' role", r.another],
      ["bare role", r.bare],
      ["plural role", r.plural],
      ["slug", e.slug],
    ];
    for (const [what, form] of forms) {
      for (const variant of [form, capFirst(form), form.replace(/-/g, "_")]) {
        const found = hits(variant);
        if (found.length) throw new PeopleListError(`${e.id}: its ${what} contains the listed spelling of ${found[0]} — pick another role or slug`);
      }
    }
    // the all-caps forms are a nicety, not a need: where one would contain a handle (a handle ON
    // and a role "an engineer on call", in capitals), that entry simply never emits it
    e.upperRoleOk = forms.slice(0, 5).every(([, form]) => !hits(form.toUpperCase()).length);
    e.upperSlugOk = !hits(e.slug.toUpperCase()).length && !hits(e.slug.replace(/-/g, "_").toUpperCase()).length;
  }

  const keep: string[] = [];
  for (const [i, k] of list.keep.entries()) {
    if (typeof k !== "string" || !k.trim()) throw new PeopleListError(`keep[${i}] must be a non-empty string`);
    const found = hits(k);
    // a handle is case-sensitive in text, but a keep spelling is claimed case-insensitively, so
    // compare those case-insensitively too: `ks` kept would silently shadow a listed `KS`
    const ci = [...byHandle.keys()].filter((h) => new RegExp(`${L}${esc(h)}${R}`, "iu").test(k)).map((h) => byHandle.get(h)!.id);
    if (found.length || ci.length) throw new PeopleListError(`keep[${i}] collides with the listed spelling of ${[...found, ...ci][0]}`);
    keep.push(k.trim());
  }
  const keepRe = alternation(keep, "giu");

  const quiet = new Set<string>();
  for (const k of keep) quiet.add(normKey(k));
  for (const s of spellings) quiet.add(normKey(s.text));
  for (const n of list.notPerson ?? []) if (typeof n === "string") quiet.add(normKey(n));

  return { entries, namesRe, handlesRe, keepRe, byName, byHandle, quiet, spellings };
}

// --- matching ----------------------------------------------------------------------------------

interface RawMatch {
  start: number;
  end: number;
  value: string;
  entry: CompiledEntry;
  handle: boolean;
}

/** Month names that are also given names: only these get the "in May" / "by June" calendar test. */
const MONTH_NAMES = new Set(["may", "june", "april", "august", "january"]);
const CALENDAR_PREV = new Set(["in", "on", "since", "until", "till", "by", "during", "early", "late", "mid", "end", "from", "through", "of", "this", "next", "last", "before", "after"]);
/** Names that are also modal verbs: a following bare verb makes them the modal. */
const MODAL_NAMES = new Set(["will", "may", "can", "shall", "might", "must"]);
/** A lowercase word after a word-name that makes it the verb or noun, not the person. */
const DECLINE_NEXT = new Set(
  `the a an as it its this that these those them all each every any some my our your his her their me us you we they i he she
  not up down out off done complete completed read unread resolved period`.split(/\s+/)
);
/** A lowercase word after a modal-name that makes it the person: "Ask Will about it", "Will and Grace". */
const PERSON_NEXT = new Set(
  `about and or from at in on with for of by who whose to is was has had will would can could should did does too here there`.split(/\s+/)
);
/** Past forms that end in neither -s nor -ed: "Will said" is the person, "Will run" the modal. */
const IRREGULAR_PAST = new Set(
  `said told wrote took made gave sent got did had was were thought left found went came saw knew ran spoke felt kept brought built
  bought set put read led met paid won lost chose drew drove flew grew held hit hurt let meant rode rang rose shook shut sang sat
  slept stood stole struck swore swam taught tore threw understood woke wore`.split(/\s+/)
);
const CARD_RE = /\b(?:King|Queen|Ace|Joker|Knave)\b|\bof (?:spades|hearts|clubs|diamonds)\b/;

const WORD_AFTER = /^[ \t]+([\p{L}\p{N}][\p{L}\p{N}'’-]*)/u;
const WORD_BEFORE = /([\p{L}\p{N}][\p{L}\p{N}'’-]*)[ \t]+$/u;

/** Is this wordGuard match the person? Only Title-case, and never in a calendar, verb or card context. */
function wordGuardAccepts(s: string, m: RawMatch): boolean {
  const first = m.value.split(/\s+/)[0];
  if (!/^\p{Lu}[\p{Ll}\p{M}'’-]*$/u.test(first) || first.length < 2) return false;
  const lower = first.toLowerCase();
  const next = WORD_AFTER.exec(s.slice(m.end, m.end + 40))?.[1] ?? "";
  const prev = WORD_BEFORE.exec(s.slice(Math.max(0, m.start - 40), m.start))?.[1] ?? "";
  // calendar: "May 2026", "3 May", "May 3rd", and for a month-name "in May", "by June"
  if (/^\d/.test(next) || /\d(?:st|nd|rd|th)?$/i.test(prev)) return false;
  if (MONTH_NAMES.has(lower) && CALENDAR_PREV.has(prev.toLowerCase())) return false;
  // verb or noun: "Mark as done", "Hope this helps", "Bill the client", "Grace period"
  if (next && next === next.toLowerCase() && DECLINE_NEXT.has(next)) return false;
  // modal: "Will run", "May need" — but "Will said", "May wants", "Will's" stay the person
  if (MODAL_NAMES.has(lower) && next && next === next.toLowerCase() && /^\p{L}/u.test(next) && !PERSON_NEXT.has(next)) {
    if (!/(?:s|ed)$/.test(next) && !IRREGULAR_PAST.has(next)) return false;
  }
  // a playing card: "Jack of spades", "King, Queen, Jack"
  const line = s.slice(Math.max(0, m.start - 80), Math.min(s.length, m.end + 80));
  if (CARD_RE.test(line)) return false;
  return true;
}

/** Every listed spelling in `s`, longest first, minus Kam's spellings and the taken spans. */
function rawMatches(s: string, rule: CompiledPeople, taken: readonly (readonly [number, number])[]): RawMatch[] {
  const claimed: [number, number][] = taken.map(([a, b]) => [a, b]);
  if (rule.keepRe) for (const m of s.matchAll(rule.keepRe)) claimed.push([m.index!, m.index! + m[0].length]);
  const found: RawMatch[] = [];
  if (rule.namesRe) {
    for (const m of s.matchAll(rule.namesRe)) {
      const entry = rule.byName.get(normKey(m[0]));
      if (entry) found.push({ start: m.index!, end: m.index! + m[0].length, value: m[0], entry, handle: false });
    }
  }
  if (rule.handlesRe) {
    for (const m of s.matchAll(rule.handlesRe)) {
      const entry = rule.byHandle.get(m[0]);
      if (entry) found.push({ start: m.index!, end: m.index! + m[0].length, value: m[0], entry, handle: true });
    }
  }
  // longest first at the same start, then leftmost; a match never overlaps a claimed span
  found.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const out: RawMatch[] = [];
  for (const m of found) {
    if (claimed.some(([a, b]) => m.start < b && m.end > a)) continue;
    if (!m.handle && m.entry.wordGuard && !wordGuardAccepts(s, m)) continue;
    out.push(m);
    claimed.push([m.start, m.end]);
  }
  return out;
}

// --- grammar -----------------------------------------------------------------------------------

/** Emphasis, list markers, quotes and brackets that may sit between a sentence start and the name. */
const LEAD = String.raw`[ \t]*(?:(?:[-*+>]|\d+[.)]|#{1,6})[ \t]+)*(?:\*\*|__|[*_(\["“'‘])*$`;
const AFTER_BREAK = new RegExp(String.raw`(?:[.!?]["'”’)*_]*\s+|\n|\\n|:\s*"|\|)` + LEAD, "u");
const AT_BOS = new RegExp(`^${LEAD}`, "u");

/** "e.g. Name" is not a new sentence. */
const ABBREVIATION = new RegExp(String.raw`(?<![\p{L}])(?:e\.g|i\.e|etc|vs|cf|approx|incl|esp|viz|ca)\.["'”’)*_]*\s+` + LEAD, "iu");

function atSentenceStart(s: string, start: number): boolean {
  const from = Math.max(0, start - 120);
  const pre = s.slice(from, start);
  if (ABBREVIATION.test(pre)) return false;
  return AFTER_BREAK.test(pre) || (from === 0 && AT_BOS.test(pre));
}

const DETERMINERS = new Set(["the", "a", "an", "this", "that", "our", "your", "their", "his", "her", "my", "its"]);
function afterDeterminer(s: string, start: number): boolean {
  const prev = /([\p{L}]+) $/u.exec(s.slice(Math.max(0, start - 20), start))?.[1];
  return !!prev && DETERMINERS.has(prev.toLowerCase());
}

const IDENT_BEFORE = /[-_./@#\\=~]$/;
const IDENT_AFTER = /^(?:[-_./\\~][\p{L}\p{N}]|@)/u;
const identSep = (s: string, start: number, end: number) => (s[start - 1] === "_" || s[end] === "_" ? "_" : "-");

/**
 * A slash is a path separator next to a lowercase name (`users/<name>/notes`) but a pairing in
 * prose next to a capitalised one ("<Name>/Senior Director", "<Name>/STM"), unless the token
 * around it is plainly a path: another slash, or a file extension.
 */
function slashIsPath(s: string, start: number, end: number): boolean {
  if (!/^\p{Lu}/u.test(s.slice(start, end))) return true;
  const token = identToken(s, start, end);
  return (token.match(/\//g) ?? []).length > 1 || /\.[a-z0-9]{1,5}$/i.test(token);
}

function isIdent(s: string, start: number, end: number): boolean {
  const before = s.slice(Math.max(0, start - 1), start);
  const after = s.slice(end, end + 2);
  if (IDENT_BEFORE.test(before) && (before !== "/" || slashIsPath(s, start, end))) return true;
  if (IDENT_AFTER.test(after) && (after[0] !== "/" || slashIsPath(s, start, end))) return true;
  return s[start - 1] === "`" && s[end] === "`";
}

/** The token around an identifier match, for SCREAMING_CASE detection. */
function identToken(s: string, start: number, end: number): string {
  let a = start;
  let b = end;
  while (a > 0 && /[\p{L}\p{N}_.\-/@]/u.test(s[a - 1])) a--;
  while (b < s.length && /[\p{L}\p{N}_.\-/@]/u.test(s[b])) b++;
  return s.slice(a, b);
}

/** A possessive right after the match: "X's", "X’s", and "Tobias' " for a name ending in s. */
function possessiveAt(s: string, m: RawMatch): string {
  const tail = s.slice(m.end, m.end + 3);
  const full = /^(['’])s(?![\p{L}\p{N}])/u.exec(tail);
  if (full) return full[0];
  if (/s$/i.test(m.value) && /^['’](?=\s)/.test(tail) && !/['‘]$/.test(s.slice(Math.max(0, m.start - 1), m.start))) return tail[0];
  return "";
}

const LIST_SEP = /^(?:\s*,\s*(?:(?:and|&)\s+)?|\s+(?:and|&|\+)\s+|\s*\/\s*|\s*\+\s*)$/;
const COUNT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

export interface PeopleMember {
  start: number;
  end: number;
  /** The listed spelling as it appears. */
  value: string;
  /** The entry id: `p01`. */
  id: string;
}

export interface PeopleEdit {
  start: number;
  /** Past any possessive the replacement absorbed. */
  end: number;
  /** What the span becomes. */
  text: string;
  /** Every listed spelling inside the span (a collapsed list has several). */
  members: PeopleMember[];
  how: "prose" | "ident" | "list";
}

/**
 * Every change stage 4 would make to `s`, in offset order. `taken` are the spans an earlier stage
 * already claimed (an email, a host), which a name is never looked for inside.
 */
export function scanPeople(s: string, rule: CompiledPeople, taken: readonly (readonly [number, number])[] = []): PeopleEdit[] {
  if (!s) return [];
  const matches = rawMatches(s, rule, taken);
  if (!matches.length) return [];

  // 1. group adjacent matches joined only by list separators: "A, B and C", "A + B", "A/B"
  const groups: RawMatch[][] = [];
  for (const m of matches) {
    const g = groups[groups.length - 1];
    const last = g?.[g.length - 1];
    if (last && LIST_SEP.test(s.slice(last.end, m.start)) && !possessiveAt(s, last)) g.push(m);
    else groups.push([m]);
  }

  // 2. which mentions are prose, and which roles more than one person shares in this text
  type Unit = { group: RawMatch[]; ident: boolean };
  const units: Unit[] = groups.map((g) => {
    const first = g[0];
    const last = g[g.length - 1];
    if (g.length > 1) {
      const slashOnly = g.slice(1).every((m, i) => /^\s*\/\s*$/.test(s.slice(g[i].end, m.start)));
      // "a/b/c" inside a path is an identifier; "A/B" in prose is a list
      const ident = slashOnly && (IDENT_BEFORE.test(s.slice(Math.max(0, first.start - 1), first.start)) || IDENT_AFTER.test(s.slice(last.end, last.end + 2)));
      return { group: g, ident };
    }
    return { group: g, ident: isIdent(s, first.start, first.end) };
  });
  const roleIds = new Map<string, string[]>();
  for (const u of units) {
    if (u.ident) continue;
    for (const m of u.group) {
      const ids = roleIds.get(m.entry.role.bare) ?? [];
      if (!ids.includes(m.entry.id)) ids.push(m.entry.id);
      roleIds.set(m.entry.role.bare, ids);
    }
  }
  const seen = new Set<string>();

  const prose = (m: RawMatch): string => {
    const r = m.entry.role;
    const shared = roleIds.get(r.bare)!;
    let text: string;
    if (afterDeterminer(s, m.start)) text = r.bare;
    else if (shared.length > 1) text = shared[0] === m.entry.id ? r.indefinite : r.another;
    else text = seen.has(m.entry.id) ? r.definite : r.indefinite;
    seen.add(m.entry.id);
    return text;
  };

  const edits: PeopleEdit[] = [];
  for (const u of units) {
    const g = u.group;
    const members = g.map((m) => ({ start: m.start, end: m.end, value: m.value, id: m.entry.id }));
    if (u.ident) {
      for (const m of g) {
        const sep = identSep(s, m.start, m.end);
        let slug = m.entry.slug.replace(/-/g, sep);
        if (m.entry.upperSlugOk && /\p{Lu}/u.test(m.value) && !/\p{Ll}/u.test(identToken(s, m.start, m.end))) slug = slug.toUpperCase();
        edits.push({ start: m.start, end: m.end, text: slug, members: [members[g.indexOf(m)]], how: "ident" });
      }
      continue;
    }
    const distinct = new Set(g.map((m) => m.entry.id));
    const roles = new Set(g.map((m) => m.entry.role.bare));
    const last = g[g.length - 1];
    if (g.length > 1 && distinct.size > 1 && roles.size === 1) {
      // "A, B and C" who share a role → "three testers"
      const poss = possessiveAt(s, last);
      const n = distinct.size;
      let text = `${n < COUNT_WORDS.length ? COUNT_WORDS[n] : String(n)} ${g[0].entry.role.plural}`;
      if (afterDeterminer(s, g[0].start)) text = g[0].entry.role.plural;
      if (poss) text += poss[0];
      if (atSentenceStart(s, g[0].start)) text = capFirst(text);
      for (const m of g) seen.add(m.entry.id);
      edits.push({ start: g[0].start, end: last.end + poss.length, text, members, how: "list" });
      continue;
    }
    for (const m of g) {
      const poss = possessiveAt(s, m);
      let text = prose(m);
      if (poss) text += `${poss[0]}s`;
      // an all-caps name (a name printed on an invoice) takes an all-caps role
      if (!m.handle && m.entry.upperRoleOk && m.value.length > 3 && m.value === m.value.toUpperCase() && /\p{Lu}/u.test(m.value)) text = text.toUpperCase();
      else if (atSentenceStart(s, m.start)) text = capFirst(text);
      edits.push({ start: m.start, end: m.end + poss.length, text, members: [members[g.indexOf(m)]], how: "prose" });
    }
  }
  return edits;
}

function apply(s: string, edits: readonly PeopleEdit[]): string {
  let out = "";
  let at = 0;
  for (const e of edits) {
    out += s.slice(at, e.start) + e.text;
    at = e.end;
  }
  return out + s.slice(at);
}

/**
 * Stage 4 alone. Callers normally want `redactText(s, { people })` from src/lib/redact.ts, which
 * runs emails → hosts → IPs first so a name inside an address has already become `[email]`.
 */
export function redactPeople(s: string, rule: CompiledPeople): string {
  if (!s) return s;
  const edits = scanPeople(s, rule);
  return edits.length ? apply(s, edits) : s;
}

export interface PeopleLeak {
  /** The listed spelling, exactly as it appears. */
  value: string;
  offset: number;
  id: string;
  /** What the rule makes of the span it sits in. */
  redacted: string;
  how: PeopleEdit["how"];
}

/** Every listed name or handle still in `s` that the rule would rewrite. */
export function findPeopleLeaks(s: string, rule: CompiledPeople): PeopleLeak[] {
  if (!s) return [];
  return scanPeople(s, rule).flatMap((e) => e.members.map((m) => ({ value: m.value, offset: m.start, id: m.id, redacted: e.text, how: e.how })));
}

/**
 * The listed spellings the wordGuard declined in `s` ("May 2026", "Mark as done"): not
 * redacted and not a leak, but worth showing a reviewer.
 */
export function findDeclined(s: string, rule: CompiledPeople): PeopleMember[] {
  if (!s || !rule.namesRe) return [];
  const accepted = new Set(rawMatches(s, rule, []).map((m) => m.start));
  const out: PeopleMember[] = [];
  for (const m of s.matchAll(rule.namesRe)) {
    const entry = rule.byName.get(normKey(m[0]));
    if (entry?.wordGuard && !accepted.has(m.index!)) out.push({ start: m.index!, end: m.index! + m[0].length, value: m[0], id: entry.id });
  }
  return out;
}

// --- the detector: warn-only ---------------------------------------------------------------------

/** Capitalised words that are sentence furniture, not names. */
const STOP = new Set(
  `the this that these those there then than when where what which who whom whose why how it its we our us you your he she they them their i me my
  a an and or but if so also all any each every no not yes now new old next last first second third final other another some such same both either
  here just only very more most less least many much few one two three four five six seven eight nine ten
  add added fix fixed update updated remove removed use used using make made build built run ran test tested set get got let see keep kept
  move moved rename renamed create created delete deleted write wrote read check checked verify verified
  session sessions summary decision decisions changes change notes note status done todo phase step steps plan plans project projects data
  user users admin server client app page pages api file files issue issues bug bugs feature features task tasks work today
  monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december
  after before during while since until because though although however therefore instead otherwise meanwhile
  per via with without within from into onto upon about above below under over between across through
  please thanks thank okay ok hi hello dear regards cheers best would could should might must shall can will may`.split(/\s+/)
);
/** All-caps tokens that are acronyms, not people's initials. */
const ACRONYMS = new Set(
  `API UI UX PR CI CD DB LLM AI ML JS TS CSS SQL URL URI ID IDS OK QA VM OS IP DNS SSH TLS SSL HTTP GPU CPU RAM SSD JWT CLI SDK MCP RAG KG IT HR UK
  US EU AWS GCP MVP POC ETA TBD FAQ PDF CSV JSON YAML XML HTML NPM RRF BM FTS WAL MB GB KB TB UTC BST GMT SSO AD MS ORM CMS CRM ERP SLA KPI OKR ROI
  SEO CTA CDN DOM SPA SSR SSG PWA RSC TSX JSX SVG PNG JPG GIF TTS STT ASR VAD NLP OCR GPT RL SFT DPO MLX VPN LAN WAN TCP UDP IDE VS USB LTS EOL RC
  GA AM PM NB PS FYI EOD WIP TODO CEO CIO CPO CTO COO CFO DBA PMO VP GM MD BA SME PO SM GET PUT POST SET ONE OR IBM THE AND FOR NOT BUT ALL ANY NEW
  CSP DM PIL`.split(/\s+/)
);

const NAME = String.raw`\p{Lu}[\p{Ll}\p{M}]+(?:[-'’]?\p{Lu}[\p{Ll}\p{M}]+)?`;
const FULL = `${NAME}(?:[ \\t]+${NAME})?`;
const ci = (w: string) => w.replace(/^([a-z])/, (_, c: string) => `[${c}${c.toUpperCase()}]`);
const alt = (ws: string[]) => ws.map((w) => ci(w).replace(/ /g, String.raw`\s+`)).join("|");
const CTX_BEFORE = alt([
  "with", "asked", "per", "by", "sent to", "thanks to", "thank", "thanked", "told", "emailed", "messaged", "pinged", "cc", "met",
  "meeting with", "call with", "according to", "handed to", "assigned to", "reviewed by", "approved by", "owned by", "led by",
  "invited", "introduced", "paired with", "spoke to", "spoke with", "talked to", "heard from",
]);
const CTX_AFTER = [
  "said", "says", "approved", "to review", "suggested", "asked", "wants", "wanted", "mentioned", "confirmed", "noted", "reported",
  "requested", "agreed", "proposed", "recommended", "raised", "flagged", "shared", "reviewed", "explained", "thinks", "thought", "feels",
  "prefers", "pointed out", "replied", "responded", "decided", "joined", "signed off", "complained", "noticed", "spotted",
].join("|").replace(/ /g, String.raw`\s+`);
const CONTEXT_NET: RegExp[] = [
  new RegExp(String.raw`(?<![\p{L}\p{N}_.])(${FULL})['’]s(?![\p{L}])`, "gu"),
  new RegExp(String.raw`(?<![\p{L}])(?:${CTX_BEFORE})\s+(${FULL})(?![\p{L}\p{N}.(_-])`, "gu"),
  new RegExp(String.raw`(?<![\p{L}\p{N}_.])(${FULL})\s+(?:${CTX_AFTER})(?![\p{L}])`, "gu"),
  new RegExp(String.raw`^[ \t>*+\-]*(?:\*\*|__)?(${FULL})(?:\*\*|__)?[ \t]*:[ \t]+\S`, "gmu"),
  new RegExp(String.raw`(?<![\p{L}])(${FULL})\s+(?:and|&)\s+I(?![\p{L}])`, "gu"),
  new RegExp(String.raw`(?<![\p{L}])(?:Mr\.?|Mrs\.?|Ms\.?|Dr\.?|Prof\.?)\s+(${FULL})`, "gu"),
];
const HANDLE = "[A-Z]{2,3}";
/**
 * Handles next to a person verb or preposition, or @-mentioned. Not the bare possessive: "PRD's",
 * "NGC's" and "QBR's" are how documents talk about acronyms (people-survey.ts found the same).
 */
const HANDLE_NET: RegExp[] = [
  new RegExp(String.raw`(?<![\w.])(${HANDLE})\s+(?:${CTX_AFTER})(?![\w])`, "g"),
  new RegExp(String.raw`(?<![\p{L}])(?:with|asked|thanks to|told|emailed|messaged|pinged|cc|met|reviewed by|approved by)\s+(${HANDLE})(?=\s*(?:[,.;:!?)\]]|$))`, "gu"),
  new RegExp(String.raw`(?<![\w.@/])@(${HANDLE})(?![\w(/-])`, "g"),
];
const TITLE_WORD = new RegExp(String.raw`(?<![\p{L}\p{N}_.@/-])(\p{Lu}[\p{Ll}\p{M}]{1,})(?![\p{L}\p{N}_(/-])`, "gu");
/** A word shaped like a name: Title-case, optionally one apostrophe or Mc/Mac/O' inner capital. */
const NAME_WORD = /^(?:Mc|Mac|O['’])?\p{Lu}[\p{Ll}\p{M}]+(?:['’]\p{Lu}[\p{Ll}\p{M}]+)?$/u;
const HYPHEN_NAME = /^\p{Lu}[\p{Ll}\p{M}]+-\p{Lu}[\p{Ll}\p{M}]+$/u;

export interface PersonCandidate {
  /** The name-shaped token, as it appears. */
  value: string;
  offset: number;
  /** A stable grouping key: the lowercase name, or `h:<handle>` for an all-caps handle. */
  key: string;
  nets: ("context" | "handle" | "dictionary")[];
}

/**
 * Cheap, deterministic, warn-only: name-shaped tokens that are in none of the lists. Two nets —
 * the context patterns people-survey.ts's net 1/3 use ("X's", "with X", "X said", "Speaker: X",
 * all-caps handles next to person verbs) and, when `dict` is given, the given-name dictionary for
 * a capitalised word mid-sentence — minus `keep`, the listed spellings and `notPerson`.
 * `scripts/redact.ts` counts the distinct keys as `people_unclassified`.
 */
export function findPersonCandidates(s: string, rule: CompiledPeople, dict?: ReadonlySet<string>): PersonCandidate[] {
  if (!s) return [];
  const claimed = [...rawMatches(s, rule, []), ...findDeclined(s, rule)].map((m) => [m.start, m.end] as const);
  const covered = (a: number, b: number) => claimed.some(([x, y]) => a < y && b > x);
  const quietWord = (w: string) => rule.quiet.has(w.toLowerCase()) || STOP.has(w.toLowerCase());
  const inDict = (w: string) => !!dict?.has(w.toLowerCase());
  const byStart = new Map<string, PersonCandidate>();
  const push = (value: string, offset: number, key: string, net: PersonCandidate["nets"][number]) => {
    if (covered(offset, offset + value.length)) return;
    const id = `${offset}:${key}`;
    const c = byStart.get(id);
    if (c) {
      if (!c.nets.includes(net)) c.nets.push(net);
    } else byStart.set(id, { value, offset, key, nets: [net] });
  };

  /**
   * A context-net hit survives only if it still looks like a person once the furniture is gone:
   * sentence words and listed/kept/notPerson words trimmed from both ends, every word name-shaped
   * (no CamelCase product, no hyphenated compound the dictionary doesn't know), and — unless the
   * dictionary knows a word of it — neither a speaker label ("Goal:", "Verdict:") nor the first
   * word of a sentence ("Explicitly noted", "Staleness decided").
   */
  const contextHit = (raw: string, at: number, speaker: boolean) => {
    let words = raw.replace(/\s+/g, " ").trim().split(" ");
    let offset = at;
    const furniture = (w: string) => STOP.has(w.toLowerCase());
    while (words.length && furniture(words[0])) {
      offset += words[0].length + 1;
      words = words.slice(1);
    }
    while (words.length && furniture(words[words.length - 1])) words = words.slice(0, -1);
    // a phrase holding a known word is that thing, not a new person: "Command Centre's" is a
    // product when Command is notPerson, "Needs Kam's" is about Kam
    if (!words.length || words.some((w) => rule.quiet.has(w.toLowerCase()))) return;
    const shaped = words.every((w) => NAME_WORD.test(w) || (HYPHEN_NAME.test(w) && w.split("-").every(inDict)));
    if (!shaped) return;
    const value = words.join(" ");
    if (rule.quiet.has(normKey(value))) return;
    const known = words.some(inDict);
    if (!known && (speaker || atSentenceStart(s, offset))) return;
    push(value, offset, normKey(value), "context");
  };
  CONTEXT_NET.forEach((re, i) => {
    for (const m of s.matchAll(re)) contextHit(m[1], m.index! + m[0].indexOf(m[1]), i === 3);
  });
  for (const re of HANDLE_NET) {
    for (const m of s.matchAll(re)) {
      if (ACRONYMS.has(m[1]) || rule.quiet.has(m[1].toLowerCase())) continue;
      push(m[1], m.index! + m[0].indexOf(m[1]), `h:${m[1]}`, "handle");
    }
  }
  if (dict) {
    for (const m of s.matchAll(TITLE_WORD)) {
      if (!inDict(m[1]) || quietWord(m[1]) || atSentenceStart(s, m.index!)) continue;
      push(m[1], m.index!, normKey(m[1]), "dictionary");
    }
  }
  return [...byStart.values()].sort((a, b) => a.offset - b.offset);
}
