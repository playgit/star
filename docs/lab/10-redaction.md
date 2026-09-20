# 10: Redaction — scrubbing hostnames out of a corpus that is already derived

> Written in Session 2 of `.planning/hostname-redaction`, extended in Session 3. Engine:
> `src/lib/redact.ts`. Tooling: `scripts/redact.ts` (`npm run redact:report` / `redact:check`),
> `scripts/lab/redact-check.ts` (`npm run lab:redact`). Seams: `scripts/ingest.ts`,
> `scripts/knowledge-sync.ts`, `src/lib/kg/norm.ts`. Guard: `scripts/sync-data.sh` step 6.

## What & why

Star holds no Person entities, on purpose (note 06). The graph's extractor drops any name or quote
carrying an email or a `user@host` before it is stored, because a portfolio dashboard has no
business remembering who did what to whom. **Hostnames were the hole in that rule.** The same
corpus that carefully forgets `kam@kamstar.net` happily stored `kampoc.gsq.internal`,
`wanda-gpu-2.lat.internal.ru.com` and three clients' production domains — in session prose, in the
chunks, in the vectors built from those chunks, in the graph's quoted evidence, and in the copy of
`star.db` that rsyncs to a box on the internal network every time anyone runs `npm run sync`.

The interesting part is not "write a regex". It is that **the corpus is four layers of derived
data**, and the text is the only layer a human ever edits.

### Three things people call redaction

They are not the same operation and they fail differently.

| | what it does | `wanda-gpu-2.lat.internal.ru.com` becomes | what it costs |
|---|---|---|---|
| **Suppression** | drop the record | the whole session vanishes | the portfolio loses 166 of 1,128 sessions |
| **Redaction** | blank the span | `[redacted]` | three DNS-cutover sessions become unreadable; every distinct host collapses to one string |
| **Pseudonymisation** | swap for a stable stand-in | `wanda-gpu-2.internal.example` | the stand-in is *not* reversible here, and a reader must know it is a stand-in |

Star pseudonymises, and the choice is forced by what the corpus is *about*. One session is titled
"Swap the DNS alias to `tm.expertsplus.ai` while `transmeet.kamstar.net` stays live". Blank both
and the session says "swap the DNS alias to `[redacted]` while `[redacted]` stays live" — a record
of a decision with the decision removed. Map both to one placeholder and it is worse than
unreadable, it is *wrong*: it now claims the two names were the same name.

So the replacement has to preserve exactly two properties: **distinctness** (two different hosts
stay two different strings) and **shape** (a URL stays a URL, a JSON string stays parseable). That
is `tm.client-a.example` and `transmeet.personal.example`. The `.example` TLD is RFC 2606 reserved,
so a pseudonym can never accidentally resolve to somebody's real machine — which a cute
placeholder like `internal.local` absolutely can.

Distinct client letters (`client-a` … `client-g`) are the same argument one level up. Sessions
exist whose whole content is the difference between two client domains; collapsing them into one
`client.example` erases the subject of the session.

### Deny-list or allow-list: who pays for each mistake

This is the real design decision, and it is not a wash.

- An **allow-list** (rewrite every dotted token unless it is known-safe) fails *closed*: a new
  client domain is caught on its first appearance. It pays for that with false positives, and in
  this corpus the false positives are enormous. The last-label histogram over every text column:
  11,466 tokens ending `.md`, 9,994 ending `.ts`, 6,458 ending `.py`, 123 `llama.cpp`, 68
  `gx10-meet.service`, 62 `window.confirm`, 26 `chrome.storage.sync`. An allow-list corrupts
  technical prose at scale and the damage is silent — nobody proofreads 1,128 records.
- A **deny-list** (rewrite only what is listed) fails *open*: a domain nobody thought of ships.
  It pays nothing in false positives.

Star takes the deny-list and buys back the failure mode: every dotted token whose last label is a
real TLD but which matches no table is reported as **`unclassified`**, with its surrounding prose.
That is the third output of `npm run redact:report`, and it is what makes a deny-list livable — a
new client domain surfaces on the next sync, next to the ingest that introduced it, instead of
slipping through silently for a year. The guard also refuses to be clever: `unclassified` is
*reported*, never rewritten.

