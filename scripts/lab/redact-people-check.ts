/**
 * The unit test for src/lib/redact-people.ts and stage 4 of src/lib/redact.ts
 * (`npm run lab:redact-people`): what the people rule rewrites, what it must leave alone, the
 * grammar of what it writes, what `compilePeople` refuses, and the properties the guard depends on
 * (idempotence, and `findLeaks(redactText(s)) === []`). Pure, offline, no DB — and **every name
 * here is made up**. The real list is gitignored and never appears in a committed file.
 *
 * Usage: npm run lab:redact-people [-- "a sentence to try"]   (prints what the lab rule makes of it)
 */
import { findLeaks, redactText } from "../../src/lib/redact";
import {
  compilePeople,
  findPeopleLeaks,
  findPersonCandidates,
  redactPeople,
  PeopleListError,
  type PeopleList,
} from "../../src/lib/redact-people";

type Case = { label: string; ok: boolean; detail: string };
const cases: Case[] = [];
/** Every input the file feeds the rule, re-checked for idempotence at the end. */
const corpus: string[] = [];

// --- a fictional list ---------------------------------------------------------------------------
const LIST: PeopleList = {
  keep: ["Kam", "Kam Star", "kamstar", "kstar", "ks"],
  people: [
    { id: "f01", kind: "person", names: ["Zelda Quimby", "Zelda"], handles: ["zquimby"], role: "a facilitator", slug: "facilitator" },
    { id: "f02", kind: "person", names: ["Bartholomew"], handles: ["BQ"], role: "a reviewer", slug: "reviewer" },
    { id: "f03", kind: "person", names: ["Fenella"], role: "a tester", slug: "tester" },
    { id: "f04", kind: "person", names: ["Ottoline"], role: "a tester", slug: "tester" },
    // a two-letter handle that is also a Tailwind breakpoint: handles are case-sensitive
    { id: "f05", kind: "person", names: [], handles: ["XL"], role: "a commercial lead", slug: "commercial-lead" },
    // the word-names: matched only capitalised, never in a calendar, verb or noun context
    { id: "f06", kind: "person", names: ["Will"], role: "a designer", slug: "designer", wordGuard: true },
    { id: "f07", kind: "person", names: ["Mark"], role: "an analyst", slug: "analyst", wordGuard: true },
    { id: "f08", kind: "person", names: ["May"], role: "a sponsor", slug: "sponsor", wordGuard: true },
    { id: "f09", kind: "person", names: ["Grace"], role: "an engineer", slug: "engineer", wordGuard: true },
    { id: "f10", kind: "person", names: ["Hope"], role: "a product owner", slug: "product-owner", wordGuard: true },
    { id: "f11", kind: "person", names: ["Bill"], role: "an accountant", slug: "accountant", wordGuard: true },
    { id: "f12", kind: "persona", names: ["Tobias"], role: "a player character", slug: "player-character" },
    { id: "f13", kind: "person", names: ["Ignatius Plume"], role: "a name on a sample invoice", slug: "sample-name" },
    { id: "f14", kind: "person", names: ["Ottilie Vane"], role: "a name on a sample invoice", slug: "sample-name" },
    // f16's role in capitals would hold f15's handle ON, so f16 never emits an all-caps role
    { id: "f15", kind: "person", names: ["Philippa"], handles: ["ON"], role: "a buyer", slug: "buyer" },
    { id: "f16", kind: "person", names: ["Hortensia"], role: "an engineer on call", slug: "on-call" },
  ],
  notPerson: ["Wanda", "Parakeet"],
};
const people = compilePeople(LIST);

/** `s` becomes exactly `want` under the full four-stage rule. */
function red(s: string, want: string) {
  corpus.push(s);
  const got = redactText(s, { people });
  cases.push({ label: `${JSON.stringify(s)} → ${JSON.stringify(want)}`, ok: got === want, detail: got });
}

/** `s` is left exactly as it is. */
function keep(s: string) {
  corpus.push(s);
  const got = redactText(s, { people });
  cases.push({ label: `untouched: ${JSON.stringify(s)}`, ok: got === s, detail: got });
}

