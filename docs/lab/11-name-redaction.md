# 11: Name redaction — a deny-list you have to discover, and the copies you forgot you had

> Written in Session 6 of `.planning/name-redaction` (six sessions, 2026-09-25). Survey:
> `scripts/people-survey.ts` (`npm run people:survey`). Engine: `src/lib/redact-people.ts`, run as
> stage 4 of `redactText` in `src/lib/redact.ts`. Loader: `scripts/lib/redactor.ts`. Tooling:
> `scripts/redact.ts` (`redact:report`, `redact:check`, `--people-files`), `scripts/lab/redact-people-check.ts`
> (`npm run lab:redact-people`). Guard: `scripts/sync-data.sh` step 6 and `scripts/push-db.sh`.
> **Every name in this note is made up.** The real list is gitignored and appears in no committed file.

## What & why

Note 10 scrubbed hostnames, and it could, because a hostname has a **shape**: its last label is a
TLD, and over the whole corpus only ~90 distinct strings end in one. A person's name has no shape.
"Fenella" and "Parakeet" are both a capitalised word; "Will" is a name in "Will said no" and a verb
in "Will run the migration"; "XL" is a colleague's handle and a Tailwind breakpoint. Star still had
to hold no individual's name except Kam's anywhere the copilot, search, embeddings or graph can
reach. Colleagues, clients, reviewers, facilitators, fictional personas and a few public handles
all reached it through session logs and the `/build-knowledge` briefs. So the design question
changes from "what does a name look like?" to **"where does the list come from, and what catches
the name nobody listed?"**

### A survey-driven deny-list, not a shape rule

Note 10's argument about who pays for a mistake still holds. A false positive silently rewrites
prose in a one-way transform. A false negative costs the laptop's owner one classification. So the
rule is a deny-list again, and all the effort moves into building it. `scripts/people-survey.ts`
casts **five nets** and records which ones caught each candidate:

1. **Context patterns**: "X's", "with / asked / per / thanks to X", "X said / approved / will",
   `@x`, "Speaker: X", "X and I", slash- or comma-joined name lists.
2. **Speaker and account labels**: diarisation labels, chat usernames, git subjects and branches,
   and the email local-parts the email stage keeps.
3. **Handles**: short all-caps tokens next to person verbs.
4. **A given-name dictionary**: US SSA national baby-name data (public domain), 7,174 names in the
   gitignored `data/given-names.txt`.
5. **An LLM** (Wanda's `qwen3.8-27b`, strict `json_schema`) asked only "list the individual people
   named". It covered 2,051 documents (every session, project, markdown blob in git history and commit
   message) in about 37 minutes, cached and resumable.

That gave **2,463 candidates** for a human to read, ranked by how many nets agreed. The approved list
has **65 entries**: 51 people, 11 personas and 3 public handles, with 12 case-sensitive handles, 13
of Kam's spellings in `keep` and **1,722 `notPerson`** entries. The last number is the real lesson:
nearly everything a name detector flags in a software corpus is a product, a model, a codename, an
acronym or a word. Two classes needed a ruling of their own. **Eponyms** (an algorithm, metric or
law named after its inventor) default to `notPerson`, or the rule turns technical terms into
nonsense. **Cited authors** ("Author et al., Year") are exempt, because redacting a reference list
gives "an author, an author & an author".

The LLM is a *net*, never the rule. Its answers aren't reproducible, it misses a name mentioned
once in a table, and it can't know that a persona in a game design doc is a character. The rule is
a list a human approved, compiled by `compilePeople` and applied deterministically.

### The detector stays on, as a warning

A deny-list fails open, so something has to catch the name that arrives after the survey.
`findPersonCandidates` is a cheap, deterministic version of nets 1 and 4, minus everything in
`keep`, `people` and `notPerson`. `npm run redact:report` prints the result as
`people_unclassified=<n>`, and `sync-data.sh` step 1 **warns** on it and still pushes. A *listed*
name surviving is a different matter: `people_leaks` **blocks** the push, in `sync-data.sh` step 6
and again inside `push-db.sh` on the exact snapshot it is about to ship.

Its first run gave 66 candidates in the DB, and every one was noise: speaker labels, products,
acronyms. A warning that always fires teaches people to ignore it. So it only counts name-shaped
tokens. It ignores a phrase containing a kept, listed or `notPerson` word, and it needs dictionary
support before it will count a sentence's first word. That took it from 66 to 4 before triage. It
reads 4 today. All four first appear in sessions ingested after the survey. One looks like a given
name (a test-account persona in a new project), and three are ordinary words in UI copy. That is the
warning doing its job: the new name is **not redacted and is flagged**, until someone lists it or
calls it `notPerson`.