Which way a rule should fail depends on who pays. Here the reader pays for a false positive
(corrupted prose, permanently, in a lossy one-way transform) and only the laptop's owner pays for a
false negative (one more domain to classify, caught by the report). That asymmetry is what picks
the instrument — not a general principle that "security should fail closed".

### The last label is the discriminator, not the shape

The shape `word.word` is useless in a software corpus: `llama.cpp`, `window.confirm`,
`asyncio.run`, `schema.prisma`, `env.production`, `app.kubernetes.io/name` and
`docker-push.client-b.example` are all the same shape. What separates them is the **last label**,
because a hostname's last label must be a TLD and a code identifier's last label is a method, a
file extension or a property. Over the whole corpus only ~90 distinct strings end in a real TLD
position — small enough to read by eye, which is what made the human gate at the end of Session 1
possible at all.

It is not free. `socket.io`, `kubernetes.io`, `cert-manager.io` and `monitoring.coreos.com` are
real TLDs on things that are not hosts, and `BeatAction.link` (a field on a `SceneRef`) is a `.link`
that is pure code. Those go in `EXEMPT_DOMAINS` — 53 entries, each one read individually. That is
the honest cost of the last-label rule: a small hand-maintained exemption list, paid once.

### The order of the passes is the rule

`redactText` runs **emails → hosts → IPs**, and the order is load-bearing:

```
git@git.internal.ru.com   →  git@git.internal.example     (a readable ssh remote)
kam@kamstar.net           →  [email]                      (a person)
```

Both are `local@domain` with a private suffix. The email pass looks at the *local part*: `git`,
`admin`, `root`, `noreply`, `bot`, `ci` and three more are service words, so the pass declines to
consume the address and leaves the domain to the host pass, which pseudonymises it in place.
Anything else is a person, and the whole token becomes `[email]`. Reverse the two passes and every
ssh remote in the corpus turns into `[email]`.

Each pass claims the spans it edits, so a later pass never edits inside an earlier one's — which is
why the `10.107.32.41` inside an already-replaced span is not re-examined, and why
`test@example.com` (a fixture) survives whole instead of having its domain rewritten underneath it.

### Idempotence is a property, not a test

`redactText(redactText(s)) === redactText(s)` has to hold, because the sweep is *re-running
ingest*, and ingest runs on every sync for ever. It holds by construction rather than by luck:
`[email]` and `[ip]` contain no `@` and no dot, so no pass matches them again; and every pseudonym
ends in `.example`, which `EXEMPT_DOMAINS` classifies **exempt** — the rule is explicitly taught to
recognise its own output as something to leave alone. `npm run lab:redact` asserts it over all 117
case inputs anyway, because "by construction" is a claim.

### The invalidation cascade — why one text edit costs a pipeline run

This is the part that generalises past redaction. Star's DB is four layers deep, each derived from
the one above:

```
.planning/sessions/*.md            the only layer a human edits
        │ ingest (redact here)
        ▼
  sessions / projects / knowledge  ── enrich ──▶ headline, value_bullets, tagline, overview
        │ chunking, sha256(text) → chunks.text_hash
        ▼
  chunks ───────────────────────────────────▶ chunks_fts  (contentless BM25)
        │ embedBatch
        ▼
  vec_chunks  (2,560-d float32)
        │ UMAP + k-means
        ▼
  atlas_points / atlas_clusters

  sessions ──▶ kg_raw (quoted evidence) ──▶ kg_nodes / kg_aliases / kg_edges / kg_mentions
```

Change one word of one session's text and every arrow below it is stale. Concretely, for the 166
sessions this rule touched:

| layer | how it reconciles | what it cost here |
|---|---|---|
| `sessions` | `ON CONFLICT(file_path) DO UPDATE` — ingest rewrites unconditionally | 1.2 s |
| enrich-owned columns | *nothing detects this* — `enrich` only reads `enriched_at IS NULL` | see below |
| `chunks` | `sha256` of the text, compared per `${kind}:${ref}:${section}:${seq}` | 329 of 5,825 changed |
| `vec_chunks` | the changed chunks re-embed; the rest are untouched | 329 requests, 10 s |
| `atlas_*` | **no reconcile — rebuilt from scratch**, UMAP is not incremental | 8 s, whole map |
| `kg_raw` | the stored quote must be verbatim, so a changed quote is now *invalid* | 166 re-extractions |
| `kg_*` | `graph:build` re-resolves everything from `kg_raw` | ~85 s (cache deleted) |

