/**
 * Copilot endpoint configuration.
 *
 * Precedence: COPILOT_* env  ->  config/portfolio.json `copilot` block  ->  `lmstudio` block.
 * In the deployed image `config/` is .dockerignore'd, so on the devserver config MUST come
 * from env (the portfolio.json read is wrapped in try/catch and simply yields nothing there).
 *
 * `enabled` defaults true once a baseUrl resolves; COPILOT_ENABLED=0 force-disables. With no
 * endpoint reachable/configured the probe reports disabled and every copilot surface hides.
 */
import fs from "fs";
import path from "path";

export interface CopilotConfig {
  enabled: boolean;
  baseUrl: string; // includes the /v1 suffix, e.g. http://localhost:1235/v1
  model: string;
  apiKey?: string;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  disableThinking: boolean;
}

interface FileConfig {
  copilot?: Partial<{
    enabled: boolean;
    baseUrl: string;
    model: string;
    apiKey: string;
    maxTokens: number;
    temperature: number;
    timeoutMs: number;
    disableThinking: boolean;
  }>;
  lmstudio?: { baseUrl?: string; model?: string };
}

function readFileConfig(): FileConfig {
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), "config", "portfolio.json"), "utf8");
    return JSON.parse(raw) as FileConfig;
  } catch {
    return {}; // absent in the deployed image — env supplies everything there
  }
}

function envBool(name: string): boolean | undefined {
  const v = process.env[name];
  if (v === undefined || v === "") return undefined;
  return v === "1" || v.toLowerCase() === "true";
}

function envNum(name: string): number | undefined {
  const v = process.env[name];
  if (v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

let cache: CopilotConfig | null = null;

export function getCopilotConfig(): CopilotConfig {
  if (cache) return cache;
  const file = readFileConfig();
  const c = file.copilot ?? {};

  const baseUrl = process.env.COPILOT_LLM_URL ?? c.baseUrl ?? file.lmstudio?.baseUrl ?? "";
  const model = process.env.COPILOT_MODEL ?? c.model ?? file.lmstudio?.model ?? "";
  const apiKey = process.env.COPILOT_API_KEY ?? c.apiKey ?? undefined;

  const enabledEnv = envBool("COPILOT_ENABLED");
  // enabled unless explicitly turned off, and only when we actually have an endpoint
  const enabled = (enabledEnv ?? c.enabled ?? true) && baseUrl.length > 0;

  cache = {
    enabled,
    baseUrl,
    model,
    apiKey,
    maxTokens: envNum("COPILOT_MAX_TOKENS") ?? c.maxTokens ?? 2048,
    temperature: envNum("COPILOT_TEMPERATURE") ?? c.temperature ?? 0.2,
    timeoutMs: envNum("COPILOT_TIMEOUT_MS") ?? c.timeoutMs ?? 120000,
    disableThinking: envBool("COPILOT_DISABLE_THINKING") ?? c.disableThinking ?? false,
  };
  return cache;
}
