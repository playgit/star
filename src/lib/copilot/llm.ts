/**
 * Streaming OpenAI-compatible chat client for the copilot.
 *
 * Same request shape as scripts/enrich.ts (chatOnce) plus `stream: true`. The SSE parser
 * details here are load-bearing (learned from real local-server failures):
 *  - only `data: ` lines; stop on `[DONE]`;
 *  - tool_calls arrive fragmented across chunks, accumulated by index;
 *  - LM Studio can return {"error": ...} as a chunk inside an HTTP 200 — checked per chunk;
 *  - reasoning models emit <think>..</think> inline (and/or delta.reasoning_content, ignored) —
 *    stripped streaming-safe even when a tag splits across two deltas.
 */
import type { CopilotConfig } from "./config";

export interface ToolCallReq {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: ToolCallReq[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolSchema {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export type CompletionEvent =
  | { type: "token"; text: string }
  | { type: "done"; content: string; toolCalls: ToolCallReq[]; finishReason: string | null };

/** Streaming-safe stripper for <think>..</think> spans that may straddle deltas. */
class ThinkStripper {
  private inThink = false;
  private buf = ""; // holds a partial tag that could still complete

  push(delta: string): string {
    let text = this.buf + delta;
    this.buf = "";
    let out = "";
    while (text.length) {
      if (this.inThink) {
        const close = text.indexOf("</think>");
        if (close === -1) {
          // keep a tail that might be a partial "</think>"
          this.buf = keepPartial(text, "</think>");
          return out;
        }
        text = text.slice(close + "</think>".length);
        this.inThink = false;
      } else {
        const open = text.indexOf("<think>");
        if (open === -1) {
          const partial = keepPartial(text, "<think>");
          out += text.slice(0, text.length - partial.length);
          this.buf = partial;
          return out;
        }
        out += text.slice(0, open);
        text = text.slice(open + "<think>".length);
        this.inThink = true;
      }
    }
    return out;
  }
}

/** Longest suffix of `text` that is a proper prefix of `tag` (a possibly-incomplete tag). */
function keepPartial(text: string, tag: string): string {
  const max = Math.min(text.length, tag.length - 1);
  for (let n = max; n > 0; n--) {
    if (tag.startsWith(text.slice(text.length - n))) return text.slice(text.length - n);
  }
  return "";
}

interface DeltaToolCall {
  index: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}

interface StreamChunk {
  error?: unknown;
  choices?: {
    delta?: { content?: string; reasoning_content?: string; tool_calls?: DeltaToolCall[] };
    finish_reason?: string | null;
  }[];
}

/**
 * Stream one completion round. Yields `token` events for visible (think-stripped) content and
 * a final `done` event carrying the full content, accumulated tool calls, and finish_reason.
 */
export async function* streamCompletion(
  cfg: CopilotConfig,
  messages: ChatMessage[],
  tools: ToolSchema[],
  signal: AbortSignal
): AsyncGenerator<CompletionEvent> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

  const body: Record<string, unknown> = {
    model: cfg.model,
    messages,
    temperature: cfg.temperature,
    max_tokens: cfg.maxTokens,
    stream: true,
  };
  if (tools.length) body.tools = tools;
  if (cfg.disableThinking) body.chat_template_kwargs = { enable_thinking: false };

  const timeout = AbortSignal.timeout(cfg.timeoutMs);
  const combined = anySignal([signal, timeout]);

  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: combined,
  });
  if (!res.ok || !res.body) {
    const detail = (await res.text().catch(() => "")).slice(0, 400);
    throw new Error(`LLM endpoint ${res.status}: ${detail || res.statusText}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const stripper = new ThinkStripper();
  let buffer = "";
  let content = "";
  let finishReason: string | null = null;
  const toolAcc = new Map<number, ToolCallReq>();

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") continue;
      let chunk: StreamChunk;
      try {
        chunk = JSON.parse(data) as StreamChunk;
      } catch {
        continue; // ignore malformed frame
      }
      if (chunk.error) {
        throw new Error(`LLM stream error: ${errText(chunk.error)}`);
      }
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      if (choice.delta?.content) {
        content += choice.delta.content;
        const visible = stripper.push(choice.delta.content);
        if (visible) yield { type: "token", text: visible };
      }
      for (const tc of choice.delta?.tool_calls ?? []) {
        const existing = toolAcc.get(tc.index) ?? {
          id: "",
          type: "function" as const,
          function: { name: "", arguments: "" },
        };
        if (tc.id) existing.id = tc.id;
        if (tc.function?.name) existing.function.name = tc.function.name;
        if (tc.function?.arguments) existing.function.arguments += tc.function.arguments;
        toolAcc.set(tc.index, existing);
      }
      if (choice.finish_reason) finishReason = choice.finish_reason;
    }
  }

  const toolCalls = [...toolAcc.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  yield {
    type: "done",
    content: stripThink(content),
    toolCalls,
    finishReason,
  };
}

/** Whole-string strip for the persisted/final answer (mirrors scripts/enrich.ts). */
export function stripThink(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

function errText(err: unknown): string {
  if (typeof err === "string") return err;
  if (err && typeof err === "object") {
    const m = (err as { message?: unknown }).message;
    if (typeof m === "string") return m;
    try {
      return JSON.stringify(err).slice(0, 300);
    } catch {
      return "unknown error";
    }
  }
  return String(err);
}

/** Combine abort signals (AbortSignal.any isn't available on every runtime we target). */
function anySignal(signals: AbortSignal[]): AbortSignal {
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