function check(label: string, ok: boolean, detail: string) {
  cases.push({ label, ok, detail });
}

/** `compilePeople` refuses `list` with a message matching `want` — and never prints a name. */
function refuses(label: string, list: PeopleList, want: RegExp, secret: string) {
  try {
    compilePeople(list);
    check(`refused: ${label}`, false, "compiled without complaint");
  } catch (e) {
    const msg = (e as Error).message;
    check(`refused: ${label}`, e instanceof PeopleListError && want.test(msg) && !msg.includes(secret), msg);
  }
}

// --- prose: roles, articles, possessives, sentence starts ----------------------------------------
red("Zelda approved the plan.", "A facilitator approved the plan.");
red("The plan was approved by Zelda.", "The plan was approved by a facilitator.");
red("We read Zelda's notes.", "We read a facilitator's notes.");
red("We read Zelda’s notes.", "We read a facilitator’s notes."); // the source's own apostrophe
red("Tobias' notes are long.", "A player character's notes are long."); // a name ending in s
red("Done. Zelda approved it.", "Done. A facilitator approved it.");
red("- Zelda approved the deck", "- A facilitator approved the deck");
red("| Zelda | owner |", "| A facilitator | owner |");
red("**Zelda** signed off", "**A facilitator** signed off");
red("the Zelda review", "the facilitator review"); // after a determiner: the bare noun
red("click a user (e.g. Zelda Quimby) and check", "click a user (e.g. a facilitator) and check"); // an abbreviation is not a sentence end
red("reviewers (Zelda/STM, Bartholomew/Senior Director)", "reviewers (a facilitator/STM, a reviewer/Senior Director)"); // a capitalised pairing is prose
// full name before first name, then a later mention is definite
red("Zelda Quimby joined. Later Zelda left.", "A facilitator joined. Later the facilitator left.");
red("ZELDA QUIMBY, INVOICE 42", "A FACILITATOR, INVOICE 42"); // all-caps stays all-caps
red("zelda was cc'd", "A facilitator was cc'd"); // names are case-insensitive
red("HORTENSIA, INVOICE 7", "An engineer on call, INVOICE 7"); // its all-caps role would hold the handle ON
red("ON signed. On time.", "A buyer signed. On time."); // the handle is case-sensitive; the word is not it

// --- name lists and shared roles ------------------------------------------------------------------
red("Fenella and Ottoline tested it.", "Two testers tested it.");
red("Fenella + Ottoline's feedback", "Two testers' feedback");
red("Fenella, Ottoline and Bartholomew met.", "A tester, another tester and a reviewer met.");
red("Fenella said yes. Ottoline agreed. Fenella left.", "A tester said yes. Another tester agreed. A tester left."); // never "the tester" when two share it
red("Ignatius Plume and Ottilie Vane", "Two names on a sample invoice");
red("Kam and Zelda paired on it", "Kam and a facilitator paired on it");
red("Kam, Fenella, Ottoline", "Kam, two testers");

// --- identifiers, paths, @handles, JSON -----------------------------------------------------------
red("see notes/zelda-notes.md", "see notes/facilitator-notes.md");
red("zelda_notes.py", "facilitator_notes.py");
red("ZELDA_TOKEN=abc", "FACILITATOR_TOKEN=abc");
red("ping @zelda or @zquimby", "ping @facilitator or @facilitator");
red("the user `zelda` can log in", "the user `facilitator` can log in");
red("supportingCast.tobias", "supportingCast.player-character");
red("wikirag-bartholomew key", "wikirag-reviewer key");
red("kamstar/zelda-notes", "kamstar/facilitator-notes");
red("users/zelda/notes", "users/facilitator/notes"); // a lowercase slash neighbour is a path
red("docs/Zelda/plan.md", "docs/facilitator/plan.md"); // capitalised, but plainly a path
const changesJson = JSON.stringify([{ path: "docs/zelda-notes.md", description: "Zelda's review; Fenella + Ottoline tested" }]);
const changesOut = redactText(changesJson, { people });
corpus.push(changesJson);
let parsed: { path: string; description: string }[] | null = null;
try {
  parsed = JSON.parse(changesOut);
} catch {
  /* reported below */
}
check(
  "sessions.changes stays valid JSON and is rewritten inside the strings",
  parsed?.[0]?.path === "docs/facilitator-notes.md" && parsed?.[0]?.description === "A facilitator's review; two testers tested",
  changesOut
);

