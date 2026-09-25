# Session: Name redaction S1: the people survey and gate 1

**Date:** 2026-09-25
**Branch:** main
**Roadmap:** `.planning/name-redaction`

## Summary

This session ran Session 1 of the name-redaction roadmap: a discovery survey of every personal name Star can reach, and Kam's gate-1 rulings on it. `scripts/people-survey.ts` (`npm run people:survey`) runs five independent nets over every surface:

- **context:** patterns such as "X's", "with/asked/per X", "X said/approved", "@x", speaker lines, name lists and "X and I"
- **accounts:** speaker labels, usernames, email local-parts, ssh users, git authors and trailers, branches
- **handles:** 2–3-letter all-caps tokens next to strong person verbs
- **dict:** the US SSA given-name dictionary, 7,174 names
- **llm:** Wanda's `qwen3.8-27b` over every session, project, markdown blob in git history and commit message: 2,051 documents, 0 failures, cached in `llm-cache.jsonl`

The surfaces are:

- every string column of star.db, found by schema walk
- the on-disk session sources
- `knowledge/`, `help_content/` and `config/` as committed
- every tracked file, and every blob, path and commit message in history, unreachable objects included

The run produced 2,383 candidates. Tightening the nets against the first report removed the property-path, `user: string` and acronym noise. After triage Kam approved the list at gate 1: 51 people, 11 personas, 3 public handles, 10 handles in all, 13 `keep` spellings of Kam, and 1,722 `notPerson` entries. He made two rulings beyond the proposals:

- Published authors cited in references are exempt.
- The history rewrite covers `knowledge/**` only.

No identifier column or path holds a listed name, and no commit message does. `data/star.db` and `knowledge/` were not touched: the star.db md5 is unchanged.

## Changes

- `scripts/people-survey.ts`: new. Read-only DB connection with `loadVec`, `loadLocalEnv`, `main().catch`, and the LLM client (`chatComplete` with a strict `json_schema`, thinking off, and `pool`).
  - Flags: `--no-llm` (cache only, offline), `--limit N`, `--concurrency N`, `--fetch-dict`.
  - Stdout is counts only, ending with the gate lines `llm_sessions_cached=<n> sessions=<n>`.
  - Names go only to the gitignored `data/people-survey/`. `config/redact-people.local.json` is seeded once, from a complete survey, and never overwritten.
  - Kam's rulings live in `data/people-survey/triage.json` (`class`, `role`, `groups`, `wordGuard`, `keep`, keyed by candidate key) and are applied on every re-run.
- `package.json`: adds the `people:survey` script.
- `.gitignore`: adds `config/redact-people.local.json`. `data/people-survey/` and `data/given-names.txt` were already covered by `data/`.
- `CLAUDE.md`: the stale "Star doesn't index itself" gotcha now says Star indexes itself, and why that matters for names.
- `.planning/name-redaction/PLAN.md`: §3 amended (the cited-author exemption) and gains a history-rewrite-scope row. §5 S4 gains the HEAD scrub of `.planning/hostname-redaction/PLAN.md`.
- `.planning/name-redaction/prompts/session-4.md`: the same S4 addition, and the self-check path in its gate.
- `.planning/name-redaction/TRACKER.md`: row 1 ✅, the gate-1 open item ticked with its rulings, the new S4 open item, and the session-log entry.
- Local only, never committed: `data/given-names.txt`, `data/people-survey/{report.md, candidates.json, llm-cache.jsonl, triage.json, redact-people.draft.json, run.log}`, `config/redact-people.local.json`.

## Decisions & Rationale

- **The LLM net covers more than sessions.** Every project, every markdown blob in git history and every commit message goes through it too, 2,051 documents in all. It asks for each person's kind, role and a verbatim quote as well as the name. The kind and role drive the class and role proposals. The quote is a sample, and a name the text doesn't contain is shown but never counted: one hallucinated name was caught this way.
- **The pattern nets were narrowed to keep recall where it matters.**
  - ssh targets count only after `ssh://` or an ssh, scp or rsync command.
  - Net 3 uses person verbs and prepositions only, with the handle ending the phrase.
  - Possessive-only acronym hits never make a row ambiguous.
  - Account handles need a person-like given name or an email or ssh source.
  - The LLM net and the dictionary carry the recall.
- **Classification never drops LLM evidence silently.** A seed or tech word the LLM called a person became *ambiguous*, not `notPerson`, so Kam saw it.
- **The dictionary came from ssa.gov itself.** It refuses a bare request but serves the zip to a User-Agent. The mirror fallback is in the code, and the header records the zip's sha256.
- **Gate 1 (Kam, 2026-09-25):**
  - Classes and roles are approved as proposed. Roles are mostly indefinite ("a tester", "a stakeholder", "a colleague"), so there are no role collisions.
  - Published authors in citations are exempt, rather than becoming "an author, an author & an author".
  - The history-rewrite scope is `knowledge/**` only.
- **One reclassification after the gate.** One of the 4 public handles Kam saw turned out to be an author's docs domain in reference links, so it is exempt as a citation, in line with his ruling. 3 remain listed. It is one line in `triage.json` to revert.
- **Handle-only entries have an empty `names`.** There are six. Handles match case-sensitively, and putting them in `names` would make them case-insensitive: a two-letter handle would then hit Tailwind's `lg:` classes.

## Remaining Work

- **S2** builds the engine: `src/lib/redact-people.ts`, `scripts/lib/redactor.ts`, the lab, the wording report and the push-db guard. Carry these survey findings into it:
  - Two-letter uppercase handles match inside base64 (the `package-lock.json` hits). Add a lab case, and keep lockfiles out of prose scans.
  - Several listed first names are substrings of common words and identifiers ("markdown"-type). Word boundaries are essential; a substring check found 0 real identifier hits.
  - A lowercase two-letter handle would hit locale codes, and was left to the email stage.
- **S4:**
  - Scrub `.planning/hostname-redaction/PLAN.md` at HEAD (one line of example email addresses), because its history is out of scope.
  - `help_content/` holds no name.
- **S5:** the accepted out-of-scope history hits are in TRACKER's gate-1 item.
- The survey is re-runnable offline: `npm run people:survey -- --no-llm` rebuilds the report and draft from the cache plus `triage.json`. New sessions after today need Wanda for net 5.

## Resumption Context

Key files to review when picking this up:
- `.planning/name-redaction/PLAN.md` (§2 the list schema and engine, §3 gate-1 amendments, §5 Session 2)
- `.planning/name-redaction/TRACKER.md` (gate-1 rulings and accepted out-of-scope hits)
- `scripts/people-survey.ts`
- `config/redact-people.local.json`, `data/people-survey/report.md` and `triage.json` (local; they hold names, so never paste or commit them)

Suggested opening prompt for next session:
> "Run /session .planning/name-redaction: Session 2, the people-redaction engine, lab and wording report (human gate 2)."
