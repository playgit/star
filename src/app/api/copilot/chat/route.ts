/**
 * Streaming copilot turn. Stateless: the client owns history (localStorage) and sends the
 * prior turns with each request. Response is text/event-stream; see the event union below.
 *
 * SSE events: token | tool_call | tool_result | done | error, plus `: ping` heartbeats.
 */
import { getCopilotConfig } from "@/lib/copilot/config";
import { buildSystemPrompt } from "@/lib/copilot/prompt";
import { streamCompletion, type ChatMessage, type ToolCallReq } from "@/lib/copilot/llm";
import { TOOL_SCHEMAS, runTool, serializeResult, summarizeResult } from "@/lib/copilot/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TOOL_ROUNDS = 6;
const HISTORY_BUDGET = 8000; // chars
const PAGE_CONTEXT_MAX = 500;

interface ClientMessage {
  role: string;
  content: string;
}

/** Keep only user/assistant text turns, coalesce consecutive same-role, trim oldest-first. */
function trimHistory(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: { role: "user" | "assistant"; content: string }[] = [];
  for (const m of raw as ClientMessage[]) {
    if (!m || typeof m.content !== "string") continue;
    const role = m.role === "assistant" ? "assistant" : m.role === "user" ? "user" : null;
    if (!role) continue;
    const content = m.content.trim();
    if (!content) continue;
    const last = cleaned[cleaned.length - 1];
    if (last && last.role === role) last.content += "\n\n" + content;
    else cleaned.push({ role, content });
  }
  // trim oldest-first to the char budget, but always keep the final (current) user turn
  let total = cleaned.reduce((n, m) => n + m.content.length, 0);
  while (total > HISTORY_BUDGET && cleaned.length > 1) {
    total -= cleaned.shift()!.content.length;
  }
  return cleaned;
}

const TOOL_LABELS: Record<string, string> = {
  search_projects: "Searching projects",
  get_project: "Reading project",
  search_sessions: "Searching sessions",
  get_session: "Reading session",
  get_stats: "Fetching stats",
  tech_stats: "Ranking technologies",
  sessions_on_date: "Looking up that day",
  recent_sessions: "Fetching recent work",
  list_categories: "Listing categories",
  search_help: "Searching help docs",
};

export async function POST(req: Request) {
  const cfg = getCopilotConfig();
  if (!cfg.enabled) {
    return new Response(JSON.stringify({ error: "The copilot is not enabled." }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }

  let body: { messages?: unknown; page_context?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const history = trimHistory(body.messages);
  if (!history.length || history[history.length - 1].role !== "user") {
    return new Response(JSON.stringify({ error: "Expected a trailing user message." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
  const pageContext =
    typeof body.page_context === "string" ? body.page_context.slice(0, PAGE_CONTEXT_MAX) : undefined;

  const encoder = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const enqueue = (s: string) => {
        if (!closed) controller.enqueue(encoder.encode(s));
      };
      const send = (event: unknown) => enqueue(`data: ${JSON.stringify(event)}\n\n`);
      const heartbeat = setInterval(() => enqueue(`: ping\n\n`), 10000);

      (async () => {
        try {
          const messages: ChatMessage[] = [
            { role: "system", content: buildSystemPrompt(pageContext) },
            ...history,
          ];

          for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
            let content = "";
            let toolCalls: ToolCallReq[] = [];
            let finishReason: string | null = null;

            for await (const ev of streamCompletion(cfg, messages, TOOL_SCHEMAS, abort.signal)) {
              if (ev.type === "token") send({ type: "token", text: ev.text });
              else {
                content = ev.content;
                toolCalls = ev.toolCalls;
                finishReason = ev.finishReason;
              }
            }

            if (finishReason === "tool_calls" && toolCalls.length) {
              messages.push({ role: "assistant", content, tool_calls: toolCalls });
              for (const call of toolCalls) {
                const name = call.function.name;
                send({ type: "tool_call", name, label: TOOL_LABELS[name] ?? name });
                let args: Record<string, unknown> = {};
                try {
                  args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
                } catch {
                  /* malformed args — let the tool report the missing field */
                }
                const result = runTool(name, args);
                send({
                  type: "tool_result",
                  name,
                  ok: !("error" in result),
                  summary: summarizeResult(name, result),
                });
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content: serializeResult(result),
                });
              }
              continue;
            }

            send({ type: "done", content });
            return;
          }

          send({
            type: "done",
            content:
              "I stopped after several tool steps without reaching a final answer. Try narrowing the question.",
          });
        } catch (e) {
          if (abort.signal.aborted) {
            // client disconnected / pressed Stop — end quietly
          } else {
            send({ type: "error", detail: (e as Error).message });
          }
        } finally {
          clearInterval(heartbeat);
          enqueue("data: [DONE]\n\n");
          closed = true;
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
      })();
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