### Grammar-aware pseudonymisation

Note 10 kept two properties, distinctness and shape. Names need a third: **the sentence still has
to read**. Replacing every name with `[name]` makes a record of who-reviewed-what useless. Replacing
them all with one string ("a colleague") collapses different people into one. Star gives each
person a **role**, falling back to "a colleague", and writes it grammatically:

| input | output |
|---|---|
| `Zelda Quimby joined. Later Zelda left.` | `A facilitator joined. Later the facilitator left.` |
| `We read Zelda's notes.` | `We read a facilitator's notes.` |
| `Fenella and Ottoline tested it.` | `Two testers tested it.` |
| `Fenella said yes. Ottoline agreed. Fenella left.` | `A tester said yes. Another tester agreed. A tester left.` |
| `see notes/zelda-notes.md`, `ping @zquimby` | `see notes/facilitator-notes.md`, `ping @facilitator` |
| `XL said yes` / ``class `xl:grid-cols-2` `` | `A commercial lead said yes` / untouched |
| `Will said no` / `Will run the migration tonight` | `A designer said no` / untouched |
| `Kam and Zelda paired on it` | `Kam and a facilitator paired on it` |

The first mention is indefinite and later ones are definite. When two people share a role in one
text, neither becomes "the tester", because that would claim they are the same person. Possessives
keep the source's own apostrophe. Identifiers and paths take the slug. Handles match
case-sensitively. Names that are also words (`wordGuard`) match only capitalised, and never in a
calendar, verb or card context. Every replacement is letters, spaces, hyphens and the source's
apostrophe, so `sessions.changes` stays parseable JSON. **Idempotence holds by refusal**:
`compilePeople` throws if any role or slug, in any form the engine emits, contains a listed name or
handle. So the rule can never produce something it would rewrite again. `lab:redact-people` checks
that over all 108 cases anyway.

The stage runs **last**: emails → hosts → IPs → people. A name inside an address has already become
`[email]`, so the people stage never sees half an email. Every writer loads the list through
`scripts/lib/redactor.ts`, and the list is gitignored, because a committed deny-list publishes
exactly what it exists to hide. So a missing list is a hard error in every writer, the guard and
`push-db`. Without that error the rule would silently do nothing.

### Free-page residue: the DB that passed its check and still held the text

The column scan asks "does any *row* hold a name?". The file is more than its rows. SQLite leaves a
deleted or rewritten row's bytes in **free pages** until they are reused (`secure_delete` is off).
`.backup` copies free pages, so `push:db` shipped them to the box. The hostname roadmap found it the
hard way: `redact:check` exited 0 while a byte-grep of `star.db` still found private hostnames, in
3,698 free pages. A name backfill leaves names behind the same way. The fix is `VACUUM`, run through
better-sqlite3 **with sqlite-vec loaded** (the `sqlite3` CLI has no vec0 module and must never
`VACUUM` this file). It took the freelist from 246 pages to 0.

Proving it is its own small problem. A substring `grep -i` for the listed names can never reach 0:
short first names sit inside ordinary words (27,052 matching lines). A word-bounded grep leaves
**1,507 hits**, all from names of 2–4 characters, and `dbstat` page ownership explains every one:

| where | hits | why it is not a name |
|---|--:|---|
| vec0 vector blocks | 1,443 | float32 bytes that happen to spell a short name in ASCII |
| FTS5 segment blobs | 46 | prefix-compressed term fragments (the MATCH probe returns 0) |
| index pages | 15 | integer keys |
| `sessions` pages | 3 | the ends of "every", "wholesale" and "same", cut where a page ends |

Names of 5+ characters: **0**, on the laptop and on the box. The box's copy gives the identical
attribution. The same instrument over the graph's embedding cache finds 1,835 short-name hits, 1,831
of them inside float BLOBs and 0 in its text.

Free pages aren't the only residue. S6 also found and deleted a stale 125 MB `star.db` that a local
`next build` had left in `.next/standalone/data/`. It also found six scratch copies from earlier
sessions' guard tests in temp directories, and a 125 MB pre-backfill snapshot. Each one was a full
copy of the corpus, some from before the backfill and some with a name injected on purpose, and no
guard reads any of them.

