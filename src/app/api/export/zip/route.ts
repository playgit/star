/**
 * The readable archive behind `/export`: session logs, projects and knowledge as Markdown, plus
 * every row as JSON. Built in memory from the DB (a few MB), so it is as redacted as the DB is.
 */
import { buildExportZip, exportStamp } from "@/lib/export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const stamp = exportStamp();
  const zip = buildExportZip(stamp);
  return new Response(new Blob([zip as Uint8Array<ArrayBuffer>]), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="star-export-${stamp}.zip"`,
      "Content-Length": String(zip.byteLength),
      "Cache-Control": "no-store",
    },
  });
}
