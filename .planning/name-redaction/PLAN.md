# Name Redaction — Build Plan

> **Status:** ✅ complete 2026-09-25 (all 6 sessions). Scaffolded 2026-09-22 from the approved plan-mode
> draft (folded in here) plus a design review; 6 sessions, 3 human gates. Retire with `/archive-roadmap`.

## 1. Context

### Why

Star must hold no individual's name except Kam's anywhere the copilot, search, embeddings or graph can
reach. Names get through today: colleagues, clients, stakeholders, facilitators, reviewers, Mattermost
users, fictional personas and cited public figures. Measured on 2026-09-21:

- One person's first name appears in 7 of 1,158 sessions, 10 chunks and 1 knowledge doc.
- A two-letter handle appears in about 12 sessions.
- `/build-knowledge` then repeats them in the briefs.

The same goal covers Star's own git history. The checked-in `knowledge/**` files have been pushed to a
**public** GitHub repo (`origin` = `github.com/playgit/star`).

This is the hostname-redaction job again (`.planning/hostname-redaction/`, `docs/lab/10-redaction.md`),
built the same way: a rule in the write path, a sweep of what is stored, and a guard before the push.
**The instrument is what differs.** Hostnames have a shape (the last label); names don't. So the rule's
list comes from a **multi-net discovery survey plus a list Kam approves**. A cheap candidate detector
then stays on as a *warning*, so a new name surfaces as `people_unclassified` instead of shipping
silently.

### Intended outcome

- Every listed name and handle is gone from star.db: every text column, every FTS index, the file's
  free pages, and the copy on the box.
- It is also gone from `knowledge/**`, from Star's git history in the scope Kam sets, and from every
  derived store: the vectors, the atlas, the graph, the embedding cache and the resolution report.
- The next ingest cannot put a name back:
  - Every write seam redacts.
  - The guard blocks a listed name on every push path.
  - `/build-knowledge` and `/wrapup` are told to refer to people by role.
- Retrieval quality is measured before and after, under a rule fixed in advance.

### Frozen / signed off — do not change

- `src/lib/parse-session.ts`.
- `eval/questions.jsonl`. It names no person; its only capitalised tokens are acronyms.
- The session `.md` sources in *other* repos.
- `lab/lora/**`. Its gitignored artefacts are a known, unshipped exception (§3). Its tracked `results/`
  files enter the history rewrite only if Kam puts them in scope at gate 1.
- The hostname rule: the three existing stages and tables of `src/lib/redact.ts`, approved by Kam on
  2026-09-20. `lab:redact` stays 125/125.
- The search fusion defaults (`RRF_K`, `DEFAULT_WEIGHTS`) and `extract-graph.ts`'s `PROMPT_VERSION`.
  There is no bump; see §3.

### Sources and how they reconcile

- `PROMPT.md` is the original ask, kept as its record. It has been scrubbed: the example names are now
  `<Name>` and `<XX>`.
- The plan-mode draft (2026-09-21) settled Kam's decisions and has been folded into this file.
- A design review (2026-09-22) found 13 further issues, all placed in sessions below.
- **This PLAN wins wherever the three disagree.** §3 lists every divergence.

### Facts verified during planning (HEAD `22ed5ec`, 2026-09-21/22; re-checked at `119c1ce`, 2026-09-25)

The pre-flight on 2026-09-25 found no code change since `22ed5ec`, so every `file:line` below still
holds. It found `knowledge/` committed (below), and it rebuilt `better-sqlite3` after Homebrew's `node`
was relinked to `node@24`.

**Seams that already call `redactText`:**
- `scripts/ingest.ts`:
  - `redactParsed` at `:85-96`, called at `:271`
  - `describeFromMarkdown` at `:131`
  - `--git-sessions` subjects at `:193` and paths at `:197`
- `scripts/knowledge-sync.ts:71,73`
- `src/lib/kg/norm.ts`:
  - `hasPersonalData` at `:184`
  - the `dropped[]` push at `:294-300`
  - `isPrivateName` at `:313-314`
  - `ValidationContext.people` at `:216-217`, built at `scripts/extract-graph.ts:154-158` from the
    `gitAuthors` local-parts

**Writers that don't redact:**
- `scripts/enrich.ts`:
  - `:123` and `:142` write sessions `headline` and `value_bullets`
  - `:161` and `:177` write projects `tagline`, `overview` and `category`
- `scripts/atlas.ts:585/:592` writes the cluster label and description. The label prompt (`:466-485`)
  includes titles and leads, although `LABEL_SYSTEM` says "Never name people".
- `sessions.branch`, written at ingest `:350-356`.
- `scripts/extract-graph.ts` sends the title, headline, summary, decisions and remaining work
  unredacted. It does say "NEVER extract people" at `:201`.

**The guard:**
- `scripts/redact.ts` `TARGETS` (`:105-114`) omits `atlas_clusters`, `sessions.branch` and every
  identifier column. `SWEEPABLE` is at `:466`.
- Modes: `--report`, `--check`, `--changed-sessions`, `--stale-enriched`, `--sweep`.
- `--report` ends with `leaks=<n>` and `unclassified=<n>`.
- `--changed-sessions` lists only `sessions` rows (`:225`).

**`scripts/sync-data.sh` has 7 steps:**
- [1/7] ingest at `:109`
- an advisory report block at `:113-131`, which parses `leaks=` and `unclassified=` and only warns
- [6/7] the guard at `:360-376`, which sets `PUSH_BLOCKED`
- [7/7] the push at `:379-381`

**Bugs and gaps:**
- **Guard bypass:** `knowledge:push` (`package.json:15`) is `knowledge:sync && embed && push:db`, with
  no `redact:check`. Neither `push-db.sh` nor `deploy.sh` runs the guard, and `/build-knowledge`
  recommends `knowledge:push`.
- **Free pages still hold redacted text.** `redact:check` exits 0, yet `data/star.db`'s bytes still
  contain private hostnames (16 and 9 hits for two of them). The file has 3,698 free pages with
  `secure_delete=0`, and `.backup` copies free pages to the box. A name backfill leaves names behind
  the same way.
- **FTS sweep gap:** `sessions_fts` and `projects_fts` are rebuilt only by ingest (or enrich), never by
  `--sweep`. A swept row keeps its old tokens there. `chunks_fts` is rebuilt whole by `embed` on any
  change.
- **Names committed in `knowledge/`:** the `/build-knowledge` run that contains names (20 modified,
  2 new files) was uncommitted at scaffold time, then **committed in `119c1ce` (2026-09-22) and pushed
  to the internal remote**, not to `origin`. S5's rewrite covers it. What is left to prevent is a new
  `/build-knowledge` run (fresh names) and any push to `origin` before S5.

**Star indexes itself:**
- `skipEntries` is `[".obsidian"]`. There is 1 project row, and its 30 tracked `.planning/sessions/*.md`
  files are ingested.
- CLAUDE.md's "Star doesn't index itself" gotcha is stale.
- Star's session logs and commit messages reach the DB and the public remote.

**Git and remotes:**
- 59 commits at planning (root `4500316`, 2026-07-04). Four touch `knowledge/`: `72bc974`, `b5371f5`,
  `57b4f17` and `119c1ce` (the committed names run).
- `origin` (public github.com, 0 forks, 0 PRs, `main` unprotected) is 8 commits behind local `main`
  (re-checked 2026-09-25; `devserver/main` = `119c1ce`).
- `devserver` and `RUNA` share one URL on the internal **GitHub Enterprise** host. `gh` is not logged in
  there, so its branch protection is unknown.
- `git-filter-repo` is installed, with `--file-info-callback`.