Two rows there are the interesting ones.

**The enriched columns have no hash.** `headline`, `value_bullets`, `tagline`, `overview` and
`category` are written by a 26B model and, by repo rule, owned by `enrich` — ingest is forbidden
from touching them (CLAUDE.md). Nothing compares them against the text they were generated from, so
a redacted session keeps a headline generated from the *unredacted* text. That is why
`scripts/redact.ts` has a `--stale-enriched` mode: it finds the enrich-owned columns that still
hold a leak and, with `--apply`, NULLs `enriched_at` on exactly those rows so the next `npm run
enrich` redoes those and only those. In this corpus that was **2 rows** — most headlines never
quoted a hostname — which is the difference between a 40-second step and re-enriching 166 sessions.

**A quote is only evidence if it is verbatim.** `kg_raw` stores, per relation, a quote the model
copied out of the session, and `verifyQuote` checked it against that session's text. Redact the
text and 67 of those quotes are no longer substrings of anything. There is no way to patch them —
rewriting a stored quote to match would make it a quote of something nobody said, which is the one
property the whole graph rests on. They have to be re-extracted from the redacted source. The
alternative (bumping `PROMPT_VERSION`, which re-extracts all 1,128) costs 2¼ hours for 962 sessions
whose text did not change and whose rows would then no longer be comparable with the old ones.

### Where the rule is enforced: four seams, one guard

A rule that lives in a script anyone can forget to run is not a rule. This one is in the write
path, which inverts the relationship between the `.md` files and the DB: **the source files keep
their real hostnames and the DB becomes a clean derived artifact**, so re-ingesting *is* the sweep.
That also avoids commits in 25 unrelated repos for zero privacy gain — the `.md` files never leave
the laptop; `star.db` does.

1. `scripts/ingest.ts` — between `parseSession` (frozen) and `extractTech`, so tech extraction sees
   the same text the DB will hold.
2. `scripts/ingest.ts` — the `--git-sessions` path: commit subjects become titles, changed paths
   become `changes[].path`.
3. `scripts/ingest.ts` — the result of `describeFromMarkdown`. Deliberately *after* its
   credential/blob filter, not inside it: that filter only skips whole lines, and only before the
   paragraph starts, so a hostname inside the paragraph it keeps passes straight through.
4. `scripts/knowledge-sync.ts` — `title` and `content`, so the next `/build-knowledge` regeneration
   is clean without a second human pass.

Plus `src/lib/kg/norm.ts`, where `hasPersonalData` now also asks `findLeaks` for private hits —
defence in depth, and the one place it can still fire is a model *inventing* a hostname that was
never in the text.

The guard is `npm run redact:check`: `findLeaks` over every text column of every table, exit 1 on
anything. `scripts/sync-data.sh` runs it as **step 6, immediately before `push:db`** — the last
point at which the DB is still only on the laptop. Unlike the embed and graph steps, which degrade
gracefully when Wanda is unreachable, this one does not degrade: it reports, skips the push, and
exits 1. The check and the redactor share `scan()`, so they can never disagree about what counts.

### The gap the model missed

"Re-ingesting is the sweep" is true for every row with a source file. It is false for a row whose
source is **gone**. `matomo` and `matomo-tags` were deleted from `~/_Dev` after they were ingested;
ingest walks the disk, so their rows are never revisited, and `projects.name` kept
`Matomo (formerly Piwik) - matomo.org` where no number of re-ingests could reach it. One row — and
it would have held the guard shut for ever.

`npm run redact -- --sweep [--apply]` is the instrument for exactly that class: it rewrites the
ingest-owned text columns in place. Not the enrich-owned ones (`--stale-enriched` invalidates those
so the model redoes them properly) and not `chunks` or `kg_*`, where editing text without
recomputing `text_hash` would leave a vector describing a string that no longer exists. On a row
the write path *does* reach it is a no-op, because the seam already produced that exact result.

