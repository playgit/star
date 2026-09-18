# Session: Similar items on every detail page + hybrid copilot retrieval (roadmap Session 4)

**Date:** 2026-09-18
**Branch:** main
**Roadmap:** `.planning/embeddings-graph-lora`

## Summary

The vectors are now visible in the product and inside the copilot, and both are live on the
devserver.

- **Similar items.** Every session page ends with **Similar sessions** and every project page
  shows **Similar projects**: the six nearest items by card vector, with the cosine similarity as a
  percentage badge. Hovering the badge explains the number, calibrated on this corpus: unrelated
  sessions score ≈ 35%.
  - `SimilarBlock` (`src/components/Similar.tsx`) calls `similarItems`, which reads stored vectors
    and makes no network call.
  - The block renders nothing when there is no vector index.
- **The copilot's search tools run hybrid search.** Their parameter schemas are unchanged.
  - `search_sessions` returns, for each session, the section that matched and a ≤ 500-character
    excerpt of the matched chunk.
  - `search_knowledge` returns the matched **section** of up to five docs (≤ 1,500 characters),
    not whole docs.
  - The new `find_similar` tool wraps `similarItems`, so the copilot and the page give the same
    list.
  - `runTool` is async. It awaits each tool inside its existing try/catch, and the SSE route awaits
    it.
- **Help docs.** The stale docs were rewritten: the search help, which used to say search is "not
  semantic", the injected basics primer, the copilot's `/search` page description, and a new
  "Similar work" chip.
- **Lab note.** `docs/lab/02` gained the similar-items / copilot material: What & why, Try 5,
  Quiz 6–7, and the walkthrough prompt.
- **Deploy.** The code went out with `npm run deploy`. The box already had the vectors, so no push
  was needed.

**Verification gate (all PASS):**

- **Lab note:** `docs/lab/02-*.md` is extended (What & why, Try 5, Quiz 6–7, walkthrough).
- **Pages:**
  - `/sessions/212` shows 6 similar sessions (601, 595, 464, 763, 607, 600 at 70–65%), none of
    them itself.
  - `/projects/nexusos` shows 6 similar projects (ai-registry, RISE-TWS, PLUTO, RISE-interactive,
    hermes-agent, summit at 65–61%).
  - A scratch copy of the DB with `vec_chunks` dropped (served `STAR_READONLY=1`): both pages
    return 200 without the block, and `/search` shows the "vector index not loaded" notice.