**The box:**
- The runner image holds no `knowledge/`.
- The build stage's `COPY . .` leaves `knowledge/` and `docs/` in the build cache.
- The box keeps a full checkout at `~/_Dev/star`, and `deploy.sh:64` runs `git pull` there.
- Its `docker-compose.yml` may carry a local edit made by the TLS gateway script.
- `push-db.sh` leaves no `.prev`. `star.db.new` only survives a failed `mv`.

**Other stores:**
- **A stale DB copy:** `.next/standalone/data/star.db` (Sep 20, left by a local `next build`).
- **`help_content/*.md`:** read by the copilot's `search_help` and traced into the image, so a fix there
  needs a deploy.
- **`eval/results/*.json`:** only ids and question text, so they are clean.
- **`lab/lora/results/*.json|.md`:** tracked, and they hold generated answers.
- **The fused `star-copilot-4b` model:** trained on unredacted data.
- **`config/redact-people.local.json` is NOT gitignored today.** `data/` is.
- **`scripts/lab/redact-check.ts:185-186`:** fixtures with a real-looking first name and a
  personal-looking gmail address.
- **No given-name dictionary** exists in `node_modules` or the lab venv.
- **The `/wrapup` skill** is `~/_PRJ/cc-star-skills/plugins/planning/skills/wrapup/SKILL.md`:
  - The summary template is at `:30-70`. `## Rules` is at `:87`, with the content rules at `:89-92`.
  - Don't rename its sections: `archive-roadmap` parses them.
  - Release steps (that repo's README `:284-297`):
    1. Bump the version in `.claude-plugin/marketplace.json` and `plugins/planning/.claude-plugin/plugin.json` (both 1.6.0 today).
    2. Run `claude plugin validate plugins/planning`.
    3. Run `claude plugin tag plugins/planning`.
    4. Run `git push origin main refs/tags/planning--v<ver>`. `origin` is GitHub, installed with autoUpdate. `GITLAB` is internal.
  - Its commits follow `SKILLZ-01: <Verb> … (planning vX.Y.Z)`.

## 2. Target architecture

```
 session .md (other repos, untouched)        knowledge/**/*.md (Star, scrubbed at source)
            │                                              │
   ingest seams ×3 + branch ── redactor.ts ── knowledge-sync seam
            │          (emails → hosts → IPs → PEOPLE)     │
            ▼                                              ▼
        data/star.db  ◀── enrich seam (outputs) ◀── atlas seam (prompt in, label out)
            │                 extract-graph seam (prompt fields) + norm.ts people rule
            ▼
   embed (hash-reconciled) → atlas → graph:build (roles banned as nodes)
            │
   redact:check (hosts + listed names + FTS MATCH probes) ── VACUUM ── push-db.sh (guard on its snapshot)
            │
      devserver container (read-only)

   warn-only:  findPersonCandidates → people_unclassified=<n> in sync-data.sh step 1
   primary controls:  /build-knowledge rule + self-check,  /wrapup rule (planning 1.7.0)
```

### The list: `config/redact-people.local.json`

The list is gitignored, local only, and never committed or printed.

```jsonc
{
  "keep":   ["Kam", "Kam Star", "kstar", "kamstar", "…"],   // never redacted (all of Kam's spellings)
  "people": [
    { "id": "p01", "kind": "person|persona|public",
      "names": ["<First Last>", "<First>"], "handles": ["<XX>"],   // handles: case-sensitive
      "role": "the facilitator", "slug": "facilitator",           // slug for identifiers/paths/@handles
      "wordGuard": false }                                         // true for Will/Mark/May-type names
  ],
  "notPerson": ["Parakeet", "Otter", "Wanda", "Marvin", "YODA", "…"]  // triaged; silences the detector
}
```

- **The container never writes data, so it never needs the file.**
- **Every writer loads it through `scripts/lib/redactor.ts`,** which **throws when it is missing** and
  names the file and its purpose. The rule can never silently no-op.
- **Labs use made-up names only.**
- **The given-name dictionary** used by the detector is `data/given-names.txt`, gitignored:
  - It is fetched by the survey from the US SSA national baby-names data, which is public domain.
  - Its header records the source, fetch date and filter.
  - If it is missing, the detector prints a warning that its dictionary net is off, rather than
    passing silently.

### The engine: `src/lib/redact-people.ts` (pure; the list is passed in)

- **`compilePeople(list)` validates and compiles.** It throws when:
  - a role or slug contains a listed name (this guarantees idempotence)
  - two entries overlap
  - a `keep` spelling collides with a listed name
- **Matching:**
  - Longest match first, so a full name matches before a first name.
  - Word boundaries; names match case-insensitively.
  - **Handles match case-sensitively**, so a two-letter handle doesn't hit `lg:` Tailwind classes or
    "lg" in prose.
  - `wordGuard` names match only when capitalised and not in a calendar or verb context ("May 2026",
    "Will run", "Mark as done").
- **Grammar:**
  - A possessive becomes the role's possessive: "X's" → "the facilitator's".
  - A match at the start of a sentence or line is capitalised: "The facilitator said…".
  - Inside identifiers, paths or @handles, the slug is used: `x-notes.md` → `facilitator-notes.md`,
    `@x` → `@facilitator`.
  - The output is JSON-safe, because `sessions.changes` is a JSON string.
- **Exports:**
  - `redactPeople(s, rule)`
  - `findPeopleLeaks(s, rule)`
  - `findPersonCandidates(s, rule, dict?)`: the cheap, deterministic detector. It combines the context
    net and the dictionary net, minus `keep`, `people` and `notPerson`.
- **Stage 4 of `redactText`:** emails → hosts → IPs → **people**. People run last, so `name@domain` has
  already become `[email]`.
  - `RedactOptions` gains `people?: CompiledPeople`, used by `redactText` and `findLeaks`.
  - Without it, behaviour is byte-identical, so `norm.ts`, the container and `lab:redact` are
    unaffected.
- **`scripts/lib/redactor.ts`** loads the list and dictionary once and exports bound `redact()`,
  `leaks()`, `candidates()` and the compiled rule. **Every seam uses it**, so no seam can forget the
  people stage.

### Write seams (all through `redactor.ts`)

1. Ingest:
   - `redactParsed` (now also redacting `branch`)
   - `describeFromMarkdown`
   - `--git-sessions` subjects, paths and branch
2. `knowledge-sync.ts`: title and content.
3. **New:** `enrich.ts` redacts its outputs before each UPDATE.
4. **New:** `atlas.ts` redacts the label-prompt input, and redacts the returned label and description
   before the INSERT.
5. **New:** `extract-graph.ts` redacts the prompt fields before sending. This is defence in depth,
   because the DB is already clean.
6. **New:** in `norm.ts`, `isPrivateName`, `hasPersonalData` and the `dropped[]` redaction take an
   optional people rule, which `extract-graph` passes in.
7. **Guard coverage:**
   - `TARGETS` gains `atlas_clusters.label`/`.description`, `sessions.branch`, and the identifier columns
     S1's schema walk finds, minus an explicit allowlist.
   - `SWEEPABLE` gains `branch`.
   - `--sweep` calls `rebuildFts`.

### The guard

- **`redact:check` fails on:**
  - any hostname leak (as today)
  - any listed name or handle in any `TARGETS` column
  - any listed *name* matched by a MATCH probe in any FTS5 table. Handles are skipped, because FTS
    lowercases them.
- **Where it runs:**
  - In `sync-data.sh` step [6/7], as today.
  - **Inside `scripts/push-db.sh`, against the snapshot it is about to ship** (`STAR_DB_PATH=$SNAP`).
    This covers `push:db` run by hand and `knowledge:push`.
- **`redact:report`** prints `leaks=`, `unclassified=`, **`people_leaks=`** and
  **`people_unclassified=`**. `sync-data.sh`'s step-1 block WARNs with context when
  `people_unclassified > 0` and still pushes.
- **A listed name surviving blocks the push; an unclassified candidate only warns.**
- **A missing list file is a hard error** in every writer, in `check` and in `push-db`.
- **`kg-overrides.json` `ban`s every role string.** "A colleague" must not become one graph node joining
  different people. Resolution applies `ban` to stored `kg_raw` too.

### Primary controls (the rule is the backstop)

- **`/build-knowledge`** (`.claude/skills/build-knowledge/SKILL.md`):
  - Never name an individual other than Kam; refer to people by role.
  - A self-check before step 6 (`:85`): `npm run redact -- --people-files knowledge/` must report 0
    listed names, with any candidates triaged, before `knowledge:sync`.
  - The skill states that the write-path rule is the backstop.
  - The stale comment by `knowledge:push` (`:97`) is fixed.
- **`/wrapup`:** "never name an individual other than the user; refer to people by role ('the
  facilitator', 'a reviewer'), falling back to 'a colleague'". It is phrased for any user because the
  plugin is shared, and ships as planning 1.7.0.

## 3. Cross-cutting decisions & reconciliations

| Decision | Choice | Why |
|---|---|---|
| Replacement | A **role per person** ("the facilitator", "the programme lead", "a reviewer"), falling back to **"a colleague"** | Kam, 2026-09-21. PROMPT.md asked "role-based or uniform"; the answer is both, in that order. |
| Fictional personas and public figures or authors | **Redact**, each classified separately so it gets a fitting role ("a player character", "an author"). **Amended at gate 1 (Kam, 2026-09-25): published authors cited in references ("Author et al., Year", a paper's author list, a docs-site link) are exempt, as `notPerson`.** Online handles of public people (forum and GitHub users) stay listed as `public`. | Kam, 2026-09-21; the citation exemption is Kam's gate-1 ruling, because redacting a reference list turns it into "an author, an author & an author". **Eponyms and terms of art** (an algorithm, metric or law named after someone) are a separate survey class that defaults to `notPerson`, so the rule doesn't turn technical terms into nonsense. Kam can overrule any row at gate 1. |
| Unclassified candidate at sync time | **Warns**; a *listed* name **blocks** | Kam, 2026-09-21. It is the same hard gate as hostnames. |
| Where the list lives | **Gitignored** `config/redact-people.local.json`, and the loader throws if it is missing | Kam, 2026-09-21. This overrides PROMPT.md's in-repo `config/redact-people.json` / `portfolio.json` idea: a committed list would itself publish the names. |
| Given-name dictionary | US SSA national names (public domain) in gitignored `data/given-names.txt`; **not committed** | A committed dictionary would put every listed first name into git and break S5's history proof. SSA coverage is English-centric; the context and LLM nets cover the rest. |
| `knowledge/` | **Scrubbed at source by hand** (S4) **and git history rewritten** (S5) | Kam, 2026-09-21: "we need knowledge to be clean". |
| Session `.md` sources in other repos | **Not touched.** Names are kept off wherever Star *writes*, and `/wrapup` writes new summaries clean at the source. | PROMPT.md's answer was "these need to be clean too". Kam's later decision the same day, recorded in the draft, narrowed it to this. **The draft wins** as the later, explicit decision. |
| LoRA lab (`lab/lora/data`, adapters, `export/`, the fused model) | **Left as is: a known, unshipped exception.** CLAUDE.md gains a rule never to point `COPILOT_MODEL` at the fused model. | Kam, 2026-09-21. The tracked `lab/lora/results/*` joins the history rewrite only if Kam puts it in scope at gate 1. |
| Stage order | emails → hosts → IPs → **people** | People last, so a name inside an email has already become `[email]`. |
| Wording (gate 2) | **Approved by Kam, 2026-09-25, as built in S2:** the first prose mention is the role ("a tester") and later ones are definite ("the tester"). After a determiner, the bare noun is used. When two people share a role in one text, the second is "another tester" and nobody becomes "the tester". Same-role lists collapse ("two testers"). Possessives keep the source's apostrophe. Sentence, bullet, table-cell and JSON-value starts are capitalised, but not after "e.g.". Identifiers, lowercase paths, `@handles`, backticked tokens and `name@` take the slug. A capitalised "Name/Title" stays prose. An all-caps name takes an all-caps role unless that would hold a handle. | Kam read the before/after of all 65 entries, the 51 role collisions and the word-names the guard declines. **List amendments at gate 2:** p13 gains a nickname, p15 a surname, and p22/p51 their lowercase spelling as a handle; 2 acronyms become `notPerson`. That brings `people_unclassified` to 0. |
| Candidate detector precision | `findPersonCandidates` counts only name-shaped tokens. A phrase holding a kept, listed or `notPerson` word is that thing. Without dictionary support, a speaker label or a sentence's first word doesn't count, and neither does a handle's bare possessive. | The first run gave 66 DB candidates, all labels, products and acronyms. A warning that always fires teaches people to ignore it. The dictionary net keeps the recall for common given names. |
| `kg_raw` | **Targeted re-extraction** of the changed sessions at the same `PROMPT_VERSION`; never patch a quote | As hostnames did. The prompt and schema are unchanged (only their inputs are redacted), so there is no bump and no 2¼ h re-run. |
| Re-extract list | `--changed-sessions` run **on the pre-backfill snapshot**, plus every `kg_raw` row with a people leak | The precedent bug: after the sweep the list is empty. `--changed-sessions` also can't see a `kg_raw`-only leak. |
| Guard location | `sync-data.sh` [6/7] **and** `push-db.sh` (on its snapshot) | This closes the `knowledge:push` bypass (verified 2026-09-21). push-db gets the hostname-only guard in S2, which closes a gap that is open today without blocking on people. People join the guard in S3, after the backfill. |
| Free pages | S3 runs `VACUUM` through better-sqlite3 with `loadVec` before the push; S6 byte-greps the DB files | Free pages keep redacted text and `.backup` ships them (verified with hostnames). The `sqlite3` CLI stays forbidden. This closes hostname-redaction's owed-VACUUM item too. |
| Byte-grep instrument (S3) | **Word-bounded** (`grep -a -c -i -w -F -f -`) over the non-`wordGuard` names. The pass condition is 0 lines for names of **5+ characters**, and every shorter-name hit is attributed by `dbstat` page ownership to a non-text structure | The literal `-F -i` substring grep can never reach 0: listed first names sit inside ordinary words (27,052 lines on the snapshot). After VACUUM (0 free pages), `-w` over all 65 spellings left 928 lines, all from 2–4-character names: 1,442 of the byte hits sat in vec0 float blocks, 45 in FTS5 segment blobs (prefix-compressed term fragments; the MATCH probe is clean), 15 in integer index pages, and 3 were fragments of longer live words cut by an overflow-page boundary (checked against the live rows). Names of 5+ characters: 0. S6's byte-greps use the same instrument. |
| FTS probe semantics (S3) | A MATCH hit fails only when its source row (rebuilt the way `src/lib/db.ts` / `kg/schema.ts` build that table) no longer holds the tokens, or the table has no known source. All 5 FTS5 tables are covered, `kg_nodes_fts` included | FTS lowercases, so a raw MATCH cannot tell a word-guarded name from the ordinary word ("will"). A hit the source explains is left to the column scan, which applies the rule with its context. The stale-index case (the one the probe exists for) still fails, as the scratch test showed. |
| Guard column coverage (S3) | `TARGETS` holds the prose columns plus 16 name-capable identifier columns (slugs, paths, keys, `chunks.section`, `meta`). The other 31 of S1's identifier columns are an explicit `IDENT_ALLOWLIST`. `--check` fails on a TEXT column in neither list | A new column cannot slip past the guard unread. Every added column was 0/0 (hosts/people) on the snapshot. |
| `--changed-sessions` scope (S3) | Includes sessions whose **`kg_raw` row** leaks, as well as their text | It is the re-extract list. On the snapshot all 80 came from session text (0 `kg_raw`-only). |
| Role strings in the graph | `ban`ned in `config/kg-overrides.json` | Otherwise "a colleague" becomes a hub joining different people: false `graph_path` answers and a shifted hybrid+graph eval. |
| Identifier columns (slugs, paths, keys, `chunks.section`) | S1 reports hits there separately; **Kam rules on each at gate 1** (rename at source, or accept) | A name in a project folder reaches every chunk header through `nameAndSlug` (`src/lib/chunking.ts:226`), which no prose seam touches. |
| Session count | **6.** The draft's 4 were split twice. | Kam, 2026-09-22. S3 keeps snapshot + seams + backfill + guard switch together, so no sync can run between wiring the seams and capturing the list. The knowledge rewrite by hand, skills and release move to S4; that gap is safe because the knowledge-sync seam already redacts the DB copy. The history rewrite (S5, interactive) is split from proof, eval and docs (S6), so an eval failure can't hold up the public-history fix. |
| `/wrapup` release | S4 bumps planning to **1.7.0**, validates, tags, and **pushes `main` + the tag to `origin` and `GITLAB`** | Kam, 2026-09-22. |
| Public GitHub repo | **Deleted and recreated** from the rewritten history, not force-pushed with a purge request | Kam, 2026-09-22. It has 0 forks, 0 PRs and an unprotected `main`, so nothing is lost and old objects really go. S5 asks again immediately before the delete. GH Archive and the events API keep old *commit messages*, which is recorded, not claimed away. **Done in S5 (2026-09-25):** `gh` needed the `delete_repo` scope (`gh auth refresh -h github.com -s delete_repo`), and the push went over HTTPS because this laptop has no GitHub SSH key. |
| Internal remote (GitHub Enterprise) | `--force-with-lease=main:<old sha>` after checking branch protection | Old SHAs stay until a site admin runs gc; that is recorded as an open item. |
| History rewrite method | `git filter-repo` on a **`git clone --no-local` in `data/people-survey/`**, never in the working repo | In the working repo filter-repo runs `reset --hard`, `remote rm origin` and rewrites `refs/remotes/*`, which breaks `--force-with-lease`. |
| History-rewrite scope | **`knowledge/**` only** (Kam, gate 1, 2026-09-25) | The survey found colleague names in only three tracked areas: `knowledge/**`, `.planning/hostname-redaction/PLAN.md` and `scripts/lab/redact-check.ts`. No commit message holds a listed name. The other two files keep their history: S2 scrubs `redact-check.ts` at HEAD, and S4 scrubs the hostname PLAN at HEAD. The out-of-scope hits S5's proof accepts are exactly those two files' history, plus `package-lock.json`, where two 2-letter handles match inside base64 integrity hashes (a false positive). |
| History rewrite transform | In-scope blobs go through `--file-info-callback` with the **TS engine's full `redactText`** (all four stages), commit messages go through `--commit-callback`, and any path containing a name is renamed. **Amended in S5 (Kam, 2026-09-25): messages get the full rule except inside git trailer lines** (`Co-Authored-By:`). Both transforms are precomputed by a tsx helper and looked up by the Python callbacks. filter-repo runs with `--prune-empty never --prune-degenerate never` | This is the approved wording, not a hand regex. `--path` would delete everything else and `--replace-text` can't do the grammar. All four stages means the knowledge history also loses the private hostnames scrubbed at source on 2026-09-20. **Trailers:** the full rule would have turned `noreply@anthropic.com` into `anthropic.example` in 63 of 66 messages. No message held a name. The 5 messages with hostnames all sit at or after the first `knowledge/` commit, so the exemption changed no extra SHAs. **`--prune-empty never`:** a commit that only scrubbed hostnames in `knowledge/` would otherwise go empty and be dropped, which would change the commit count. |
| History proof | `findLeaks` (people + hosts) over every in-scope object is 0; out-of-scope hits must match gate 1's accepted list. **As built in S5:** the out-of-scope comparison, and a second in-scope check, run **stage 4 alone on the raw text** (as `--people-files` does), because `findLeaks` reports a name inside an email as `email`. The message comparison maps old abbreviated SHAs to new ones, because filter-repo rewrites SHAs quoted in messages. A store proven clean carries over to another repo whose `--batch-all-objects` set is identical (the box, the GitHub clone) | A raw `git grep` can never reach 0: word-type names match ordinary words, and frozen paths may be out of scope. Two of gate 1's three accepted paths hold names only inside email addresses. |
| Eval rule (fixed now) | **Pass** when no paired interval for `hybrid` or `hybrid+graph` (recall@5, recall@10, MRR) against `pre-names` lies **entirely below 0**. A fail stops S6, with no re-tuning. `pre-names` runs **on S3's snapshot**, just before the backfill. | The baseline sits right next to the change, so new sessions landing between S1 and S6 don't blur it. Question vectors are cached, so it runs offline. |
| Live probes | Run inside the container or on the local dev server, **never** as `GET ?q=<name>` through the box's gateway. Copilot probes are judged on the **tool-result JSON**. | Gateway access logs would record the name. The copilot's answer echoes the question. **As built in S6:** every surface echoes the query (search box, `?q=` links, the RSC payload, a tool's "No brief for project …"), so each response is judged with the query removed in its raw, URL-encoded, `+`-joined, HTML-escaped, JSON-escaped and slug forms, then scanned with the full rule. Each remaining flag is attributed by hand. |
| Name hygiene | No real name in any committed file, session log, TRACKER entry, commit message or script output; counts only | Star indexes its own `.planning/sessions/`, and `origin` is public. Names live only in gitignored `data/people-survey/` and the list. |
| Staging | **Stage explicit paths only.** **No `/build-knowledge` run and no further `knowledge/` commits until S4.** **Never `git stash`.** **Nothing goes to `origin` before S5.** | The `/build-knowledge` run that holds names is already committed (`119c1ce`, internal remote only), so what is left to prevent is a new run writing fresh names and an early push to the public `origin`. `refs/stash` blocks filter-repo and keeps old objects alive. |
| Learning note | `docs/lab/11-name-redaction.md`, written in S6 | Repo convention. The techniques: survey-driven deny-lists versus shape rules, candidate detectors as warnings, grammar-aware pseudonymisation, free-page residue, history rewriting and what it cannot recall. |

No open decisions remain. A session that finds a genuinely new fork stops with ⛔ `Needs decision:`.

## 4. How the sessions work

Each session runs in a **fresh context window**:

1. It reads `PLAN.md`, `TRACKER.md` and its `prompts/session-N.md`, and confirms the prior session is ✅.
2. It does its work inside its Boundaries, never starting the next session's work early.
3. It runs its **Verification gate** and proceeds only on PASS.
4. It writes the session summary to `.planning/sessions/` in the format the `wrapup` skill defines (with
   `**Roadmap:** .planning/name-redaction`), updates `TRACKER.md` (row → ✅, session-log entry, open
   items), commits in one commit, and surfaces the next kickoff prompt.

If a gate fails, mark the row ⛔ with the blocker and **stop**. If the session needs a decision this plan
doesn't settle and cannot ask, mark the row ⛔ with `Needs decision: <question — options>` and **stop**.

**Human gates:**

- **S1 and S2 end on a human gate.** Their deliverable is a report Kam reads (the list, then the
  wording). An unattended run does the work, leaves the row **🟡 "report produced, awaiting Kam's
  approval"**, commits, and stops without surfacing the next prompt. The next interactive `/session`
  resumes the 🟡 row, walks Kam through the report, records his decisions and closes the row.
- **S5 is interactive only.** It rewrites history, force-pushes the internal remote, and deletes and
  recreates the public GitHub repo. Each of those needs Kam's yes at the moment it happens.
  - A headless run checks the preconditions, then marks the row ⛔ `Needs decision: run S5
    interactively — it force-pushes the internal remote and deletes and recreates the public GitHub
    repo (go ahead / internal only / not yet)` and stops.
  - It does not touch git before that.

**Name hygiene (every session):**

- Never write a real name into a committed file, session summary, TRACKER entry, commit message or
  stdout meant for logs. Use placeholders (`<Name>`, `<XX>`, `p01`) and counts.
- Names live only in the gitignored `data/people-survey/` and `config/redact-people.local.json`.
- Before committing, stage **explicit paths** (never `git add -A` or `git commit -a`), then run the
  hygiene check over the staged files:
  - S1: grep the staged files against the draft list's names and handles.
  - S2 onwards: `npm run redact -- --people-files $(git diff --cached --name-only)`.

  It must report 0.
- `knowledge/` as committed in `119c1ce` holds names. Until S4 scrubs it, don't run `/build-knowledge`,
  and don't edit or commit anything under `knowledge/`.
- Never run `git stash`, and push nothing to `origin` before S5.

**Environment:**

- LM Studio must be on :1235 (`enrich`, S3). Wanda must be reachable over the VPN (S1's LLM net, and
  S3's `embed`, `atlas` and `graph:extract`). S3 checks both **before** its snapshot. An unreachable
  service is ⛔ (environment), never a partial backfill.
- Long runs use `ctx_execute`/`ctx_batch_execute` or tail-filtered Bash, so raw output stays out of the
  context.

> **Runtime profiles.** Each session carries a `Runtime:` line (model / effort) — advice for a human running it by hand (`/model`, `/effort`) and a contract for `/autopilot`, which applies it per session. When a run makes no tracker progress autopilot classifies it first — needs a human, environment failure, yielded early, or a genuine stall — and only a stall is escalated (same model at `max`, then the next model up). Each session's log entry records the `Runtime:` it actually ran at.

## 5. The 6 sessions

### Session 1 — Discovery survey (human gate 1: the list)

**Objective:** find every candidate personal name on every surface Star can reach, and give Kam a report
and a draft list to decide from. **No data is written**: not the DB, not `knowledge/`.

**Do:**
1. **`.gitignore`** gains `config/redact-people.local.json`. Confirm with `git check-ignore`, together
   with `data/people-survey/` and `data/given-names.txt`.
2. **`scripts/people-survey.ts`** → `npm run people:survey`.
   - Flags: `--no-llm`, `--limit N`, `--concurrency N` (default 8), `--fetch-dict`.
   - Conventions: `loadLocalEnv()`, `main().catch(…)`, and a read-only DB connection with `loadVec`.
     Reuse `src/lib/llm/client.ts` (`chatComplete`, `pool`, `withRetry`), plus the Wanda endpoint and
     key the way `scripts/extract-graph.ts` gets them.
   - **It prints counts only.** Names go only into `data/people-survey/`.
3. **The nets.** Each candidate records which nets caught it.
   1. **Context patterns:**
      - "X's"
      - "with/asked/per/by/sent to/thanks to X"
      - "X said/approved/to review/will/suggested"
      - "@x"
      - "Speaker: X"
      - slash- or comma-joined name lists
      - "X and I"
   2. **Speaker labels and account names:** diarization and speaker labels, Mattermost usernames,
      `--git-sessions` subjects and branches, and email local-parts the email rule keeps.
   3. **Handles:** initials and short all-caps handles next to person verbs.
   4. **The given-name dictionary**, ignoring case. `--fetch-dict` builds `data/given-names.txt` from the
      SSA national data (the official zip, or a mirror of the same public-domain data if the zip is
      refused). The filter is common given names, and the header records the source, date and
      threshold. Dictionary-only hits that are mostly lowercase go in a separate, collapsed section, so
      the report stays readable.
   5. **Wanda `qwen3.8-27b`** over every session, asking only "list the individual people named". It
      uses a strict `json_schema`, thinking off, and concurrency 8. It is cached and resumable in
      `data/people-survey/llm-cache.jsonl`, keyed by session id, the text's sha256 and
      `SURVEY_PROMPT_VERSION`. **Treat it as a net, never as the rule.**
4. **Scope:**
   - **every TEXT column of every table** in star.db, found by schema walk (vec0 and FTS shadow tables
     skipped). Hits in *identifier* columns go in their own section: slugs, paths, `canonical_key`,
     `alias_key`, `chunks.section`
   - `atlas_clusters` and `kg_*`
   - the on-disk session sources, including any not yet ingested
   - `knowledge/**`, as committed in `119c1ce`
   - `help_content/**` and `config/kg-overrides.json`
   - **every tracked file, and every blob, path and commit message in Star's git history**, via
     `git rev-list --all`
   - a flag on the tracked `lab/lora/results/*`
5. **The report**, `data/people-survey/report.md` plus `candidates.json`.
   - **One row per candidate:** occurrences per surface, the nets that caught it, 2–3 sample sentences,
     a proposed class and a proposed role and slug. Rows are ranked by evidence (number of nets, and
     capitalised mid-sentence use).
   - **Proposed classes:** real person / **Kam** (keep) / persona / public figure or author / **eponym
     or term of art** / not a person.
   - **Other sections:**
     - Kam's spellings, for the `keep` list
     - the handles
     - the `wordGuard` candidates
     - identifier and path hits, each needing a rename-or-accept ruling
     - role collisions, where two people would get the same definite role in one text
     - **every tracked file and commit that holds a candidate**, with a proposed history-rewrite scope.
       The minimum is `knowledge/**`. The likely additions are `.planning/hostname-redaction/PLAN.md`,
       `scripts/lab/redact-check.ts`, `.planning/name-redaction/PROMPT.md`, Star's
       `.planning/sessions/*` and `lab/lora/results/*`.
6. **A draft `config/redact-people.local.json`** in the §2 schema. `keep` includes every spelling of
   Kam's, including the `gitAuthors` local-parts.
7. **CLAUDE.md**: fix the stale "Star doesn't index itself" gotcha. Star indexes itself, and its
   session logs are ingested.

**Boundaries:**
- No writes to `data/star.db`, and no edits to `knowledge/`, `src/`, any seam, `redact.ts`,
  `sync-data.sh` or `push-db.sh`.
- Don't run `ingest`, `sync`, `embed` or `enrich`.
- No real name in anything committed. Stage explicit paths; no `/build-knowledge`, no `knowledge/` edits.

**Verification gate:**
- `data/people-survey/report.md` and `candidates.json` exist, and every candidate row has nets,
  samples, a class and a role.
- **Net 5 covered every session:** the number of cached replies for the current text hashes equals
  `SELECT COUNT(*) FROM sessions`. If Wanda was unreachable, the row is ⛔ (environment).
- `data/given-names.txt` exists with its header.
- The draft list parses, every `people[]` entry has names, role and slug, and `keep` holds Kam's
  spellings.
- `git check-ignore -q` succeeds for the list, `data/people-survey/` and `data/given-names.txt`.
- `data/star.db`'s md5 is unchanged since the session started, and `git diff --stat -- knowledge/` is
  unchanged.
- `npx tsc --noEmit && npm run lint` are clean. The hygiene grep over the staged files returns 0.
- **Human gate 1:** Kam decides every ambiguous row, approves the roles, rules on each identifier and
  path hit, and sets the history-rewrite scope. The row stays 🟡 until he has.

**Runtime:** fable / max — recall is the whole job: a name no net catches ships, and the only check is
Kam reading the report.

### Session 2 — The engine, the lab and the wording report (human gate 2: the wording)

**Objective:** a reviewable people rule, plus a dry-run report of its wording that Kam can approve.
**No data is written, and `npm run sync` behaves exactly as before.**

**Do:**
1. **`src/lib/redact-people.ts`**, as in §2: `compilePeople`, `redactPeople`, `findPeopleLeaks` and
   `findPersonCandidates`.
2. **`src/lib/redact.ts`**: add `RedactOptions.people`, stage 4 in `redactText`, and people leaks in
   `findLeaks`. Without `people`, output is byte-identical.
3. **`scripts/lib/redactor.ts`**, as in §2. The missing-list error names the file, says it is
   gitignored and local, and says how to restore it.
4. **`scripts/lab/redact-people-check.ts`** → `npm run lab:redact-people`, using fictional names only
   and following `scripts/lab/redact-check.ts`'s `Case[]`/✓✗ shape. Cases:
   - possessives, sentence start, full name before first name, and name lists
   - identifiers and paths, `@handle`, and a name inside the JSON `changes`
   - case-sensitive handles against the Tailwind `lg:` and prose "lg"
   - the word-names Will, Mark, May, Grace, Hope and Bill ("May 2026", "Will run", "Mark as done")
   - Kam kept in every spelling
   - emails before people
   - every `compilePeople` refusal: a role containing a name, an overlap, a `keep` collision
   - **idempotence** over every case input, and `findLeaks(redactText(s)).length === 0`
5. **Scrub `scripts/lab/redact-check.ts:185-186`**: swap the real-looking first name and the
   personal-looking gmail fixture for fictional ones. `lab:redact` must stay 125/125.
6. **`scripts/redact.ts`:**
   - a people section in `--report` (per name × column, with before/after prose samples), covering
     every current `TARGETS` column plus `atlas_clusters` and `sessions.branch`, `knowledge/`, and the
     on-disk sources
   - the machine lines `people_leaks=<n>` and `people_unclassified=<n>`, printed **after** the existing
     `leaks=` and `unclassified=`, whose meaning does not change
   - a role-collision list
   - **`--people-files <path…>`** (files and directories): listed names plus the detector, exiting
     non-zero on a listed name
7. **`scripts/push-db.sh`**: run `STAR_DB_PATH="$SNAP" npm run --silent redact:check` on the snapshot
   before the rsync, and exit 1 with a clear message on a leak. The check is **hostname-only at this
   point**, so it closes the `knowledge:push` bypass without blocking on people.
8. **Dry run:** write the wording report over the whole DB, `knowledge/` and the sources to
   `data/people-survey/wording-report.md`.

**Boundaries:**
- No seam changes: `ingest`, `knowledge-sync`, `enrich`, `atlas`, `extract-graph`, `norm.ts`.
- No `sync-data.sh` change.
- `redact:check` keeps its hostname-only verdict, and `leaks=`/`unclassified=` keep their meaning.
- No DB or `knowledge/` writes. No real name committed.

**Verification gate:**
- `npm run lab:redact-people` passes in full. `npm run lab:redact` is 125/125, and `npm run lab:kg-norm`
  passes.
- `compilePeople` accepts the approved list (the report runs).
- The wording report exists, and every listed entry has before/after samples or "0 occurrences".
  `people_unclassified=<n>` is printed.
- `npm run redact:check` exits with the same code as before S2. `data/star.db`'s md5 is unchanged, and
  so is `git diff --stat -- knowledge/`.
- **Guard in push-db:** on a scratch copy with an injected *hostname*, `redact:check` against it exits
  1. Show this without shipping: run the check block alone, or stub the rsync.
- `npx tsc --noEmit && npm run lint` are clean. The hygiene check over the staged files returns 0.
- **Human gate 2:** Kam reads the before/after prose and approves the wording. The row stays 🟡 until he
  has.

**Runtime:** fable / max — an over-broad match (Will, May, Mark) silently rewrites 1,100+ records; the
lab cases and Kam's reading are the only guards.

### Session 3 — Seams, backfill, guard, push

**Objective:** the DB is clean of every listed name, the write path keeps it clean, the guard blocks a
listed name on every push path, and the clean DB is on the box.

**Do, in this order:**
1. **Environment first.** LM Studio answers on :1235 (`/api/v0/models`), and Wanda answers `<endpoint>/models`
   with the key. Otherwise the row is ⛔.
2. **Snapshot before any code changes:** `sqlite3 data/star.db ".backup data/people-survey/pre-backfill.db"`.
   Then, on the snapshot:
   - Run the **baseline eval**: `STAR_DB_PATH=…/pre-backfill.db npm run eval -- --label pre-names`.
   - Record `kg_nodes`/`kg_edges` counts and the maximum node degree.

   From here until step 6, **nothing runs `ingest` or `sync` against `data/star.db`.**
3. **The seams**, as in §2 (1–6):
   - `branch` in `redactParsed` and on the git path.
   - `lab:kg-norm` gains people cases, with fictional names.
4. **The guard:**
   - `TARGETS` gains `atlas_clusters.label`/`.description`, `sessions.branch`, and the identifier columns
     from S1's schema walk minus an explicit allowlist, applying gate 1's rulings.
   - `SWEEPABLE` gains `branch`.
   - `--sweep --apply` calls `rebuildFts`.
   - `--check` adds the people stage and the per-name FTS5 MATCH probes. This switches on **after** the
     backfill, so `sync` never runs half-wired.
   - `--changed-sessions` and `--stale-enriched` use the people rule.
   - `sync-data.sh`'s step-1 block parses `people_unclassified=` and WARNs with context, still
     pushing.
5. **`config/kg-overrides.json`** `ban`s every role string from the list. Then **capture the re-extract
   list on the snapshot**, now that `--changed-sessions` is people-aware:
   `STAR_DB_PATH=data/people-survey/pre-backfill.db npm run --silent redact -- --changed-sessions`, plus
   every session whose `kg_raw` row holds a people leak. Save the ids to
   `data/people-survey/reextract-ids.txt`. It must be non-empty whenever S2's wording report showed
   session hits.
6. **The backfill**, with the ids from step 5:
   ```
   npm run ingest                                   # the sweep: every row with a source
   npm run redact -- --sweep --apply                # rows with no source (incl. branch), then rebuildFts
   npm run redact -- --stale-enriched --apply && npm run enrich
   npm run knowledge:sync                           # the seam redacts the DB copy; files are S4's job
   npm run embed                                    # hash-reconciled; chunks_fts rebuilt whole
   npm run atlas -- --relabel                       # labels written through the redacting seam
   npm run graph:extract -- --force --sessions "$(paste -sd, data/people-survey/reextract-ids.txt)"
   rm -f data/kg-embed-cache.sqlite && npm run graph:build -- --report-merges   # read merges; add splits
   ```
7. **VACUUM** through better-sqlite3 with `loadVec` (a small `node -e`/tsx one-off, never the `sqlite3`
   CLI), then `PRAGMA wal_checkpoint(TRUNCATE)`. Confirm that a byte-grep of `data/star.db` for the
   listed names, fed on stdin (`grep -a -c -i -F -f -`), returns 0.
8. `npm run redact:check && npm run push:db`. push-db's own guard now includes people.

**Boundaries:**
- `knowledge/**` files are not edited (that is S4), and nothing under `knowledge/` is staged.
- No skill edits and no `cc-star-skills` changes.
- No `PROMPT_VERSION` bump. Never patch a `kg_raw` quote.
- No `git stash`, and no push to `origin`.

**Verification gate:**
- `npx tsc --noEmit && npm run lint` are clean. `lab:redact` is 125/125, and `lab:redact-people` and
  `lab:kg-norm` pass in full.
- **Guard tests on a scratch copy** (`STAR_DB_PATH`), following the method in
  `.planning/sessions/2026-09-20-redaction-seams-backfill-guard.md`:
  - An injected listed name makes `redact:check` exit 1, and the push is skipped.
  - An injected listed name only in `sessions_fts` makes the FTS probe exit 1.
  - An unlisted name-shaped token gives `people_unclassified > 0` while `redact:check` exits 0.
  - With the list file renamed, `ingest`, `redact:check` and `push-db` each fail loudly, naming the
    file.

  Nothing from the scratch copy ships.
- On `data/star.db`, `redact:check` exits 0. `redact:report` prints `leaks=0` and `people_leaks=0`, and
  `people_unclassified=<n>` is recorded as a count.
- A second `npm run ingest` changes no rows, and `npm run embed -- --plan` prints `pending=0`.
- The byte-grep of `data/star.db` returns 0.
- All `graph:build` self-checks pass. `kg_nodes`/`kg_edges` are within ~2% of the snapshot, and no
  role string is a node. Any larger move is explained in the log.
- `push:db` exits 0. The hygiene check over the staged files returns 0.

**Runtime:** opus / max — the wiring is specified, but the backfill is a lossy, pipeline-wide run that
ends by shipping.

### Session 4 — Knowledge at source, skills and the `/wrapup` release

**Objective:** the checked-in knowledge base reads naturally with no names, and the two writers that
create prose (`/build-knowledge`, `/wrapup`) are told not to name people.

**Do:**
1. **`knowledge/**/*.md`:**
   - Start from HEAD's `knowledge/` (the run committed in `119c1ce`), which is kept.
   - Rewrite by hand, by role, every file that names a person. This is **not** a blind regex; it should
     read naturally.
   - `npm run redact -- --people-files knowledge/` must report 0 listed names, and every candidate
     either triaged or a false positive.
2. **`.claude/skills/build-knowledge/SKILL.md`**: the rule, the self-check before step 6 (`:85`), the
   backstop note, and the `knowledge:push` comment fixed (`:97`).
3. **`~/_PRJ/cc-star-skills`:**
   - The `/wrapup` rule goes into `## Rules` (`:89-92`) and the summary template's guidance, phrased for
     any user. Section names are unchanged.
   - Bump planning to **1.7.0** in both version files, then run `claude plugin validate plugins/planning`
     and `claude plugin tag plugins/planning`.
   - Commit `SKILLZ-01: Add the no-names rule to /wrapup (planning v1.7.0)`.
   - `git push origin main refs/tags/planning--v1.7.0`, and the same to `GITLAB`.
4. **`.dockerignore`** gains `knowledge` and `docs`: the image reads knowledge from the DB, and
   `help_content/` stays.
5. **`help_content/*.md`**: if S1 found a name there, rewrite it by role. It ships on S6's deploy. (S1 found none.)
   **`.planning/hostname-redaction/PLAN.md`** at HEAD: one line lists two colleagues' email addresses as examples.
   Replace them with fictional ones (a forward edit; gate 1 left its history out of S5's scope).
6. **`CLAUDE.md`** gotchas:
   - the local list file and its hard error
   - `people_leaks` blocks while `people_unclassified` warns ("a new name is `unclassified` until
     approved")
   - `push-db.sh` runs the guard
   - VACUUM through better-sqlite3 only
   - the dictionary file
   - never point `COPILOT_MODEL` at the fused LoRA model
7. `npm run knowledge:push` (it is guarded now).

**Boundaries:**
- No seam or guard changes; those are S3's and already in place.
- No history rewrite, and no push to Star's `origin`.
- `lab/lora/**` is untouched.

**Verification gate:**
- `--people-files knowledge/ help_content/ .planning/hostname-redaction/PLAN.md` reports 0 listed names.
- `knowledge:push` exits 0, and `redact:check` exits 0.
- `git diff --stat -- knowledge/` shows only intended files. A `git diff` read of the rewritten
  paragraphs confirms they read naturally, recorded in the log without quoting names.
- **In cc-star-skills:**
  - `claude plugin validate` passes.
  - The `planning--v1.7.0` tag exists locally and on both remotes (`git ls-remote --tags`).
  - `origin/main` and `GITLAB/main` equal HEAD.
- `npx tsc --noEmit && npm run lint` are clean. The hygiene check over the staged files returns 0.
- **All of `knowledge/` is now committed**, and `git status` is clean apart from ignored files.

**Runtime:** opus / high — careful prose editing plus a specified release; the self-check and the guard
catch a missed name.

### Session 5 — History rewrite (interactive only)

**Objective:** no commit in Star's history holds a listed name in the scope Kam set at gate 1. The
internal remote, the box and GitHub carry only the rewritten history.

**Do:**
1. **Headless?** Then check the preconditions only, and stop with the ⛔ `Needs decision:` row in §4.
2. **Preconditions:**
   - S4 is ✅, and `git status --porcelain` has no tracked changes.
   - `git stash list` is empty and there are no tags.
   - Record the old `main` sha, and `git ls-remote` for both remotes.
3. **Backup:** `git clone --mirror . data/people-survey/star-pre-rewrite.git`.
4. **Rewrite a `git clone --no-local` at `data/people-survey/rewrite/`:**
   - Run `git filter-repo --force` with a `--file-info-callback`. It passes in-scope blobs through a
     small tsx helper that applies `redactText` with the people rule (all four stages), and leaves
     out-of-scope blobs byte-identical.
   - Use a `--commit-callback` (same transform) for commit messages. Rename any path that contains a
     name.
   - The rewrite uses the approved list, never a hand regex.
5. **Prove it on the rewritten clone:**
   - The commit count is unchanged.
   - `git diff <old HEAD tree> <new HEAD tree> --stat` touches only in-scope paths.
   - `findLeaks` (people + hosts) over every in-scope object (`git cat-file --batch-all-objects`) is 0.
     Out-of-scope hits equal the accepted list from gate 1.
   - No commit message holds a listed name.
   - `lab:redact` and `lab:redact-people` pass when run against the rewritten clone's copies of those
     files. Point `tsx` at them from the working repo; the clone doesn't need a `node_modules`.
6. **Internal remote (GitHub Enterprise):**
   - Check branch protection. If it would reject the push, the row is ⛔ `Needs decision`.
   - **Ask Kam.** Then run `git push --force-with-lease=main:<old sha> <remote> main` from the rewritten
     clone.
   - Fetch `RUNA` too, since it has the same URL.
7. **The box:**
   - Save its local changes as a patch (`git -C ~/_Dev/star diff > …`), **not** a stash.
   - `git fetch && git reset --hard <remote>/main`, then re-apply the patch.
   - Delete `.git/ORIG_HEAD` and `.git/FETCH_HEAD`, then run
     `git reflog expire --expire=now --all && git gc --prune=now`.
   - The listed names are 0 over the box's `git cat-file --batch-all-objects` in scope, fed on stdin.
   - The site still returns 200.
8. **Public GitHub:**
   - **Ask Kam again, immediately before.**
   - Record the repo's settings: description, visibility, topics.
   - `gh repo delete playgit/star`, then `gh repo create playgit/star` with the same settings.
   - Push the rewritten `main`.
   - A fresh clone from GitHub passes the step-5 proof.
9. **Realign the working repo:**
   - Fetch the rewritten `main` from the scratch clone and `git reset --hard` to it.
   - Re-set `refs/remotes/*` by fetching each remote.
   - `git reflog expire --expire=now --all && git gc --prune=now`.
   - The step-5 proof passes here too.
10. **Delete** `data/people-survey/star-pre-rewrite.git` and `rewrite/` once 6–9 are verified.
11. **Record in TRACKER open items:**
    - GitHub Enterprise keeps old SHAs until a site admin runs gc.
    - GH Archive and the events API keep old commit messages.
    - Every other clone must re-clone.
    - The SHAs quoted in older session logs are now stale.

**Boundaries:**
- Only the paths in gate 1's scope change content, plus any renamed path.
- Nothing else in the tree differs.
- No DB work.

**Verification gate:** Steps 5, 7, 8 and 9 all pass:
- the history proof, on the rewritten clone and again in the realigned working repo
- the box clone clean after gc, with the site up
- a fresh GitHub clone clean
- the internal remote at the rewritten head

The mirror backup is deleted only after all four pass. If Kam declines a push, the row is ⛔
`Needs decision:`, and the mirror is kept.

**Runtime:** opus / max — irreversible and public; the steps are specified and an object-level proof
checks them, but a wrong scope or a clobbered box clone is costly.

### Session 6 — Proof on every surface, eval, docs

**Objective:** show that every listed name is gone from every reachable surface, measure what redaction
cost retrieval, and write it up.

**Do:**
1. **Zero-hit proof**, written to `data/people-survey/proof.md` (names inside, gitignored). The committed
   log gives counts only.
   - Every listed name and variant × every `TARGETS` column, `atlas_clusters`, `kg_*`, `chunks.text`
     and the identifier columns.
   - **Every FTS5 table** (MATCH per name).
   - `data/kg-resolution.json` and `data/kg-embed-cache.sqlite`.
   - `COUNT(vec_chunks) = COUNT(chunks)`.
   - A **byte-grep of `data/star.db`**, after `wal_checkpoint(TRUNCATE)`.
   - Graph shape: no role string is a node, and the maximum degree is within reason of S3's snapshot.
2. **Stray copies:**
   - Delete `.next/standalone/data/star.db`, and `data/people-survey/pre-backfill.db` once step 5 is
     done.
   - List every other `*.db`/`*.sqlite` under the repo; the expected answer is none besides
     `data/star.db` and the kg cache.
3. **Live checks** on `STAR_RETRIEVE_API=1 npm run dev` (it lands on :3001):
   - `/search` in keyword, semantic and hybrid modes, `/api/retrieve` and `npm run search`, for each
     name.
   - The copilot asked "who is <name>?" and "who reviewed <thing>?". **Judge the tool-result JSON, not
     the answer.**
   - `get_project_brief`, `search_knowledge`, `graph_neighbours` and `entity_timeline` on a name, and
     `/graph`.
4. **The box:**
   - Run `docker builder prune -af`, **then** `npm run deploy`. That rebuilds with the new
     `.dockerignore` and ships any `help_content` fix.
   - Inside the container, a `node -e` better-sqlite3 count per name must be 0, with names fed on stdin.
     Byte-grep `~/_Dev/star/data/star.db` there too.
   - Remove any stray `data/star.db.new`.
   - **No `?q=<name>` through the gateway.**
5. **Eval after:** `npm run eval -- --label post-names --compare eval/results/<pre-names file>`, under
   §3's rule. Also report how many sessions were added since the baseline.
6. **Unclassified candidates:**
   - Every candidate known at gate 1 must be classified.
   - Candidates from sessions ingested since then become an open item (count only), not a block.
7. **Docs:**
   - `docs/lab/11-name-redaction.md`: the six-section template of `.planning/embeddings-graph-lora/PLAN.md`
     §4, with fictional names only.
   - `docs/lab/README.md`: the row, "The arc" and the glossary.
   - `CLAUDE.md`: the history-rewrite and LoRA-exception notes.
   - A `README.md` line.

**Boundaries:**
- No rule or list changes. A name found here means ⛔ plus a return to S3's recipe for that surface.
- No re-tuning of search. `eval/questions.jsonl` is untouched.

**Verification gate:**
- `proof.md` shows 0 everywhere, including both byte-greps.
- The live checks show no listed name in any hit or tool result.
- The in-container counts are 0, and `deploy` succeeded.
- The eval rule passes. **A fail is ⛔, with the numbers reported.**
- Every gate-1 candidate is classified.
- `npx tsc --noEmit && npm run lint` are clean. The hygiene check over the staged files returns 0.

**Runtime:** opus / high — mostly mechanical checks under a pre-fixed eval rule; the judgement is in
reading the proof and writing the note.

## 6. File map

| File | Session | Change |
|---|---|---|
| `.gitignore` | S1 | + `config/redact-people.local.json` |
| `scripts/people-survey.ts`, `package.json` (`people:survey`) | S1 | new |
| `CLAUDE.md` | S1, S4, S6 | stale self-index line; operating gotchas; rewrite and LoRA notes |
| `src/lib/redact-people.ts`, `scripts/lib/redactor.ts`, `scripts/lib/people-report.ts` | S2 | new (the report helper keeps names off stdout: ids and counts only, detail to a gitignored file) |
| `scripts/lab/redact-people-check.ts`, `package.json` (`lab:redact-people`) | S2 | new |
| `src/lib/redact.ts` | S2 | `RedactOptions.people`, stage 4, `redactSpans` (hostname tables untouched) |
| `scripts/redact.ts` | S2, S3 | people report and `--people-files` (S2); TARGETS, SWEEPABLE, FTS probes, rebuildFts, people in check (S3) |
| `scripts/lab/redact-check.ts` | S2 | three fixtures made fictional (still 125/125) |
| `scripts/push-db.sh` | S2, S3 | guard on the snapshot; honours `STAR_DB_PATH` (S2); refuses up front without the list (S3) |
| `scripts/{ingest,knowledge-sync,enrich,atlas,extract-graph}.ts`, `src/lib/kg/norm.ts`, `scripts/lab/kg-norm-check.ts`, `scripts/lib/redactor.ts` (`peopleRuleOrExit`) | S3 | seams; each writer checks the list before it opens the DB |
| `scripts/sync-data.sh` | S3 | `people_unclassified` WARN |
| `config/kg-overrides.json` | S3 | role strings banned |
| `knowledge/**/*.md` | S4 | rewritten by hand, by role |
| `.claude/skills/build-knowledge/SKILL.md` | S4 | rule, self-check, backstop note |
| `~/_PRJ/cc-star-skills/…/wrapup/SKILL.md`, both version files | S4 | rule; planning 1.7.0 |
| `.dockerignore`, `help_content/*.md` (if hit) | S4 | exclude `knowledge`, `docs`; scrub |
| git history (gate-1 scope), GitHub repo | S5 | rewritten; recreated |
| `docs/lab/11-name-redaction.md`, `docs/lab/README.md`, `README.md` | S6 | new / extended |
| `eval/results/<date>-pre-names.json`, `-post-names.json` | S3, S6 | new (ids and question text only) |
| **Local only, never committed:** `config/redact-people.local.json`, `data/given-names.txt`, `data/people-survey/**` | S1+ | the list, dictionary, survey, reports and proof |
| **Unchanged:** `src/lib/parse-session.ts`, `eval/questions.jsonl`, other repos' session sources, `lab/lora/**` (bar a gate-1 rewrite scope), `PROMPT_VERSION`, fusion defaults | — | frozen |

## 7. Verification (end to end)

- **Code:** `npx tsc --noEmit && npm run lint`. `lab:redact` is 125/125; `lab:redact-people` and
  `lab:kg-norm` pass in full.
- **The guard in both directions:**
  - A listed name blocks the push. So does one hidden only in an FTS table.
  - An unlisted name warns and ships.
  - A missing list fails every writer, `check` and `push-db` loudly.
  - `knowledge:push` is guarded.
- **Steady state:** a second `ingest` changes nothing, and `embed --plan` prints `pending=0`.
  `redact:check` exits 0, and `redact:report` prints `leaks=0` and `people_leaks=0`.
- **Every surface is 0** (S6's `proof.md`): every column, every FTS5 table, the kg files, the DB bytes
  locally and on the box, the container, and stray copies removed.
- **Git:** the object-level proof passes on the working repo, the internal remote, the box and a fresh
  GitHub clone.
- **Live:** `/search` (3 modes), `/api/retrieve`, `npm run search`, and the copilot's tool results
  show no listed name.
- **Eval:** the pre-fixed rule passes against `pre-names`.