The general lesson: "the pipeline regenerates everything" is a claim about the pipeline's *inputs*,
and it is only true while every row still has one.

## Predict

Answer before running anything.

1. **The blast radius.** PROMPT.md's first instinct was a broad dotted-name regex, and it estimated
   752 of 1,128 sessions. The suffix rule touched 166. Before reading §1, write down which of the
   two you would have guessed, and then: what does a factor of 4.5 between "looks like a host" and
   "is a host" tell you about the corpus?
2. **Where the leaks concentrate.** After `npm run ingest` re-swept every session, 960 leaks
   remained in `data/star.db`. Rank these five by how many of those 960 they held:
   `sessions.summary`, `chunks.text`, `kg_raw.json`, `knowledge.content`, `projects.name`. Then run
   the tally in **Try 2**.
3. **The enriched columns.** 166 sessions changed text. How many of their `headline` /
   `value_bullets` pairs do you expect to contain a hostname — 5? 50? 150? Your answer is a claim
   about what a value-language model does with an infrastructure detail.
4. **Idempotence.** `redactText` is claimed idempotent by construction. Name the one table entry
   that makes it true, and construct the input that would break it if that entry were deleted.
5. **The guard's failure mode.** `npm run sync` runs `redact:check` before the push. If the check
   fails, should the script exit 0 or non-zero — and should it still run the LM Studio teardown?
   Both halves have a right answer; say why.

### Answers

1. **166**, and the factor of 4.5 says the corpus is *code*, not prose. Three quarters of what
   looks like a hostname is `llama.cpp`, `window.confirm`, `schema.prisma`, `wrangler.jsonc` — and
   the broad regex would have rewritten every one of them, in a one-way transform, in 752 records
   nobody was going to re-read. That number is the argument for the whole last-label design.
2. `chunks.text` (574) ≫ `kg_raw.json` (198) > `kg_mentions.quote` (101) > `knowledge.content` (9)
   > `projects.name` (1), and `sessions.summary` is **zero** — the sweep fixed it. The shape of that
   list *is* the cascade: everything left is downstream of a table that was already clean, and the
   one exception (`projects.name`) is the orphaned row the model missed.
3. **2.** Enrich writes value language — "cut deploy time from 40 minutes to 4" — and infrastructure
   hostnames almost never survive into that register. Worth knowing before you budget an
   LM Studio pass for 166 sessions: measure the stale set, don't assume it.
4. `.example` in `EXEMPT_DOMAINS`. Delete it and `internal.example` classifies `unclassified`, which
   is harmless — but `robo.ru.com`'s `hash` mode would re-hash its own output, so
   `h7f3a.client-c.example` becomes a *different* digest on every pass. The fixed point is the
   whole game.
5. **Non-zero, and yes run the teardown.** Non-zero because a sync that did not ship is not a
   success and anything wrapping it (cron, `Star.command`) must be able to tell. Teardown anyway
   because leaving a 15 GB model resident is a real cost that has nothing to do with why the push
   was blocked — so `sync-data.sh` sets a flag, finishes the run properly, and exits 1 at the end.

## Try

1. **Watch the passes fight over one string.** Offline, no DB:
   ```bash
   npx tsx -e 'import {redactText,findLeaks} from "./src/lib/redact";
     for (const s of ["git@git.internal.ru.com", "kam@kamstar.net", "test@example.com",
                      "https://tm.expertsplus.ai/v1/chat", "10.107.32.41:8000", "v1.2.3.4",
                      "llama.cpp needs window.confirm", "app.kubernetes.io/name"])
       console.log(s.padEnd(32), "->", redactText(s));'
   ```
   Five of the eight are unchanged. For each of those five, say which pass decided to leave it —
   the email pass declining, an exempt domain, an exempt IP, the left guard on `IPV4_RE`, or no
   match at all. Then check yourself with `findLeaks`, which reports the rule name.

