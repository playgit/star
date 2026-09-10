"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { loadMoreSessions } from "@/app/latest-actions";

/**
 * Appends further pages of the "Latest work" list as the reader reaches the end. `children`
 * is the server-rendered first page; every page after it is fetched through a server action
 * that returns rendered nodes, so `SessionItem` never has to exist on the client.
 */
export function InfiniteSessions({
  children,
  initialCount,
  pageSize,
}: {
  children: ReactNode;
  initialCount: number;
  pageSize: number;
}) {
  const [pages, setPages] = useState<ReactNode[]>([]);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  const sentinel = useRef<HTMLDivElement | null>(null);
  // Held in a ref, not state: the observer fires again before a re-render would land, and a
  // stale `loading` would let two requests claim the same offset and duplicate rows.
  const loading = useRef(false);
  const offset = useRef(initialCount);

  const loadMore = useCallback(async () => {
    if (loading.current || done) return;
    loading.current = true;
    setFailed(false);
    try {
      const { nodes, done: finished } = await loadMoreSessions(offset.current, pageSize);
      offset.current += pageSize;
      setPages((prev) => [...prev, nodes]);
      if (finished) setDone(true);
    } catch {
      // Leave the sentinel in place so scrolling past it retries.
      setFailed(true);
    } finally {
      loading.current = false;
    }
  }, [done, pageSize]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || done) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMore();
      },
      { rootMargin: "400px" } // start fetching before the reader hits the bottom
    );
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore, done]);

  return (
    <>
      {children}
      {pages}
      {!done ? (
        <div ref={sentinel} className="px-4 py-3 text-center text-xs text-ink-3">
          {failed ? "Couldn’t load more — scroll to retry." : "Loading…"}
        </div>
      ) : null}
    </>
  );
}