// --- handles are case-sensitive: the Tailwind breakpoint and the prose word stay -----------------
red("XL said yes", "A commercial lead said yes");
red("XL's call", "A commercial lead's call");
keep("class `xl:grid-cols-2` on the card");
keep("the xl size ships next");
keep("export to XLS or XLSX");
red("BQ and XL", "A reviewer and a commercial lead");

// --- word-names: Will, Mark, May, Grace, Hope, Bill ----------------------------------------------
keep("May 2026 was busy");
keep("on 3 May we shipped");
keep("in May we shipped");
keep("It may rain");
red("May approved the budget", "A sponsor approved the budget");
keep("Will run the migration tonight");
keep("we will run it");
red("Will said no", "A designer said no");
red("Ask Will about it", "Ask a designer about it");
red("Will's notes", "A designer's notes");
keep("Mark as done");
keep("Mark it resolved");
keep("mark the task");
red("ask Mark about the numbers", "ask an analyst about the numbers");
keep("Grace period ends Friday");
keep("a grace period");
red("thanks to Grace for the fix", "thanks to an engineer for the fix");
keep("Hope this helps");
keep("Hope that works");
red("Hope reviewed the backlog", "A product owner reviewed the backlog");
keep("Bill the client monthly");
keep("the bill is due");
red("Bill approved the invoice", "An accountant approved the invoice");
keep("WILL_TIMEOUT=30"); // not capitalised: a constant, not a person

// a wordGuard name can also carry its lowercase spelling as a handle: a username or a code
// identifier. The handle is case-sensitive and not word-guarded, which is the point — and the
// cost, so only a spelling the corpus uses as an identifier gets one.
const rook = compilePeople({
  keep: [],
  people: [{ id: "g1", kind: "persona", names: ["Rook"], handles: ["rook"], role: "a player character", slug: "player-character", wordGuard: true }],
});
for (const [s, want] of [
  ["the user `rook` can log in", "the user `player-character` can log in"],
  ["listed supportingCast.rook by name", "listed supportingCast.player-character by name"],
  ["Rook said yes", "A player character said yes"],
  ["Rook the pawn", "Rook the pawn"], // the capitalised name is still word-guarded
] as const) {
  corpus.push(s);
  const got = redactText(s, { people: rook });
  check(`${JSON.stringify(s)} → ${JSON.stringify(want)} (wordGuard + lowercase handle)`, got === want, got);
}

// --- Kam, every spelling --------------------------------------------------------------------------
for (const s of ["Kam approved it", "Kam's plan", "Kam Star", "the kamstar repo", "the kstar repo", "ssh ks@evo", "KAM"]) keep(s);

// --- emails before people -------------------------------------------------------------------------
red("mail zelda@kapa.group today", "mail [email] today"); // stage 1 took the address; no "facilitator@…"
red("zelda.quimby@corp-it.net and Zelda", "[email] and a facilitator");
keep("zelda.quimby@example.com"); // an exempt fixture address stays whole — stage 1 claims it first