2. **Tally the leaks by column** (this is Predict 2's answer):
   ```bash
   npx tsx -e 'import Database from "better-sqlite3"; import {findLeaks} from "./src/lib/redact";
     const db=new Database("data/star.db",{readonly:true});
     for (const [t,cols] of Object.entries({sessions:["summary","title","headline"],
         chunks:["text"], kg_raw:["json"], kg_mentions:["quote"], knowledge:["content"],
         projects:["name"]})) {
       let n=0; for (const r of db.prepare(`SELECT ${cols.join(",")} FROM ${t}`).all() as any[])
         for (const c of cols) if (typeof r[c]==="string") n+=findLeaks(r[c]).length;
       console.log(String(n).padStart(5), t); }'
   ```
   Run it now (it should print zeros) and then against the pre-redaction snapshot with
   `STAR_DB_PATH`. The difference between the two runs is the cascade, in one table.

3. **Break the guard on purpose.** Never on `data/star.db`:
   ```bash
   S=$(mktemp -d); sqlite3 data/star.db ".backup $S/x.db"
   sqlite3 $S/x.db "UPDATE sessions SET summary = summary || ' deployed to kampoc.gsq.internal' WHERE id = (SELECT MIN(id) FROM sessions);"
   STAR_DB_PATH=$S/x.db npm run redact:check; echo "exit=$?"
   ```
   Now predict what `npm run sync` does with that DB before you read step 6 of
   `scripts/sync-data.sh`. Then add a second row that leaks and confirm the check still prints only
   the first ten.

4. **Find the next unclassified domain.** `npm run redact:report | sed -n '/^Unclassified/,$p'`.
   It should be empty today. Add a plausible new client domain to one session's summary on a
   scratch copy and re-run — it appears with its surrounding prose and is *not* rewritten. That
   two-step (surface, then classify by hand) is the deny-list's entire safety mechanism; decide for
   yourself whether you would trust it on a corpus 100× this size.

5. **Cost the cascade yourself.** On a scratch copy, change one word in one session's `.md`, run
   `npm run ingest` then `npm run embed -- --plan`, and read `pending=<n>`. Now work out from that
   number how many of the 5,825 chunks a *single* edited session owns, and why the 166-session
   sweep moved only 329.

6. **Ask what it cost the search.** This is the measurement the whole exercise is answerable to —
   a redaction that quietly wrecked retrieval would be a bad trade, and the only way to know is the
   yardstick that existed before the change:
   ```bash
   npm run eval -- --no-save --compare eval/results/2026-09-19-graph.json   # before redaction
   npm run eval -- --rrf-k 60 --weights 1,1 --no-save \
     --compare eval/results/2026-09-20-star-indexed.json                    # the fusion change alone
   ```
   **The measured answer (2026-09-20 — Session 2 re-embedded the 329 chunks the rule rewrote, and
   Session 3 added Star's own 155; the index went 5,767 → 5,985):**

   | | hybrid recall@5 | recall@10 | MRR |
   |---|---|---|---|
   | redaction + indexing Star | −0.03 [−0.07, +0.00] | · [−0.02, +0.01] | · [−0.01, +0.00] |
   | then `--rrf-k 10 --weights 1,3` | +0.13 [+0.05, +0.22] | +0.02 [+0.00, +0.06] | +0.02 [−0.03, +0.08] |

   Redaction moved retrieval by nothing anyone can measure; a fusion knob nobody had turned moved
   it by four times as much in the other direction. Before you read that as "redaction is free",
   ask the sharper question: **which questions *could* it have broken?** The set has two that name
   the GPU server — q04 (`the 25 GbE link on wanda-gpu-2`) and q34 (`the wanda GPU server`). Both
   scored rr 1.00 / recall@10 1.00 before *and* after, because both use the **bare label**, which
   the rule deliberately leaves alone (PLAN §3). Now predict what those two questions would score
   if bare labels were redacted too, then check yourself: `npm run search -- "wanda-gpu-2"`.

## Quiz

<details>
<summary>1. Why is <code>.example</code> the replacement TLD rather than <code>.internal</code> or <code>.corp</code>?</summary>

RFC 2606 reserves `.example` (with `.test`, `.invalid`, `.localhost`) precisely so it can never be
registered or resolve. A pseudonym that *can* resolve is worse than the original: it points a reader
— or a script that scrapes the dashboard — at a machine belonging to somebody who has nothing to do
with any of this. `.internal` would also collide with the `.internal` catch-all in
`PRIVATE_SUFFIXES`, so the rule would consume its own output.
</details>

<details>
<summary>2. Why does the email pass have a list of <em>generic local parts</em> instead of just redacting every <code>local@domain</code>?</summary>

Because `git@git.internal.ru.com` is not a person, it is an ssh remote, and `[email]` would destroy
a command someone might need to read. The nine generic words (`git`, `admin`, `root`, `user`,
`noreply`, `bot`, `test`, `ci`, …) mark an address as a *role*, so the pass declines it and lets the
host pass pseudonymise the domain in place. Everything else is treated as a person and the whole
token goes. The failure mode is safe in the direction that matters: an unlisted role name is
over-redacted, never under-redacted.
</details>

<details>
<summary>3. <code>kg_raw</code> holds a quote that is now not a substring of the session text. Why can it not simply be rewritten with <code>redactText</code>?</summary>

It can, and that is exactly what the plan refused. The graph's whole evidentiary claim is "this
quote appears verbatim in that session", checked by `verifyQuote` at extraction time. Rewriting a
stored quote produces a string that verifies against the new text but that no model ever extracted
and no human ever wrote — evidence manufactured to fit. Re-extracting from the redacted source
keeps every stored quote a real quote of the real stored text. (The *dropped* relations are
different: those are already-rejected records kept for debugging, so `dropR` redacts them before
storing — they are not evidence of anything.)
</details>

<details>
<summary>4. Bare labels — <code>kampoc</code> ×101, <code>wanda-gpu-2</code> ×154 — survive the rule. Is that a bug?</summary>

It is a recorded decision with a stated cost (PLAN §3). Rewriting them would fight the deliberate
`seeds` in `config/kg-overrides.json` (`wanda-gpu-2`, `devserver`), rename the machine used
throughout `CLAUDE.md`, and invalidate eval questions q04 and q34, which ask about "the 25 GbE link
on **wanda-gpu-2**". A bare label is also far less identifying than an FQDN: it resolves nowhere and
names no organisation. The honest framing is that the rule is FQDN-only *by choice*, revisitable
later with a named bare-label list — not that bare labels are safe in general.
</details>

<details>
<summary>5. Why does the guard sit before <code>push:db</code> rather than after <code>ingest</code>?</summary>

Both, actually — but they do different jobs. After ingest it is **advisory**: the DB legitimately
holds stale derived rows at that point (chunks not yet re-hashed, `kg_raw` not yet re-extracted), so
failing there would block every sync mid-pipeline. Before `push:db` it is a **hard gate**, because
that is the moment the artifact stops being local. The rule is: warn where the state is expected to
be dirty, block where it is expected to be clean.
</details>

<details>
<summary>6. <code>npm run redact -- --changed-sessions</code> returns nothing after the sweep. Why, and what does that break?</summary>

It reports the sessions whose text *would change if the rule were applied now* — and after `npm run
ingest` has redacted them, the answer is correctly zero. It is a **pre-sweep** measurement. The
backfill recipe in PLAN §5 pipes it into `graph:extract --sessions` *after* the ingest, where it
yields an empty list and silently re-extracts nothing. Capture it before the sweep, or recover it
from a snapshot with `STAR_DB_PATH`. The general shape of the bug: a "what would change" query used
as a worklist after the change has already happened.
</details>

<details>
<summary>7. Deny-list vs allow-list: give the one-sentence rule for choosing.</summary>

Pick the direction whose *mistakes* land on whoever can detect and fix them. Here a false positive
silently corrupts prose for every future reader of a one-way transform, while a false negative costs
the laptop's owner one classification decision that the `unclassified` report hands them
automatically — so deny-list plus a triage report. Flip the asymmetry (say, exporting to a third
party with no report and no second chance) and the answer flips with it.
</details>

<details>
<summary>9. Redaction rewrote 329 chunks and their vectors. Why is "the eval barely moved" the <em>expected</em> result rather than a lucky one — and what would have had to be true for it to move a lot?</summary>

Because the rule rewrites **identifiers**, and an embedding of a 400-word chunk is dominated by
everything else in it. Swapping `kampoc.gsq.internal` for `devserver.internal.example` changes a few
tokens of a passage whose subject — a deploy, a TLS route, a container restart — is untouched, so
the vector moves a little and its neighbours almost never reorder. BM25 is the leg that *could*
have suffered, because it matches the literal token; it didn't, because the questions were written
in the language a person would use, not in FQDNs.

It would have moved a lot in two cases. If the rule had **collapsed** distinct hosts onto one
pseudonym, chunks about different machines would become mutual near-duplicates and q04-style
questions would start returning the wrong server — which is exactly why `robo.ru.com` hashes
instead of dropping site codes, and why `subdomains: keep` exists. And if it had redacted **bare
labels** (`wanda-gpu-2`, `kampoc`), it would have deleted the literal string two of the 45
questions are built on. That second one was a recorded decision, not luck: PLAN §3 chose to keep
bare labels *because* the eval and `config/kg-overrides.json` depend on them, and this note's
measurement is the receipt.
</details>

## Read

- RFC 2606, *Reserved Top Level DNS Names* (1999), and RFC 6761 §6.5. Two pages. Take from it: why
  `.example` exists at all, and that `.test` / `.invalid` / `.localhost` are reserved for different
  jobs — the choice of placeholder TLD is a protocol decision, not a stylistic one.
- Sweeney, *k-anonymity: a model for protecting privacy* (2002). Take from it: the quasi-identifier
  argument — that removing the obvious identifier is not the end, because a combination of
  non-identifying fields re-identifies anyway. Star's version: bare `wanda-gpu-2` plus "25 GbE" plus
  a date is arguably more identifying than the FQDN was. This note's rule does not solve that, and
  saying so is the point.
- Narayanan & Shmatikov, *Robust De-anonymization of Large Sparse Datasets* (2008). Take from it:
  what auxiliary information does to a pseudonym. It is the reason "pseudonymised" is not a synonym
  for "anonymous", and the reason the tracker records what was *accepted*, not just what was fixed.
- The GDPR's Article 4(5) definition of pseudonymisation, and Recital 26. Take from it: in law,
  pseudonymised data is still personal data — the obligation does not end at the substitution. A
  useful corrective to the feeling that a rewrite has finished the job.
- Google's [Cloud DLP transformation types](https://cloud.google.com/sensitive-data-protection/docs/transformations-reference)
  (redaction, masking, crypto-hashing, format-preserving substitution). Take from it: the same
  taxonomy this note opens with, plus the cases Star does not need — deterministic encryption when
  you want reversibility, format-preserving when a downstream system validates the field.

## Walk me through it

> "I'm learning data redaction and pseudonymisation on a derived corpus. Read
> `docs/lab/10-redaction.md` and the files it points to (`src/lib/redact.ts`, `scripts/redact.ts`,
> `scripts/lab/redact-check.ts`, the four seams in `scripts/ingest.ts` and
> `scripts/knowledge-sync.ts`, `hasPersonalData` and `dropR` in `src/lib/kg/norm.ts`, and step 6 of
> `scripts/sync-data.sh`). Walk me through it one concept at a time: start with why the last label
> of a dotted token is the discriminator and what the histogram of last labels in this corpus looks
> like, then the three tables and what `classifyDomain` does with a name in none of them, then
> `scan()` — the email/host/IP ordering, the claimed-span mechanism, and the residual pass and why
> it exists — then idempotence and the exact table entry that guarantees it. Then move to
> enforcement: the four write-path seams and why each is where it is, the difference between the
> advisory report after ingest and the hard gate before the push, and what `--sweep` is for. Finish
> with the invalidation cascade: `text_hash` → vectors → UMAP → `kg_raw`, which layers reconcile
> themselves, which do not, and why re-extracting 166 sessions was chosen over bumping
> `PROMPT_VERSION`. Ask me to predict before you reveal, show me the exact code, and quiz me at the
> end. Don't change any files."