### A history rewrite, and what it cannot recall

The checked-in `knowledge/**` briefs had named people, and Star's git history reaches a **public**
GitHub remote. Scrubbing the files at HEAD fixes the next reader, but not the history. Session 5 ran
`git filter-repo` on a `--no-local` clone (never the working repo, where filter-repo resets and
removes remotes). The transform was the same `redactText` with all four stages, so the history got
the approved wording, not a hand regex. It ran with `--prune-empty never`, so a commit that only lost
a hostname kept its place. The result: 66 commits kept, 44 new SHAs, 10 blobs and 5 messages
changed. An object-level proof then ran over every object on the clone, the internal remote, the box
and a fresh GitHub clone. The public repo was **deleted and recreated** rather than force-pushed,
because GitHub keeps unreachable objects that a force-push leaves behind.

What it **cannot** recall is recorded, not claimed away:

- the internal GitHub Enterprise keeps the old SHAs until a site admin runs gc
- GH Archive and GitHub's events API keep the old commit messages (none held a name; 5 held hostnames)
- every other clone keeps the old history until it re-clones
- SHAs quoted inside files (session logs, trackers) now point at commits that no longer exist
- **a model trained on the old data**: the fused LoRA model and its dataset were built before
  redaction. You can't redact weights, so they are a recorded, unshipped exception, and
  `COPILOT_MODEL` must never point at them.

### The measured cost

| step | cost |
|---|---|
| survey (5 nets, LLM over 2,051 documents) | ~37 min of Wanda, then a human reading 2,463 candidates |
| dry run | 427 listed-name leaks in 364 texts |
| backfill | ~26 min: ingest 1 s, enrich 122 s, 152 chunks re-embedded in 6 s, atlas relabel 15 s, **80 sessions re-extracted in 20 min**, graph build 116 s |
| graph shape | nodes +0.31%, edges +0.28%, max degree 1,106 on the same node, 0 role-string nodes |
| guard | +~4 s per `npm run sync` |
| history | 66 commits, 44 new SHAs; one public repo deleted and recreated |
| retrieval | **nothing measurable** (below) |

The eval rule was fixed before the change. It passes if no paired interval for `hybrid` or
`hybrid+graph` (recall@5, recall@10, MRR) lies entirely below 0, against a baseline taken on the
pre-backfill snapshot. **Hybrid moved on no question**: every interval is `[0.00, 0.00]`.
`hybrid+graph` MRR moved −0.01 [−0.03, 0.00], all of it one question whose first expected item
slipped from rank 1 to rank 2 when a session rose above it. That is the expected result, for the reason note 10 gave: the rule
rewrites a few identifying tokens in passages whose subject is untouched, and no eval question names
a person.

## Predict

1. **The notPerson ratio.** Of 2,463 candidates the five nets produced, how many became listed
   people, personas or public handles? 10%? 30%? 60%? Your answer is a claim about how a software
   corpus uses capitalised words.
2. **Where the byte-grep residue lives.** After `VACUUM`, a word-bounded byte-grep of `star.db` for
   the listed names still finds ~1,500 hits. Which table owns most of them, and why can't it be
   text?
3. **The two-testers problem.** "Fenella said yes. Ottoline agreed. Fenella left." Both are "a
   tester". What should the third sentence say, and why is "the tester" wrong there?
4. **What the eval can see.** Before reading §The measured cost: which systems, if any, should name
   redaction move, given that none of the 45 questions names a person?

### Answers

1. **Under 3%.** 75 candidates were classed person, persona or public, and they compile into 65
   entries, because one person can have several spellings. 13 were Kam's spellings and 20 were
   eponyms. The other 2,355 (96%) were products, models, codenames, acronyms and words. This is why the LLM is a net and not the
   rule, and why the detector had to be tightened before its warning meant anything.
2. **vec0**, 1,443 of 1,507. A 2,560-d float32 vector is 10 KB of effectively random bytes, and any
   3-byte ASCII sequence turns up in a few megabytes of them by chance. Text pages hold 3, and all 3
   are fragments of longer words cut at a page boundary. The same logic is why the pass bar is
   names of **5+ characters**: those can't plausibly occur by chance, and they read 0.
3. **"A tester left."** When two people share a role in one text, the definite form would claim that
   the one who left is the one already mentioned, and the rule can't know which one it was. It
   repeats the indefinite form, and uses "another tester" for the second person's first mention.