// --- leaks and the guard --------------------------------------------------------------------------
const leaky = "Zelda and Bartholomew met XL at kampoc.gsq.internal";
corpus.push(leaky);
check(
  "findLeaks names the rule that should have caught each one",
  findLeaks(leaky, { people }).map((l) => l.rule).join(",") === "person:f01,person:f02,person:f05,alias:kampoc.gsq.internal",
  findLeaks(leaky, { people }).map((l) => `${l.rule}@${l.offset}`).join(" ")
);
check(
  "a collapsed list reports one leak per person",
  findLeaks("Fenella and Ottoline", { people }).map((l) => l.rule).join(",") === "person:f03,person:f04",
  findLeaks("Fenella and Ottoline", { people }).map((l) => l.rule).join(",")
);
check("without `people`, findLeaks is hostname-only", findLeaks(leaky).map((l) => l.rule).join(",") === "alias:kampoc.gsq.internal", findLeaks(leaky).map((l) => l.rule).join(","));
check("without `people`, redactText leaves names alone", redactText("Zelda's notes, Fenella + Ottoline") === "Zelda's notes, Fenella + Ottoline", redactText("Zelda's notes"));
check(
  "findPeopleLeaks agrees with findLeaks' person rules",
  findPeopleLeaks(leaky, people).map((l) => `person:${l.id}`).join(",") ===
    findLeaks(leaky, { people }).filter((l) => l.rule.startsWith("person:")).map((l) => l.rule).join(","),
  findPeopleLeaks(leaky, people).map((l) => l.id).join(",")
);
check("redactPeople alone is stage 4 only", redactPeople("Zelda at zelda@kapa.group", people) === "A facilitator at facilitator@kapa.group", redactPeople("Zelda at zelda@kapa.group", people));

// --- the detector: warn-only ----------------------------------------------------------------------
const dict = new Set(["orsolya", "wanda", "zelda"]);
const cands = findPersonCandidates("We met Orsolya today. Orsolya's plan beat Wanda's. Kam's too. Zelda said yes.", people, dict);
check(
  "the detector flags an unlisted name and stays quiet about keep, notPerson and the list",
  cands.map((c) => c.key).join(",") === "orsolya,orsolya",
  cands.map((c) => `${c.key}[${c.nets.join("+")}]`).join(" ")
);
check(
  "the dictionary net needs the dictionary",
  findPersonCandidates("The call ran long and Orsolya arrived late.", people).length === 0 &&
    findPersonCandidates("The call ran long and Orsolya arrived late.", people, dict).length === 1,
  JSON.stringify(findPersonCandidates("The call ran long and Orsolya arrived late.", people, dict))
);
check(
  "an all-caps handle next to a person verb is a candidate; an acronym or a bare possessive is not",
  findPersonCandidates("QZ said the API was fine; QZ's call. The PRD's scope and API said nothing.", people).map((c) => c.key).join(",") === "h:QZ",
  findPersonCandidates("QZ said the API was fine; QZ's call. The PRD's scope and API said nothing.", people).map((c) => c.key).join(",")
);
for (const s of [
  "Goal: ship the deck by Friday.", // a label, not a speaker
  "Explicitly noted that the CLI stays.", // a sentence's first word
  "The boot used Flash-Next's recipe.", // a hyphenated product
  "Migrated TransMeet's capture to tabCapture.", // CamelCase product
  "Needs Kam's go-ahead first.", // Kam is kept
  "Wanda said the model was warm.", // notPerson
]) {
  const got = findPersonCandidates(s, people, dict);
  check(`not a candidate: ${JSON.stringify(s)}`, got.length === 0, got.map((c) => c.key).join(",") || "(none)");
}

