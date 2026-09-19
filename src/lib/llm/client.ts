/**
 * Shared OpenAI-compatible HTTP client for scripts and the Next server: LM Studio (enrich),
 * Wanda (embeddings, atlas labels, graph extraction).
 *
 * Factored out of scripts/enrich.ts, whose retry semantics it keeps: a 4xx is our fault and
 * is never retried (408/429 excepted: those are the server asking us to back off), anything
 * else backs off min(2000·2^(n-1), 15000) ms. LM Studio answers a 500 HTML page while it
 * JIT-loads a model (see CLAUDE.md), which is why a 5xx is retryable rather than fatal.
 *
 * Runtime-safe: no fs and no config reads. Callers pass an Endpoint (see ./config).
 */

export interface Endpoint {
  baseUrl: string; // includes the /v1 suffix, e.g. http://localhost:1235/v1
  model: string;
  apiKey?: string; // sent as a Bearer token when present (Wanda's LiteLLM gateway needs one)
  /** Names the service in error messages ("LM Studio 500: …"); defaults to the URL's host. */
  label?: string;
}

export interface RequestOptions {
  /** Per-request timeout. Omitted means none, which is enrich's historical behaviour. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface RetryOptions {
  attempts?: number; // total tries, default 3
  baseMs?: number; // default 2000
  maxMs?: number; // default 15000
}

export interface ChatOptions extends RequestOptions {
  temperature?: number; // default 0.3 (enrich's)
  attempts?: number; // default 3
  /** Qwen-style `chat_template_kwargs.enable_thinking=false`. LM Studio's Gemma ignores it. */
  disableThinking?: boolean;
}

export class LlmHttpError extends Error {
  /** HTTP status, or 0 when no response arrived (timeout). */
  readonly status: number;
  /** Retrying cannot help: a 4xx other than 408/429. */
  readonly fatal: boolean;
  readonly timedOut: boolean;

