/**
 * Dev-only retrieval endpoint for the LoRA lab (`lab/lora/retrieve.py`).
 *
 * The lab needs the app's *real* hybrid retrieval — same chunks, same RRF, same embedding model —
 * to build RAFT contexts, so it borrows this route rather than reimplementing search in Python.
 * It is **404 unless `STAR_RETRIEVE_API=1`**, is never set in `docker-compose.yml`, and nothing in
 * `src/` imports `lab/`. Run it as:
 *
 *     STAR_RETRIEVE_API=1 npm run dev
 *     curl 'http://localhost:3000/api/retrieve?q=diarization&k=5'
 */
import { search, type HitKind, HIT_KINDS } from "@/lib/search";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_K = 50;
const TEXT_CAP = 2000;

/** The chunk that made each hit rank — provenance carries the id, not the text. */
function chunkTexts(ids: number[]): Map<number, string> {
  const out = new Map<number, string>();
  if (!ids.length) return out;
  const rows = getDb()
    .prepare(`SELECT id, text FROM chunks WHERE id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids) as { id: number; text: string }[];
  for (const r of rows) out.set(r.id, r.text);
  return out;
}

export async function GET(req: Request) {
  if (process.env.STAR_RETRIEVE_API !== "1") {
    return new Response("Not found", { status: 404 });
  }
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  if (!q) return Response.json({ error: "q is required" }, { status: 400 });

  const kRaw = Number(url.searchParams.get("k") ?? 5);
  const k = Number.isFinite(kRaw) ? Math.min(MAX_K, Math.max(1, Math.floor(kRaw))) : 5;
  const modeRaw = url.searchParams.get("mode") ?? "hybrid";
  const mode = modeRaw === "keyword" || modeRaw === "semantic" ? modeRaw : "hybrid";
  const kindRaw = url.searchParams.get("kind");
  const kinds = kindRaw
    ? (kindRaw.split(",").map((s) => s.trim()).filter((s): s is HitKind => (HIT_KINDS as readonly string[]).includes(s)))
    : undefined;

  try {
    const res = await search(q, mode, { limit: k, ...(kinds?.length ? { kinds } : {}) });
    const texts = chunkTexts(res.hits.map((h) => h.provenance.chunk_id));
    return Response.json({
      q,
      k,
      mode: res.effectiveMode,
      ...(res.notice ? { notice: res.notice } : {}),
      hits: res.hits.map((h) => ({
        kind: h.kind,
        id: h.id,
        title: h.title,
        date: h.date,
        project_slug: h.project_slug,
        section: h.provenance.section,
        chunk_id: h.provenance.chunk_id,
        score: h.provenance.rrf_score,
        text: (texts.get(h.provenance.chunk_id) ?? "").slice(0, TEXT_CAP),
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 500 });
  }
}
