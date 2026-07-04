export interface SessionChange {
  path: string;
  description: string;
}

export interface ParsedSession {
  date: string | null;
  slug: string;
  title: string;
  branch: string | null;
  commit: string | null;
  summary: string | null;
  changes: SessionChange[];
  decisions: string | null;
  remainingWork: string | null;
  resumption: string | null;
  wordCount: number;
}

const DATE_RE = /^(\d{4}-\d{2}-\d{2})/;

/**
 * Parses the /wrapup-style session summary format:
 *   # Session: <Title>
 *   **Date:** YYYY-MM-DD  /  **Branch:** ...  /  **Commit:** ...
 *   ## Summary / ## Changes / ## Decisions & Rationale / ## Remaining Work / ## Resumption Context
 * Hand-written outliers fall back to: title from first H1 (or filename slug),
 * whole body as summary.
 */
export function parseSession(fileName: string, content: string): ParsedSession {
  const base = fileName.replace(/\.md$/, "");
  const dateMatch = base.match(DATE_RE);
  const slug = dateMatch ? base.slice(dateMatch[1].length).replace(/^-/, "") : base;

  const h1 = content.match(/^#\s+(.+)$/m);
  const rawTitle = h1 ? h1[1].trim() : slugToTitle(slug);
  const title = rawTitle.replace(/^Session:\s*/i, "").trim() || slugToTitle(slug);

  const meta = (key: string): string | null => {
    const m = content.match(new RegExp(`\\*\\*${key}:?\\*\\*:?\\s*(.+)`, "i"));
    return m ? m[1].trim() : null;
  };

  const metaDate = meta("Date");
  const isoFromMeta = metaDate?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
  const date = dateMatch?.[1] ?? isoFromMeta;

  let commit = meta("Commit");
  if (commit && /pending|see below|tbd|n\/a/i.test(commit)) commit = null;

  const sections = splitSections(content);
  const pick = (...names: string[]): string | null => {
    for (const n of names) {
      const key = Object.keys(sections).find((k) => k.toLowerCase().startsWith(n.toLowerCase()));
      if (key && sections[key].trim()) return sections[key].trim();
    }
    return null;
  };

  let summary = pick("Summary", "What was done", "Overview", "Findings");
  const changesRaw = pick("Changes", "Files changed", "What changed");
  const changes = changesRaw ? parseChanges(changesRaw) : [];

  if (!summary) {
    // Outlier fallback: body minus H1/metadata lines, truncated
    summary = content
      .split("\n")
      .filter((l) => !l.startsWith("# ") && !l.startsWith("**"))
      .join("\n")
      .trim()
      .slice(0, 1500) || null;
  }

  return {
    date,
    slug,
    title,
    branch: meta("Branch"),
    commit,
    summary,
    changes,
    decisions: pick("Decisions"),
    remainingWork: pick("Remaining Work", "Next Steps", "TODO"),
    resumption: pick("Resumption Context", "Resumption"),
    wordCount: content.split(/\s+/).filter(Boolean).length,
  };
}

function splitSections(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = content.split("\n");
  let current: string | null = null;
  let buf: string[] = [];
  for (const line of lines) {
    const m = line.match(/^##\s+(.+)$/);
    if (m) {
      if (current) out[current] = buf.join("\n");
      current = m[1].trim();
      buf = [];
    } else if (current) {
      buf.push(line);
    }
  }
  if (current) out[current] = buf.join("\n");
  return out;
}

function parseChanges(text: string): SessionChange[] {
  const changes: SessionChange[] = [];
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*[-*]\s+`([^`]+)`\s*[—–:-]*\s*(.*)$/);
    if (m) {
      changes.push({ path: m[1].trim(), description: m[2].replace(/\*\*/g, "").trim() });
    } else {
      const plain = line.match(/^\s*[-*]\s+(\S+\.[a-z]{1,6})\s*[—–:-]+\s*(.*)$/i);
      if (plain) changes.push({ path: plain[1].trim(), description: plain[2].trim() });
    }
  }
  return changes;
}

function slugToTitle(slug: string): string {
  return slug
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}