4. **Almost none.** Hybrid didn't move a single question. `hybrid+graph` moved one, and not because
   of a redacted text: neither of that question's two leading items was among the 80 re-extracted
   sessions. `graph:build` re-resolves the whole graph from scratch (six new sessions had joined it
   too), and the graph-expanded list that arm fuses shifts with small changes anywhere in the edges.

## Try

1. **Watch the grammar.** Offline, fictional names:
   ```bash
   npm run lab:redact-people                                   # 108 cases
   npm run lab:redact-people -- "Zelda's plan: Fenella and Ottoline test it, then Zelda signs off."
   npm run lab:redact-people -- "Will run the migration; Will said it was fine."
   ```
   Predict each output before you run it. Then find the `wordGuard` branch in `scanPeople` and work
   out exactly which context kept the first "Will".

2. **Run the hygiene check the way a commit does.**
   ```bash
   npm run redact -- --people-files knowledge/ docs/lab/
   ```
   It prints listed-name hits by *id* and the detector's candidates with context, and exits 1 on a
   listed hit. Add a made-up name to a scratch copy of a doc and re-run it: an unlisted name is a
   candidate, not a failure. That difference is the whole deny-list-plus-warning design.

3. **See free-page residue for yourself**, on a scratch copy and never on `data/star.db`:
   ```bash
   S=$(mktemp -d); sqlite3 data/star.db ".backup $S/x.db"
   node -e "const D=require('better-sqlite3'),db=new D('$S/x.db');require('sqlite-vec').load(db);
     const id=db.prepare('SELECT MIN(id) id FROM sessions').get().id;
     const orig=db.prepare('SELECT summary FROM sessions WHERE id=?').get(id).summary;
     db.prepare('UPDATE sessions SET summary=? WHERE id=?').run(orig+' '+'Zelda Quimby reviewed it. '.repeat(400), id);
     db.prepare('UPDATE sessions SET summary=? WHERE id=?').run(orig, id);   // the row is clean again
     db.pragma('wal_checkpoint(TRUNCATE)'); console.log('freelist', db.pragma('freelist_count',{simple:true}))"
   grep -a -c -i -w "Quimby" $S/x.db        # no row holds it. Does the file?
   node -e "const D=require('better-sqlite3'),db=new D('$S/x.db');require('sqlite-vec').load(db);db.exec('VACUUM')"
   grep -a -c -i -w "Quimby" $S/x.db
   ```
   On this corpus the freelist reads 3 and the first grep finds the name. The second grep finds
   nothing. Now repeat it appending one short sentence instead of 400: the freelist stays 0 and the
   first grep finds nothing either. Explain why. (A small edit fits in the row's own page; a 10 KB
   one spills onto overflow pages, which the second UPDATE frees without clearing.)

4. **Ask the eval.** The measurement this note reports:
   ```bash
   npm run eval -- --no-save --compare eval/results/2026-09-25-pre-names.json
   ```
   Read the "Change on the same questions" block. Find the one question `hybrid+graph` moved, and
   check whether any of its expected items was a session the backfill re-extracted.

## Quiz

<details>
<summary>1. Why is the people list gitignored, when the hostname tables are checked in?</summary>

The hostname rule's tables hold *suffixes and patterns*. `.internal` names no one, and pseudonyms
end in `.example`. The people list is the names themselves, so committing it would publish exactly
what the rule exists to hide, to a public remote, and put it in history. The price is that git can't
restore it, so every writer, the guard and `push-db` refuse to run without it
(`PeopleListMissingError`). A rule that silently does nothing when its list is missing is worse than
no rule.
</details>

<details>
<summary>2. <code>people_unclassified</code> warns and <code>people_leaks</code> blocks. Why not block on both?</summary>

A listed name surviving means a seam was bypassed: the system failed at something it knows how to do,
and shipping would publish a known name. An unclassified candidate means the system met something it
has never seen, and the detector is wrong about most of those ("Journey 1", "Show all"). Blocking on
it would stop every sync that adds a session mentioning a new product. The warning surfaces the
candidate, and a person decides. That split is the same one note 10 drew between the advisory report
after ingest and the hard gate before the push.
</details>

<details>
<summary>3. Why a role per person rather than one uniform placeholder?</summary>

