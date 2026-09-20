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
import { PAGE_CONTEXT_MAX, EVIDENCE_ITEM_CAP, EVIDENCE_TOTAL_CAP } from "@/lib/copilot/shared";
import { search } from "@/lib/search";
import { buildGraphContext } from "@/lib/kg/graphrag";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TOOL_ROUNDS = 6;
const HISTORY_BUDGET = 8000; // chars
// Opt-in: round-0 graph prefetch folded into the system prompt (Session 12). Off by default
// because search_sessions already carries graph_context for free when the model reaches for it;
// this spends a hybrid search + graph walk on every turn whether or not the model needs it.
const GRAPHRAG_ENABLED = process.env.COPILOT_GRAPHRAG === "1";
const GRAPHRAG_MAX_CHARS = 800;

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
  get_project_brief: "Reading project brief",
  search_knowledge: "Searching knowledge base",
  find_similar: "Finding similar work",
  graph_neighbours: "Exploring graph",
  graph_path: "Finding a connection",
  entity_timeline: "Tracing timeline",
};

/** Human label for a tool call, including the interesting argument when there is one. */
function labelFor(name: string, args: Record<string, unknown>): string {
  const base = TOOL_LABELS[name] ?? name;
  // find_similar's id alone would read as a bare number, so it says what the id is: "session 212".
  const detail =
    name === "find_similar" && (args.slug || args.id !== undefined)
      ? `${String(args.kind ?? "")} ${String(args.slug || args.id)}`.trim()
      : (args.query ?? args.slug ?? args.date ?? args.id ?? args.name_or_id ?? args.name ?? args.a);
  if (detail === undefined || detail === "") return base;
  return `${base}: ${String(detail).slice(0, 60)}`;
}

/** Validate the client-echoed evidence (tool results from earlier turns) and cap its size. */
function cleanEvidence(raw: unknown): { name: string; data: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { name: string; data: string }[] = [];
  let total = 0;
  for (const e of raw as { name?: unknown; data?: unknown }[]) {
    if (!e || typeof e.name !== "string" || typeof e.data !== "string") continue;
    const data = e.data.slice(0, EVIDENCE_ITEM_CAP);
    if (total + data.length > EVIDENCE_TOTAL_CAP) break;
    total += data.length;
    out.push({ name: e.name.slice(0, 60), data });
  }
  return out;
}

export async function POST(req: Request) {
  const cfg = getCopilotConfig();
  if (!cfg.enabled) {
    return new Response(JSON.stringify({ error: "The copilot is not enabled." }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }

  let body: { messages?: unknown; page_context?: unknown; evidence?: unknown };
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
  const evidence = cleanEvidence(body.evidence);

  const encoder = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());

  // Once the client presses Stop the controller is already closed, so a late write — the final
  // [DONE] in the finally below, or a heartbeat in flight — throws "Invalid state". cancel() and the
  // catch inside enqueue both set this, so every write goes quiet instead of rejecting the IIFE.
  let closed = false;

  const stream = new ReadableStream({
    start(controller) {
      const enqueue = (s: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(s));
        } catch {
          closed = true;
        }
      };
      const send = (event: unknown) => enqueue(`data: ${JSON.stringify(event)}\n\n`);
      const heartbeat = setInterval(() => enqueue(`: ping\n\n`), 10000);

      (async () => {
        try {
          let systemPrompt = buildSystemPrompt(pageContext, evidence);
          if (GRAPHRAG_ENABLED) {
            try {
              const userMessage = history[history.length - 1].content;
              const r = await search(userMessage, "hybrid", { kinds: ["session"], limit: 6 });
              const ctx = buildGraphContext(
                r.hits.map((h) => h.id),
                { maxChars: GRAPHRAG_MAX_CHARS }
              );
              if (ctx) {
                systemPrompt += `\n\nEntities possibly relevant to this question (from the knowledge graph):\n${ctx}`;
              }
            } catch {
              // Best-effort prefetch: a failure here must not break the turn.
            }
          }
          const messages: ChatMessage[] = [{ role: "system", content: systemPrompt }, ...history];

          for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
            // Final round: force a synthesis from the evidence gathered so far instead of
            // burning the last round on another tool call and apologizing.
            const lastRound = round === MAX_TOOL_ROUNDS - 1;
            if (lastRound) {
              messages.push({
                role: "user",
                content: "Answer now from the evidence above; do not call more tools.",
              });
            }
            let content = "";
            let toolCalls: ToolCallReq[] = [];
            let finishReason: string | null = null;

            const tools = lastRound ? [] : TOOL_SCHEMAS;
            for await (const ev of streamCompletion(cfg, messages, tools, abort.signal)) {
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
                let args: Record<string, unknown> = {};
                try {
                  args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
                } catch {
                  /* malformed args — let the tool report the missing field */
                }
                send({ type: "tool_call", name, label: labelFor(name, args) });
                // Never rejects: runTool turns a tool's throw or rejection into {error}.
                const result = await runTool(name, args);
                const serialized = serializeResult(result);
                send({
                  type: "tool_result",
                  name,
                  ok: !("error" in result),
                  summary: summarizeResult(name, result),
                  // capped payload the client may store and echo back as evidence on follow-ups
                  data: serialized.slice(0, EVIDENCE_ITEM_CAP),
                });
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content: serialized,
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
      closed = true;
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
