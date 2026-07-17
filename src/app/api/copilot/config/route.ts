/**
 * Config probe read once by the frontend at session bootstrap. When disabled, the client
 * renders no copilot surfaces at all. Never leaks the API key.
 */
import { NextResponse } from "next/server";
import { getCopilotConfig } from "@/lib/copilot/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  const cfg = getCopilotConfig();
  return NextResponse.json({ enabled: cfg.enabled, model: cfg.enabled ? cfg.model : null });
}
