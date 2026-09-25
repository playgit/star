/**
 * The whole database behind `/export`, as one self-contained SQLite file.
 *
 * Never the live file: `getDb().backup()` takes a consistent copy (safe under WAL in dev and on the
 * read-only box), then the copy is VACUUMed with sqlite-vec loaded. Rewritten rows leave their old
 * text in free pages (`secure_delete` is off), so without the VACUUM the download could still hold
 * pre-redaction bytes that `redact:check` never sees. `journal_mode=DELETE` makes it one file.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { Readable } from "stream";
import Database from "better-sqlite3";
import { getDb, loadVec } from "@/lib/db";
import { exportStamp } from "@/lib/export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const stamp = exportStamp();
  const tmp = path.join(os.tmpdir(), `star-export-${process.pid}-${Date.now()}.sqlite`);
  const cleanup = () => fs.rm(tmp, { force: true }, () => {});
  try {
    await getDb().backup(tmp);
    const copy = new Database(tmp);
    try {
      if (!loadVec(copy)) throw new Error("sqlite-vec did not load; refusing to VACUUM a copy with vec0 tables");
      copy.exec("VACUUM");
      copy.pragma("journal_mode = DELETE");
    } finally {
      copy.close();
    }
  } catch (e) {
    cleanup();
    console.error("[export] database snapshot failed:", e);
    return new Response(`Export failed: ${(e as Error).message}`, { status: 500 });
  }

  const size = fs.statSync(tmp).size;
  const stream = fs.createReadStream(tmp);
  stream.on("close", cleanup);
  return new Response(Readable.toWeb(stream) as ReadableStream, {
    headers: {
      "Content-Type": "application/vnd.sqlite3",
      "Content-Disposition": `attachment; filename="star-${stamp}.sqlite"`,
      "Content-Length": String(size),
      "Cache-Control": "no-store",
    },
  });
}