  constructor(message: string, status: number, opts: { fatal?: boolean; timedOut?: boolean } = {}) {
    super(message);
    this.name = "LlmHttpError";
    this.status = status;
    this.fatal = opts.fatal ?? false;
    this.timedOut = opts.timedOut ?? false;
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** enrich's backoff curve, shared so a warm-up loop can pace itself identically. */
export const backoffMs = (attempt: number, baseMs = 2000, maxMs = 15_000) =>
  Math.min(baseMs * 2 ** (attempt - 1), maxMs);

/** LM Studio's 5xx bodies are HTML error pages. Flatten them so logs stay readable. */
export function tidyError(body: string): string {
  const pre = body.match(/<pre>([\s\S]*?)<\/pre>/i);
  return (pre ? pre[1] : body).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

/** Strip the <think>…</think> blocks some local models emit ahead of the answer. */
export function stripThink(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

/** Combine abort signals (AbortSignal.any isn't available on every runtime we target). */
export function anySignal(signals: AbortSignal[]): AbortSignal {
  const anyFn = (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  if (typeof anyFn === "function") return anyFn(signals);
  const controller = new AbortController();
  for (const s of signals) {
    if (s.aborted) {
      controller.abort(s.reason);
      break;
    }
    s.addEventListener("abort", () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

function labelOf(ep: Endpoint): string {
  if (ep.label) return ep.label;
  try {
    return new URL(ep.baseUrl).host;
  } catch {
    return ep.baseUrl;
  }
}

/** POST a JSON body and return the parsed JSON reply, throwing LlmHttpError on a non-2xx. */
export async function postJson<T>(
  ep: Endpoint,
  route: "/chat/completions" | "/embeddings",
  body: unknown,
  opts: RequestOptions = {}
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (ep.apiKey) headers.Authorization = `Bearer ${ep.apiKey}`;
  const timeout = opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined;
  const signals = [opts.signal, timeout].filter((s): s is AbortSignal => s !== undefined);
  const signal = signals.length > 1 ? anySignal(signals) : signals[0];
  try {
    const res = await fetch(`${ep.baseUrl}${route}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) {
      const fatal = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
      throw new LlmHttpError(`${labelOf(ep)} ${res.status}: ${tidyError(await res.text())}`, res.status, { fatal });
    }
    return (await res.json()) as T;
  } catch (e) {
    // Our own timeout fired (not the caller's abort): say so plainly, and let it be retried.
    if (timeout?.aborted && !opts.signal?.aborted && !(e instanceof LlmHttpError)) {
      throw new LlmHttpError(`${labelOf(ep)} timed out after ${opts.timeoutMs} ms`, 0, { timedOut: true });
    }
    throw e;
  }
}

/** A caller's abort or a fatal status ends the retries; network errors, 5xx and timeouts don't. */
function isFatal(e: unknown): boolean {
  if ((e as { fatal?: unknown } | null)?.fatal === true) return true;
  return (e as { name?: unknown } | null)?.name === "AbortError";
}

/**
 * Run `fn` until it succeeds, backing off between tries. This is the loop that absorbs LM
 * Studio's JIT-load 500s and transient gateway errors; fatal errors are rethrown at once.
 */
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const { attempts = 3, baseMs = 2000, maxMs = 15_000 } = opts;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      if (isFatal(e) || attempt >= attempts) throw e;
      await sleep(backoffMs(attempt, baseMs, maxMs));
    }
  }
}

/** Run `worker` over `items` with at most `concurrency` in flight. */
export async function pool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        await worker(items[i], i);
      }
    })
  );
}

export interface ChatUsage {
  prompt_tokens: number;
  completion_tokens: number;
}

interface ChatCompletion {
  choices: { message: { content: string | null }; finish_reason?: string | null }[];
  usage?: Partial<ChatUsage>;
}

export interface ChatCompleteOptions extends ChatOptions {
  /** Merged into the request body as-is, e.g. `{ response_format: {...} }`. */
  extra?: Record<string, unknown>;
}

export interface ChatResult {
  content: string;
  /** "stop", or "length" when max_tokens ran out mid-reply. */
  finishReason: string | null;
  usage: ChatUsage | null;
}

/**
 * One system+user completion with the reply's metadata: token counts from `usage` and the
 * `finish_reason`. Retried per `withRetry`, with <think> blocks stripped.
 */
export async function chatComplete(
  ep: Endpoint,
  system: string,
  user: string,
  maxTokens: number,
  opts: ChatCompleteOptions = {}
): Promise<ChatResult> {
  const body: Record<string, unknown> = {
    model: ep.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: opts.temperature ?? 0.3,
    max_tokens: maxTokens,
  };
  if (opts.disableThinking) body.chat_template_kwargs = { enable_thinking: false };
  if (opts.extra) Object.assign(body, opts.extra);
  return withRetry(
    async () => {
      const j = await postJson<ChatCompletion>(ep, "/chat/completions", body, opts);
      const choice = j.choices[0];
      const u = j.usage;
      return {
        content: stripThink(choice?.message?.content ?? ""),
        finishReason: choice?.finish_reason ?? null,
        usage: u ? { prompt_tokens: u.prompt_tokens ?? 0, completion_tokens: u.completion_tokens ?? 0 } : null,
      };
    },
    { attempts: opts.attempts }
  );
}

/** One system+user completion, retried per `withRetry`, with <think> blocks stripped. */
export async function chatOnce(
  ep: Endpoint,
  system: string,
  user: string,
  maxTokens: number,
  opts: ChatOptions = {}
): Promise<string> {
  return (await chatComplete(ep, system, user, maxTokens, opts)).content;
}

/** Extract the first JSON object/array from a model reply (handles code fences and prose). */
export function parseJsonReply<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in reply");
  // walk to matching close
  const open = candidate[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  for (let i = start; i < candidate.length; i++) {
    if (candidate[i] === open) depth++;
    else if (candidate[i] === close) depth--;
    if (depth === 0) return JSON.parse(candidate.slice(start, i + 1)) as T;
  }
  throw new Error("unbalanced JSON in reply");
}

interface EmbeddingResponse {
  data?: { index: number; embedding: number[] }[];
}

/**
 * Embed a batch in one request, with no retry: callers wrap it in `withRetry` (index time)
 * or deliberately don't (query time, where the user is waiting). Replies are re-ordered by
 * `index`, because the OpenAI shape doesn't promise input order.
 */
export async function embedBatch(ep: Endpoint, inputs: string[], opts: RequestOptions = {}): Promise<Float32Array[]> {
  const j = await postJson<EmbeddingResponse>(ep, "/embeddings", { model: ep.model, input: inputs }, opts);
  const data = [...(j.data ?? [])].sort((a, b) => a.index - b.index);
  if (data.length !== inputs.length) {
    throw new Error(`${labelOf(ep)} returned ${data.length} embeddings for ${inputs.length} inputs`);
  }
  const dims = data[0]?.embedding.length ?? 0;
  return data.map((d, i) => {
    if (d.index !== i || d.embedding.length !== dims || dims === 0) {
      throw new Error(`${labelOf(ep)} returned a malformed embedding at index ${d.index} (${d.embedding.length} dims)`);
    }
    return Float32Array.from(d.embedding);
  });
}
