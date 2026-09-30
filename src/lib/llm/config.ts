/**
 * Endpoints for everything that isn't the copilot's own chat: embeddings (index and query)
 * and the batch chat jobs (atlas labels, graph extraction).
 *
 * Same precedence pattern as src/lib/copilot/config.ts (env, then config/portfolio.json,
 * then fallbacks) and the same caveat: config/ is .dockerignore'd, so in the container
 * everything comes from env. Embeddings fall back to the copilot's URL and key on purpose,
 * so the container needs exactly one new variable (EMBED_MODEL).
 */
import fs from "fs";
import path from "path";
import { getCopilotConfig } from "../copilot/config";
import type { Endpoint } from "./client";

export const DEFAULT_EMBED_MODEL = "qwen3-embedding-4b";
/** qwen3-embedding-4b's native width. Anything smaller is a Matryoshka truncation. */
export const DEFAULT_EMBED_DIMS = 2560;
/**
 * Qwen3-Embedding is asymmetric: documents are embedded raw, queries as
 * `Instruct: {task}\nQuery: {q}`. This is a code constant, not config, because the laptop
 * (eval, CLI) and the container (/search) must phrase queries identically.
 */
export const DEFAULT_QUERY_INSTRUCT =
  "Given a question about a software portfolio, retrieve the work-session notes, project descriptions, or knowledge-base sections that answer it";

export interface EmbedConfig {
  endpoint: Endpoint;
  dims: number; // stored width: the native 2560, or a Matryoshka truncation below it
  batchSize: number;
  concurrency: number;
  timeoutMs: number; // one batch request at index time
  queryTimeoutMs: number; // one query at search time, where the user is waiting
  queryInstruct: string;
}

interface FileConfig {
  embeddings?: Partial<{
    baseUrl: string;
    model: string;
    apiKey: string;
    dims: number;
    batchSize: number;
    concurrency: number;
    timeoutMs: number;
    local: Partial<{ baseUrl: string; model: string; standsInFor: string; batchSize: number; concurrency: number }>;
  }>;
  copilot?: { baseUrl?: string };
}

function readFileConfig(): FileConfig {
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), "config", "portfolio.json"), "utf8");
    return JSON.parse(raw) as FileConfig;
  } catch {
    return {}; // absent in the deployed image, where env supplies everything
  }
}

function envNum(name: string): number | undefined {
  const v = process.env[name];
  if (v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

let cache: EmbedConfig | null = null;

export function getEmbedConfig(): EmbedConfig {
  if (cache) return cache;
  const file = readFileConfig();
  const e = file.embeddings ?? {};
  const baseUrl = process.env.EMBED_URL ?? e.baseUrl ?? process.env.COPILOT_LLM_URL ?? file.copilot?.baseUrl ?? "";
  cache = {
    endpoint: {
      baseUrl,
      model: process.env.EMBED_MODEL ?? e.model ?? DEFAULT_EMBED_MODEL,
      apiKey: process.env.EMBED_API_KEY ?? process.env.COPILOT_API_KEY ?? e.apiKey,
    },
    dims: envNum("EMBED_DIMS") ?? e.dims ?? DEFAULT_EMBED_DIMS,
    batchSize: envNum("EMBED_BATCH") ?? e.batchSize ?? 32,
    concurrency: envNum("EMBED_CONCURRENCY") ?? e.concurrency ?? 2,
    timeoutMs: envNum("EMBED_TIMEOUT_MS") ?? e.timeoutMs ?? 180_000,
    queryTimeoutMs: envNum("EMBED_QUERY_TIMEOUT_MS") ?? 8000,
    queryInstruct: process.env.EMBED_QUERY_INSTRUCT || DEFAULT_QUERY_INSTRUCT,
  };
  return cache;
}

export interface LocalEmbedConfig extends EmbedConfig {
  /** The primary model whose index these vectors may fill gaps in (embed.ts refuses anything else). */
  standsInFor: string;
}

/**
 * The laptop's stand-in embedder, `embeddings.local` in config/portfolio.json: the primary's model
 * served by LM Studio, which `npm run embed -- --local` (sync-data.sh step 4) uses when Wanda is out
 * of reach. Null when the block is absent, as it always is in the container.
 *
 * It inherits the width, timeouts and query instruction from getEmbedConfig(), so its vectors are
 * stored exactly like the primary's, and it never carries an API key: COPILOT_API_KEY must not go to
 * localhost. Whether its vectors can stand in is a measurement (npm run lab:embed-parity, docs/lab/05),
 * not something this knows.
 */
export function getLocalEmbedConfig(): LocalEmbedConfig | null {
  const l = readFileConfig().embeddings?.local;
  if (!l?.baseUrl || !l.model) return null;
  const primary = getEmbedConfig();
  return {
    ...primary,
    endpoint: { baseUrl: l.baseUrl, model: l.model },
    batchSize: l.batchSize ?? primary.batchSize,
    concurrency: l.concurrency ?? 1,
    standsInFor: l.standsInFor ?? "",
  };
}

/**
 * Chat endpoint for batch jobs: the copilot's (Wanda by default), under the same COPILOT_*
 * env overrides. A job that needs a specific model spreads this and replaces `model`.
 */
export function getChatEndpoint(): Endpoint {
  const c = getCopilotConfig();
  return { baseUrl: c.baseUrl, model: c.model, apiKey: c.apiKey };
}
