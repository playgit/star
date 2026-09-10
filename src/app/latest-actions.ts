"use server";

import type { ReactNode } from "react";
import { SessionItem } from "@/components/cards";
import { getRecentSessions } from "@/lib/queries";
import { createElement, Fragment } from "react";

/**
 * Next page of the home page's "Latest work" list, returned as already-rendered nodes rather
 * than JSON: `SessionItem` is a server component that renders markdown, so handing back JSX
 * reuses it verbatim and keeps the markdown rendering (and the DB row) on the server.
 */
export async function loadMoreSessions(
  offset: number,
  pageSize: number
): Promise<{ nodes: ReactNode; done: boolean }> {
  // Over-fetch by one to learn whether a further page exists without a second COUNT query.
  const rows = getRecentSessions(pageSize + 1, offset);
  const page = rows.slice(0, pageSize);
  return {
    nodes: createElement(
      Fragment,
      null,
      page.map((s) => createElement(SessionItem, { key: s.id, session: s, showProject: true }))
    ),
    done: rows.length <= pageSize,
  };
}
