/**
 * The one place a script gets the full, four-stage redaction rule (emails → hosts → IPs → people).
 * It loads the people list once — `config/redact-people.local.json`, gitignored and local to this
 * laptop — plus the given-name dictionary the candidate detector uses, and exports the rule bound
 * to them. Every write seam goes through here (.planning/name-redaction/PLAN.md §2), so no seam can
 * forget the people stage, and a missing list is a loud error rather than a silent no-op.
 *
 * Loading is lazy: importing this module never touches the disk. Every writer calls
 * `peopleRuleOrExit()` first, so a missing list stops it before it reads or writes anything.
 *
 * Never import this from `src/`: the container never writes data, so it never needs the list.
 */
import fs from "fs";
import path from "path";
import { findLeaks, redactText, type Leak, type RedactOptions } from "../../src/lib/redact";
import {
  compilePeople,
  findPersonCandidates,
  type CompiledPeople,
  type PeopleList,
  type PersonCandidate,
} from "../../src/lib/redact-people";

const ROOT = path.resolve(__dirname, "..", "..");
/** The approved list. Gitignored: a committed list would itself publish the names. */
export const PEOPLE_LIST_PATH = path.join(ROOT, "config", "redact-people.local.json");
/** US SSA given names (public domain), gitignored: fetched by `npm run people:survey -- --fetch-dict`. */
export const GIVEN_NAMES_PATH = path.join(ROOT, "data", "given-names.txt");

const rel = (p: string) => path.relative(process.cwd(), p) || p;

/** The list is missing. The message says what the file is and how to get it back. */
export class PeopleListMissingError extends Error {
  constructor(file: string) {
    super(
      [
        `${rel(file)} is missing — the approved people list that name redaction needs.`,
        "It is gitignored and local to this laptop by design (a committed list would publish the names),",
        "so git cannot restore it. Restore it from a backup of this machine, or rebuild it:",
        "  npm run people:survey -- --no-llm   (writes data/people-survey/redact-people.draft.json,",
        "  applying the gate-1 rulings in data/people-survey/triage.json), then have it approved and",
        `  copy it to ${rel(file)}. See .planning/name-redaction/PLAN.md §2.`,
        "Nothing was redacted or written.",
      ].join("\n")
    );
    this.name = "PeopleListMissingError";
  }
}

let rule: CompiledPeople | undefined;
let dict: Set<string> | null | undefined;

/** The compiled people rule. Throws PeopleListMissingError, or the engine's PeopleListError. */
export function peopleRule(): CompiledPeople {
  if (rule) return rule;
  if (!fs.existsSync(PEOPLE_LIST_PATH)) throw new PeopleListMissingError(PEOPLE_LIST_PATH);
  let list: PeopleList;
  try {
    list = JSON.parse(fs.readFileSync(PEOPLE_LIST_PATH, "utf8")) as PeopleList;
  } catch (e) {
    throw new Error(`${rel(PEOPLE_LIST_PATH)} is not valid JSON: ${(e as Error).message}`);
  }
  rule = compilePeople(list);
  return rule;
}

/**
 * A writer's first line: the compiled rule, or — when the list is missing or refused — its message
 * on stderr and exit 1, before anything is read or written. A stack trace would bury the lines that
 * say how to restore the file.
 */
export function peopleRuleOrExit(): CompiledPeople {
  try {
    return peopleRule();
  } catch (e) {
    console.error(`✗ ${(e as Error).message}`);
    process.exit(1);
  }
}

/**
 * The given-name dictionary, or undefined when the file is missing. A missing dictionary is not
 * an error — the detector is warn-only — but it is never silent: one warning, once per process.
 */
export function givenNames(): ReadonlySet<string> | undefined {
  if (dict !== undefined) return dict ?? undefined;
  if (!fs.existsSync(GIVEN_NAMES_PATH)) {
    console.warn(
      `[redactor] ${rel(GIVEN_NAMES_PATH)} is missing — the candidate detector's dictionary net is OFF ` +
        "(context patterns only). Fetch it with: npm run people:survey -- --fetch-dict --no-llm"
    );
    dict = null;
    return undefined;
  }
  dict = new Set(
    fs
      .readFileSync(GIVEN_NAMES_PATH, "utf8")
      .split("\n")
      .map((l) => l.trim().toLowerCase())
      .filter((l) => l && !l.startsWith("#"))
  );
  return dict;
}

/** The full rule: `redactText` with the people stage bound. */
export function redact(s: string, opts: Omit<RedactOptions, "people"> = {}): string {
  return redactText(s, { ...opts, people: peopleRule() });
}

/** Every hostname, email, IP and listed-person leak in `s` (`person:<id>` rules for people). */
export function leaks(s: string, opts: Omit<RedactOptions, "people"> = {}): Leak[] {
  return findLeaks(s, { ...opts, people: peopleRule() });
}

/** Name-shaped tokens in none of the lists: warn-only. Uses the dictionary when it is present. */
export function candidates(s: string): PersonCandidate[] {
  return findPersonCandidates(s, peopleRule(), givenNames());
}
