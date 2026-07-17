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

## Searching sessions

The Search page (`/search`) runs full-text search over session titles, summaries, headlines,
and change descriptions. Results are ranked by relevance and show a highlighted snippet of the
matching text. You can scope a search to a single project.

## Browsing by date

Every date with activity has a page at `/day/<YYYY-MM-DD>` listing all sessions worked on that
day across projects. The Overview contribution graph links into these day pages.

## How search works under the hood

Search uses SQLite FTS5 with prefix matching, so partial words match (searching "auth" finds
"authentication"). It is keyword search, not semantic search — use concrete terms from the work
itself.
