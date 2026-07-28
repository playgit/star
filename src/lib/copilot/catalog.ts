/**
 * Compact project catalog injected into the copilot system prompt so the model can
 * resolve project names to slugs without spending a tool round — the single most
 * common wasted round for a small model. ~85 one-liners ≈ 5-6KB ≈ 1.5k tokens,
 * cheap prefill on a GPU-served model vs a full generation round trip.
 */
import fs from "fs";
import { getDb, DB_PATH } from "../db";

const BLOCK_CAP = 8000; // beyond this, fall back to slug+name only
const TAGLINE_CAP = 60;

let cache: { key: string; block: string } | null = null;

interface CatalogRow {
  slug: string;
  name: string;
  tagline: string | null;
  category: string | null;
  session_count: number;
}

function dbKey(): string {
  try {
    return String(fs.statSync(DB_PATH).mtimeMs);
  } catch {
    return "no-db";
  }
}

function buildBlock(rows: CatalogRow[], withTaglines: boolean): string {
  const byCategory = new Map<string, CatalogRow[]>();
  for (const r of rows) {
    const cat = r.category ?? "Other";
    const list = byCategory.get(cat) ?? [];
    list.push(r);
    byCategory.set(cat, list);
  }
  const parts: string[] = [];
  for (const [cat, list] of [...byCategory.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const lines = list.map((r) => {
      let tagline = "";
      if (withTaglines && r.tagline) {
        const t = r.tagline.length > TAGLINE_CAP ? r.tagline.slice(0, TAGLINE_CAP - 1) + "…" : r.tagline;
        tagline = ` — ${t}`;
      }
      return `${r.slug} — ${r.name}${tagline} (${r.session_count}x)`;
    });
    parts.push(`${cat}:\n${lines.join("\n")}`);
  }
  return parts.join("\n");
}

export function getCatalogBlock(): string {
  const key = dbKey();
  if (cache && cache.key === key) return cache.block;
  let block = "";
  try {
    const rows = getDb()
      .prepare(
        `SELECT slug, name, tagline, category, session_count
         FROM projects WHERE is_fork = 0 ORDER BY session_count DESC`
      )
      .all() as CatalogRow[];
    block = buildBlock(rows, true);
    if (block.length > BLOCK_CAP) block = buildBlock(rows, false);
  } catch {
    block = ""; // a missing/old DB just means no catalog; tools still work
  }
  cache = { key, block };
  return block;
}