- **Copilot (dev, Wanda `chat` model), driven through the real SSE route:**
  - "What work touched diarization?" → three `search_sessions` rows ("search_sessions: 20
    sessions"). The answer had 26 links, among them `/sessions/601`, `/sessions/599` and
    `/sessions/762`.
  - On session 212's page, "What is similar to this session?" → `find_similar`, labelled "Finding
    similar work: session 212". The answer listed the same 6 sessions, in the same order, as the
    page. Also checked in the real drawer through Playwright via the new "Similar work" chip; no
    console errors.
  - "What does the knowledge base say about transmeet?" → `search_knowledge: 5 results`. It
    returned sections, not whole docs: two briefs' "What it is", a theme section and an FAQ
    entry.
- **After `npm run deploy`:**
  - `curl -sk '…:3050/search?q=diarization&mode=semantic' | grep -c 'VEC #'` = 2 matching lines.
    The page has 60 `VEC #` strings, and the results line reads "30 results · semantic".
  - Hybrid gives "30 results · hybrid" with no fallback notice, so the container embeds queries
    through Wanda.
  - The box copilot answered find_similar for 212 (6 sessions, 13 links) and an LDAP question
    through `search_sessions` (`{"count":20,"mode":"hybrid",…}`).
  - `docker logs star-web-1` shows no sqlite-vec warning. Similar blocks match dev on the box.
- `npx tsc --noEmit && npm run lint` clean, and `npm run build` clean.

## Changes

- `src/components/Similar.tsx` (new): `SimilarBlock({kind, id, limit=6})`, a server component.
  - Sessions reuse `SessionItem` (showProject, with the similarity badge in the new `aside` slot).
  - Projects are a 1/2/3-column grid of compact cards (name, fork label, `CategoryBadge`, badge,
    tagline).
  - The heading's action reads "closest in meaning".
  - The tips carry measured calibration (unrelated sessions ≈ 35%, projects ≈ 45%).
- `src/app/sessions/[id]/page.tsx`: the block is mounted after "Remaining work", before the bottom
  `SessionNav`.
- `src/app/projects/[slug]/page.tsx`: the block is mounted between "Activity" and "Sessions",
  because nexusos has 181 sessions and anything below them is buried.
- `src/lib/copilot/tools.ts`:
  - `impls` may return promises, and `runTool` is `async` with `return await impl(args)` inside the
    try/catch.
  - `search_sessions` → `search(q,"hybrid",{kinds:["session"],project,limit:20})`, with result
    `{count, mode, notice?, sessions:[{id,title,date,project,headline,section,snippet}]}`.
  - `search_knowledge` → `search(q,"hybrid",{kinds:["knowledge"],limit:5})`, with result
    `{count, mode, notice?, results:[{slug,kind,title,project,section,content}]}`. A shrink loop
    lowers the per-section budget by 100 until the JSON fits `RESULT_CAP`, so the fifth doc isn't
    dropped.
  - `find_similar` resolves a session by id, or a project by slug or id. It errors when the index
    is missing, and returns `{kind, source, note, similar:[…]}` with 2-decimal `similarity`.
  - `summarizeResult` gains a `find_similar` line ("6 similar sessions"). The `find_similar`
    schema is added, and the top-level descriptions of `search_sessions` and `search_knowledge` now
    say "by keyword and by meaning". Parameter schemas are byte-identical.
- `src/app/api/copilot/chat/route.ts`: `await runTool(name, args)` and
  `TOOL_LABELS.find_similar`. `labelFor` renders "session 212" / "project nexusos" for
  find_similar.
- `src/lib/copilot/prompt.ts`: `find_similar` in the READ tier, and `search_knowledge` "returns
  the section…". A note says the two searches are semantic + keyword and always return their
  closest matches, so snippets should be checked before citing. One routing line for "similar /
  related / what else is like this".
- `src/lib/search.ts`: `excerpt(text, q, max)` produces plain text ≤ max. It uses
  highlightSnippet's window, unmarked, around the query's words, else `leadText`. Also added
  `chunkBody(chunkId)` (header stripped) and a private `clipText`.
- `src/lib/chunking.ts`:
  - `knowledgeSections(content)` is the single source of chunk section naming: "intro",
    heading, "Heading (2)".
  - `knowledgeSectionText(content, section)` looks a section up by that name.
  - `knowledgeChunks` uses them. `npm run embed -- --dry-run` shows 5,767 unchanged, 0 changed.
- `src/components/cards.tsx`:
  - `SessionItem` gains an `aside` prop, rendered at the end of the title line.
  - `Badge` is exported with an `end` prop (adds `.tip-end`).
  - The private `knowledgeSection` is replaced by `knowledgeSectionText`. The old one stripped
    " (2)" and returned the *first* section of that name, which was wrong for repeated headings.
- `src/app/globals.css`: `.tip-end:hover::after { left:auto; right:0; transform:none }`. A
  right-end badge's tip now opens leftwards instead of running off the page.
- `src/components/copilot/context.ts`: `/search` is now "the search page (hybrid keyword +
  semantic … sessions, projects and knowledge docs); use search_sessions / search_knowledge". It
  used to say "the session search page".
- `src/components/copilot/suggestions.ts`: a "Similar work" chip on session pages.
- `src/lib/copilot/knowledge.ts`: a doc comment on `searchKnowledge`, which is no longer used by
  the copilot. It is kept as the doc-level keyword baseline for Session 5's eval.
- `help_content/sessions-and-search.md`: rewritten into sections: Searching, Search modes, Reading
  the result badges, Similar sessions and projects, and How search works under the hood.
- `help_content/basics.md`: the injected primer now says search is by keyword and meaning, and
  that detail pages list similar work (block 1,636 / 1,800 chars).
- `help_content/the-copilot.md`: mentions finding similar work and plain-English search.
- `docs/lab/02-hybrid-search-and-rrf.md`:
  - header note;
  - two What & why paragraphs (similar items; the copilot runs the same engine);
  - Try 5 (page vs copilot, card vs centroid with real numbers);
  - Quiz 6 (why sections) and Quiz 7 (`EVIDENCE_ITEM_CAP` on whole docs);
  - the walkthrough prompt now includes `Similar.tsx` and `tools.ts`.
- `docs/lab/README.md`: index row 02 marked complete. Glossary: "Item-to-item similarity" and
  "Centroid".
- `CLAUDE.md`: the copilot tools use `search()` and `runTool` is async. `similarItems` makes no
  embedding call. `search_knowledge` returns sections. The `.tip-end` convention is documented.
- `README.md`: the page map lists similar sessions/projects, and the architecture notes the
  copilot's hybrid tools.
- `.planning/embeddings-graph-lora/{TRACKER,PLAN}.md`: row 4 ✅, the session log, and
  PLAN §1/§2 facts.

## Decisions & Rationale

- **Card strategy in both the page and `find_similar`** → the copilot's answer agrees with the page
  (verified: the same six, in the same order). Card vs centroid is measured, not debated, and is
  left to the lab (Try 5):
  - overlap is 2/6 for session 212, 4/6 for 562 and 5/6 for 773;
  - for 212 the centroid's #1 is 762 "Parakeet + pyannote spike" (0.765), because the card
    carries enrich's generic outcome language while the summary carries the technical subject.
