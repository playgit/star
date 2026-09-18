---
slug: sessions-and-search
title: Sessions and search
order: 3
---

## What a session is

A session is one dated unit of work on a project. Its **headline** is a one-line statement of
the value delivered; **value bullets** list the concrete things shipped or decided. The
**summary** and **changes** hold the underlying detail. Session detail lives at
`/sessions/<id>`.

## Browsing by date

Every date with activity has a page at `/day/<YYYY-MM-DD>` listing all sessions worked on that
day across projects. The Overview contribution graph links into these day pages.

## Searching

The Search page (`/search`) searches sessions, projects and knowledge docs (project briefs,
cross-project theme write-ups, the FAQ) and ranks them in one list. Chips narrow the list to one
kind, and you can scope a search to a single project. Each result shows the passage that matched
best, with your words highlighted where they appear, and badges that say why it ranked.

## Search modes

A toggle above the results picks the mode:

- **Hybrid** (the default) runs keyword and semantic search together and merges their rankings.
- **Semantic** matches meaning rather than words, so a plain-English question, a synonym or a
  typo still finds the work: "who spoke when in a meeting" finds the diarization sessions.
- **Keyword** matches your words literally, and partial words count ("auth" finds
  "authentication"). Use it for exact names, file paths and error messages.

Semantic search always returns its closest matches, even when nothing matches well, so the bottom
of a semantic list can be only loosely related.

## Reading the result badges

The badges under each result say why it ranked. Hover one for an explanation.

- `BM25 #3`: third in the keyword ranking. `BM25 —` means no keyword match in the top 60.
- `VEC #1 (0.60)`: first in the vector ranking, with a cosine similarity of 0.60 to the query.
  `VEC —` means it was not among the 60 chunks nearest in meaning.
- `RRF 0.0325`: the fused hybrid score. The highest possible, 0.0328, means first in both lists.
- `§ decisions`: the part of the item that matched best.

## Similar sessions and projects

A session page ends with **Similar sessions**, and a project page shows **Similar projects**:
the six items whose embeddings are closest to this one's card (a session's headline and value
bullets, or a project's tagline, tech and overview). The percentage is their cosine similarity.
The closest work usually scores 60–80%, while two unrelated sessions score about 35%. The list
is computed from stored embeddings, so it works even when the embedding service is unreachable.
The copilot can do the same: ask it "what is similar to this session?".

## How search works under the hood

Every session, project and knowledge doc is cut into chunks: a session's card, summary,
decisions, remaining work and changes; a project's card; each section of a knowledge doc. Each
chunk has an embedding, a list of 2,560 numbers that encodes its meaning.

A search runs two retrievals over the chunks. The keyword one is SQLite FTS5 with BM25 ranking:
any of your words may match, and rare words count most. The vector one embeds your query with
the same model and finds the chunks whose embeddings are nearest by cosine similarity, from a
sqlite-vec index inside Star's database. Hybrid mode merges the two ranked lists with
reciprocal-rank fusion (RRF): a chunk scores 1/(60 + rank) in each list it appears in, so one
that both lists rank highly beats one that only a single list likes. Each session, project or doc
then ranks by its best chunk.

Your query is embedded by a service on the internal network. When that service can't be reached,
semantic and hybrid searches fall back to keyword results, and a notice above the results says so.
