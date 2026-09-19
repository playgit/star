/**
 * Reads for the atlas page. scripts/atlas.ts writes atlas_points and atlas_clusters; the runtime
 * only reads them, joined to the rows they stand for. A DB built before the atlas existed has
 * no such tables, and every reader here then returns nothing rather than throwing.
 */
import { getDb } from "../db";
import type { ChunkKind } from "../chunking";
import { assignClusterSlots, clusterContacts } from "./palette";

export interface AtlasPoint {
  chunk_id: number;
  kind: ChunkKind;
  id: number; // the parent row: a session, project or knowledge doc
  x: number; // map position, both axes in [0, 1]
  y: number;
  cluster: number;
  title: string;
  date: string | null; // a session's date, a project's last session, a knowledge doc's "sessions through"
  project_slug: string | null;
  project_name: string | null;
  category: string | null; // the owning project's category
}

export interface AtlasCluster {
  id: number;
  label: string;
  description: string | null;
  cx: number;
  cy: number;
  size: number;
  model: string | null;
  generated_at: string;
}

export interface AtlasParams {
  n: number;
  k: number;
  seed: number;
  level: string;
  clusterSpace: string;
  nNeighbors: number;
  minDist: number;
  epochs: number;
  restarts: number;
  inertia: number;
  neighbourhoodKept: number;
  spearman: number;
}

export interface AtlasMeta {
  level: string | null;
  generated_at: string | null;
  model: string | null;
  params: AtlasParams | null;
}

function tableExists(name: string): boolean {
  return getDb().prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name) !== undefined;
}

/** Every point on the map, with what the tooltip and the colour modes need. */
export function getAtlasPoints(): AtlasPoint[] {
  if (!tableExists("atlas_points")) return [];
  const rows = getDb()
    .prepare(
      `SELECT a.chunk_id, a.kind, a.ref_id AS id, a.x, a.y, a.cluster_id AS cluster,
              CASE a.kind WHEN 'session' THEN COALESCE(s.title, s.slug, 'Untitled session')
                          WHEN 'project' THEN p.name ELSE k.title END AS title,
              CASE a.kind WHEN 'session' THEN s.date
                          WHEN 'project' THEN p.last_session ELSE k.sessions_through END AS date,
              o.slug AS project_slug, o.name AS project_name, o.category
       FROM atlas_points a
       LEFT JOIN sessions s ON a.kind = 'session' AND s.id = a.ref_id
       LEFT JOIN projects p ON a.kind = 'project' AND p.id = a.ref_id
       LEFT JOIN knowledge k ON a.kind = 'knowledge' AND k.id = a.ref_id
       LEFT JOIN projects o ON o.id = a.project_id
       ORDER BY a.chunk_id`
    )
    .all() as (AtlasPoint & { title: string | null })[];
  // A row deleted since the atlas was built (ingest ran, atlas hasn't yet) has nothing to show.
  return rows.filter((r): r is AtlasPoint => r.title !== null);
}

export function getAtlasClusters(): AtlasCluster[] {
  if (!tableExists("atlas_clusters")) return [];
  return getDb()
    .prepare(`SELECT id, label, description, cx, cy, size, model, generated_at FROM atlas_clusters ORDER BY id`)
    .all() as AtlasCluster[];
}

export function getAtlasMeta(): AtlasMeta {
  const rows = getDb().prepare(`SELECT key, value FROM meta WHERE key LIKE 'atlas_%'`).all() as { key: string; value: string }[];
  const m = new Map(rows.map((r) => [r.key, r.value]));
  let params: AtlasParams | null = null;
  try {
    params = m.has("atlas_params") ? (JSON.parse(m.get("atlas_params")!) as AtlasParams) : null;
  } catch {
    params = null;
  }
  return {
    level: m.get("atlas_level") ?? null,
    generated_at: m.get("atlas_generated_at") ?? null,
    model: m.get("atlas_model") ?? null,
    params,
  };
}

export interface Atlas {
  points: AtlasPoint[];
  clusters: AtlasCluster[];
  meta: AtlasMeta;
  /** Cluster id → index into SERIES: touching clusters get hues the reader can tell apart. */
  slots: number[];
  /** 2 = every touching pair passes the palette's gates, 1 = some use the CVD floor band, 0 = some clash. */
  colourTier: number;
}

let memo: { stamp: string; atlas: Atlas } | null = null;

/** Points, clusters and cluster colours, recomputed only when a new atlas has been written. */
export function getAtlas(): Atlas | null {
  const meta = getAtlasMeta();
  const clusters = getAtlasClusters();
  if (!clusters.length || !meta.generated_at) return null;
  if (memo?.stamp === meta.generated_at) return memo.atlas;
  const points = getAtlasPoints();
  const { slots, tier } = assignClusterSlots(clusterContacts(points, clusters.length));
  const atlas: Atlas = { points, clusters, meta, slots, colourTier: tier };
  memo = { stamp: meta.generated_at, atlas };
  return atlas;
}