// --- compilePeople refuses ------------------------------------------------------------------------
const base = (extra: Partial<PeopleList>): PeopleList => ({ keep: ["Kam"], people: [], ...extra });
refuses(
  "a role containing a listed name",
  base({ people: [{ id: "x1", kind: "person", names: ["Quentin"], role: "Quentin's deputy", slug: "deputy" }] }),
  /x1: its role contains the listed spelling of x1/,
  "Quentin"
);
refuses(
  "a role containing another entry's name",
  base({
    people: [
      { id: "x1", kind: "person", names: ["Quentin"], role: "a reviewer", slug: "reviewer" },
      { id: "x2", kind: "person", names: ["Rosalind"], role: "a quentin fan", slug: "fan" },
    ],
  }),
  /x2: its role contains the listed spelling of x1/,
  "Quentin"
);
refuses(
  "a slug containing a listed name",
  base({ people: [{ id: "x1", kind: "person", names: ["Quentin"], role: "a reviewer", slug: "quentin-deputy" }] }),
  /x1: its slug contains/,
  "Quentin"
);
refuses(
  "a role containing a handle",
  base({ people: [{ id: "x1", kind: "person", names: [], handles: ["QA"], role: "a QA lead", slug: "qa-lead" }] }),
  /x1: its role contains/,
  "QA lead"
);
refuses(
  "two entries sharing a name (an overlap)",
  base({
    people: [
      { id: "x1", kind: "person", names: ["Quentin"], role: "a reviewer", slug: "reviewer" },
      { id: "x2", kind: "persona", names: ["quentin"], role: "a persona", slug: "persona" },
    ],
  }),
  /people\[1\] \(x2\): shares a spelling with x1/,
  "uentin"
);
refuses(
  "a name in one entry that is a handle in another (an overlap)",
  base({
    people: [
      { id: "x1", kind: "person", names: ["Quentin"], role: "a reviewer", slug: "reviewer" },
      { id: "x2", kind: "person", names: [], handles: ["quentin"], role: "a user", slug: "user" },
    ],
  }),
  /shares a spelling with x1/,
  "uentin"
);
refuses(
  "a keep spelling that contains a listed name",
  { keep: ["Kam", "Kam Star"], people: [{ id: "x1", kind: "person", names: ["Star"], role: "a reviewer", slug: "reviewer" }] },
  /keep\[1\] collides with the listed spelling of x1/,
  "Star"
);
refuses(
  "a keep spelling that equals a handle in another case",
  { keep: ["ks"], people: [{ id: "x1", kind: "person", names: [], handles: ["KS"], role: "a reviewer", slug: "reviewer" }] },
  /keep\[0\] collides/,
  "KS"
);
refuses("a malformed slug", base({ people: [{ id: "x1", kind: "person", names: ["Quentin"], role: "a reviewer", slug: "Re viewer" }] }), /slug must be/, "Quentin");
refuses("an entry with no spellings", base({ people: [{ id: "x1", kind: "person", names: [], role: "a reviewer", slug: "reviewer" }] }), /no names and no handles/, "Quentin");
refuses(
  "a duplicate id",
  base({
    people: [
      { id: "x1", kind: "person", names: ["Quentin"], role: "a reviewer", slug: "reviewer" },
      { id: "x1", kind: "person", names: ["Rosalind"], role: "a user", slug: "user" },
    ],
  }),
  /duplicate id/,
  "Quentin"
);
check("the fictional list itself compiles", people.entries.length === LIST.people.length, `${people.entries.length} entries`);

// --- the properties the guard rests on ------------------------------------------------------------
let notIdempotent = 0;
let notClean = 0;
const bad: string[] = [];
for (const s of corpus) {
  const once = redactText(s, { people });
  if (redactText(once, { people }) !== once) {
    notIdempotent++;
    bad.push(once);
  }
  if (findLeaks(once, { people }).length) {
    notClean++;
    bad.push(once);
  }
}
check(`idempotence over all ${corpus.length} case inputs`, notIdempotent === 0, `${notIdempotent} differ on a second pass ${bad.slice(0, 2).join(" | ")}`);
check(`findLeaks(redactText(s)) is empty over all ${corpus.length} case inputs`, notClean === 0, `${notClean} still leak ${bad.slice(0, 2).join(" | ")}`);

// --- report ---------------------------------------------------------------------------------------
const extra = process.argv.slice(2);
if (extra.length) {
  const s = extra.join(" ");
  console.log(`redactText  → ${redactText(s, { people })}`);
  console.log(`findLeaks   → ${findLeaks(s, { people }).map((l) => `${l.rule}@${l.offset}`).join(", ") || "(none)"}`);
  console.log(`candidates  → ${findPersonCandidates(s, people, dict).map((c) => c.key).join(", ") || "(none)"}\n`);
}
let failed = 0;
for (const c of cases) {
  if (!c.ok) failed++;
  console.log(`${c.ok ? "✓" : "✗"} ${c.label.padEnd(78)} ${c.detail}`);
}
console.log(`\n${cases.length - failed}/${cases.length} passed`);
if (failed) process.exit(1);