A uniform placeholder collapses different people into one, and the corpus is partly *about* who did
what. "The reviewer disagreed with the tester" becomes "a colleague disagreed with a colleague". Per
person roles keep the distinctions the prose depends on, the way note 10's `client-a` / `client-b`
kept distinct domains distinct. The graph needs one more step: every role string is `ban`ned in
`config/kg-overrides.json`, or "a colleague" would become one node joining unrelated people and give
false `graph_path` answers.
</details>

<details>
<summary>4. <code>redact:check</code> exited 0, yet the file still held names. What was it not looking at, and how do you prove the fix?</summary>

Free pages. The check reads rows, and a rewritten row's old bytes stay in pages SQLite has freed but
not reused. `.backup` copies those pages, so the box got them too. The fix is `VACUUM` (freelist 0).
The proof is a byte-grep of the file itself, word-bounded, where every surviving hit is attributed
to a page owner with `dbstat`. A bare substring grep can't prove anything here, because short names
sit inside ordinary words.
</details>

<details>
<summary>5. After a history rewrite and a recreated public repo, name three places the old text may still exist.</summary>

Any three of these: the internal GitHub Enterprise's object store until an admin runs gc; GH Archive
and the events API (commit messages); every clone made before the rewrite; forks and third-party
mirrors or caches; SHAs quoted in files that now point at nothing; a model trained on the old text.
A rewrite controls what *you* serve from now on. It can't unpublish what has already been copied, so
the tracker records these rather than claiming them fixed.
</details>

<details>
<summary>6. Why does the rewrite use <code>redactText</code> through filter-repo's callbacks rather than <code>--replace-text</code>?</summary>

`--replace-text` is literal (or regex) substitution. It can't do "the first mention is a
facilitator, the next is the facilitator", possessives, slugs in paths or case-sensitive handles. It
also wouldn't apply the *approved* wording, so the history would read differently from HEAD. Running
the same four-stage function through `--file-info-callback` and `--commit-callback` means history,
HEAD and the DB all hold the same text for the same input. Git trailer lines are the one exception:
the full rule would have changed 63 of 66 commit messages, every one through the vendor domain in
its `Co-Authored-By` trailer.
</details>

## Read

- The GitHub docs page *Removing sensitive data from a repository*. Take from it: the list of places
  a force-push doesn't reach (cached views, forks, pull-request refs, other clones), which is why
  Star deleted and recreated the repo, and why the tracker still lists what nobody can recall.
- The SQLite documentation for `PRAGMA secure_delete` and `VACUUM` (sqlite.org). Take from it:
  deleted content is left in place by default, `secure_delete` overwrites it at a write cost, and
  `VACUUM` rebuilds the file without free pages. Free-page residue is designed-in behaviour, not a
  bug.
- The `git filter-repo` manual, sections *Callbacks* and *Rewriting history*. Take from it: why it
  insists on a fresh clone, what `--prune-empty` does to a commit that only lost text, and that a
  rewrite changes every descendant's SHA.
- The GDPR, Article 4(5) and Recital 26 (as in note 10). Take from it: a person replaced by "the
  facilitator" in a record that still says which project, which day and which decision is
  pseudonymised, not anonymous. A role plus context can still point at someone.

## Walk me through it

> "I'm learning personal-name redaction on a derived corpus. Read `docs/lab/11-name-redaction.md` and
> the files it points to (`scripts/people-survey.ts`, `src/lib/redact-people.ts`, stage 4 of
> `redactText` in `src/lib/redact.ts`, `scripts/lib/redactor.ts`, `scripts/redact.ts`'s `check`,
> `ftsProbe` and `peopleFiles`, `scripts/lab/redact-people-check.ts`, and the guard in
> `scripts/push-db.sh`). Walk me through it one concept at a time. Start with why names need a
> survey-built deny-list when hostnames could use a shape rule, and what each of the survey's five
> nets catches that the others miss. Then cover `compilePeople`: what it refuses, and why refusing
> is what makes the rule idempotent. Then `scanPeople`'s grammar: first and later mentions,
> 'another', collapsed lists, slugs in identifiers, case-sensitive handles and the wordGuard. Then
> the warning versus the block: `findPersonCandidates` and `people_unclassified` against
> `people_leaks`. Finish with the residue: free pages and `VACUUM`, how a word-bounded byte-grep plus
> `dbstat` attribution proves a file clean, and what a git history rewrite can and cannot recall. Ask
> me to predict before you reveal, show me the exact code, and quiz me at the end. Use made-up names
> only. Don't change any files."