- **`search_sessions` keeps `limit: 20` and ≤ 500-char snippets, and lets `serializeResult` trim
  the tail.**
  - Real payloads are 12–14 KB raw, so the top 10–12 sessions survive `RESULT_CAP` with
    `truncated: true`.
  - Budgeting the snippets so all 20 fit leaves ~70 characters each (20 × ~330 chars of base
    fields is 6.6 KB), which is useless. The top-ranked hits with real context serve the model
    better, and the tail of a hybrid list is the weakest part.
- **Snippet = excerpt around the query's words, not the chunk's first 500 characters.** A summary
  chunk runs up to ~2,900 characters, and its matched words are often past 500. The excerpt uses
  the same fold/prefix logic as the highlight. With no word match (semantic-only), it falls back to
  the opening.
- **`search_knowledge` content keeps markdown when the section fits** (median section 629 chars;
  21 of 153 sections are > 1,500, including all 9 theme sections). Otherwise it becomes plain text
  around the query. The shrink loop guarantees five results fit `RESULT_CAP`. Real payloads were
  4.4–6.9 KB, so it never fired in tests; it is a guard.
- **Section naming lives in `chunking.ts`.** The index and every reader (the `/search` details,
  the copilot) share one function. The dry-run proved the refactor byte-identical, and it fixes the
  repeated-heading lookup.
- **Top-level tool descriptions updated, parameter schemas untouched.** "Full-text search"
  contradicted the prompt's new "hybrid" note. The plan freezes *parameter* schemas.
- **`find_similar` result details.**
  - Project entries use `last_session` rather than `date`, because a bare date on a project is
    ambiguous.
  - Entries also carry `headline` and `category`.
  - A `note` gives the measured calibration.
  - When the item has no embedding, it returns `similar: []` with an explanatory note, not an
    error.
- **Forks stay in "Similar projects", labelled "fork".** The page's own "related" links already
  include forks. 9 of 114 projects are forks.
- **No abort signal into `runTool`.** The prompt specifies `runTool(name, args)`. Passing the
  route's abort would log a misleading "embedding service unreachable" warning on every Stop, and
  the waste it saves is at most one embedding call (~0.4 s).
- **Two commits** (code, then deploy, then summary), as in Session 1: `scripts/deploy.sh` ships
  HEAD and refuses a dirty tree.

## Remaining Work

- **Pre-existing SSE quirk (not introduced here, not fixed):** after a client Stop, the route's
  `finally` calls `enqueue("data: [DONE]")` on a cancelled stream.
  - `controller.enqueue` after `cancel()` throws `TypeError: Invalid state: Controller is already
    closed` (verified in Node 25). The `finally` block therefore throws, and the IIFE's promise
    rejects unhandled.
  - The 10 s heartbeat can hit the same throw in the window before `clearInterval`.
  - Suggested one-line fix, for Kam to approve since the route is frozen: wrap `controller.enqueue`
    in `enqueue` with `try { … } catch { closed = true; }`. Events are unchanged while the stream
    is open.
  - Not reproduced end-to-end in Next.
- **Session 5 knobs surfaced here:**
  - `search_sessions.count` is always 20 for hybrid, because semantic never says no; a similarity
    floor would make it mean "matches".
  - `changes`-section hits give file-list snippets (e.g. 601: "app.py experiments/meeting.m4a …");
    consider `EMBED_SECTIONS` without `changes`.
  - card vs centroid is worth an eval column (`--strategy`).
- Next: **Session 5 (Eval harness + quantisation labs)**, run at opus / max. It needs Kam to
  validate the drafted question set.

## Resumption Context

Key files to review when picking this up:
- `src/lib/copilot/tools.ts` (`search_sessions`, `search_knowledge`, `find_similar`, `runTool`)
- `src/lib/search.ts` (`search`, `similarItems`, `excerpt`, `chunkBody`)
- `src/components/Similar.tsx`, `src/components/cards.tsx` (`SessionItem` `aside`, `Badge end`)
- `src/lib/chunking.ts` (`knowledgeSections`, `knowledgeSectionText`)
- `docs/lab/02-hybrid-search-and-rrf.md` (Try 5, Quiz 6–7)
- `.planning/embeddings-graph-lora/prompts/session-5.md`

Suggested opening prompt for next session:
> "Run `/session` for `.planning/embeddings-graph-lora` — Session 5 (eval harness + quantisation
> labs). Sessions 1–4 are ✅: hybrid search, similar items and the copilot's hybrid tools are live
> on the devserver. Read PLAN.md §1–§4 and the Session 4 log in TRACKER.md first."
