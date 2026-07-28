/**
 * Client SSE reader for POST /api/copilot/chat. Raw fetch + ReadableStream (not EventSource:
 * this is a POST). Ignores heartbeats and malformed frames; returns on [DONE]. Aborts propagate
 * as an AbortError the caller distinguishes from a real error.
 */
export interface ChatRequest {
  messages: { role: "user" | "assistant"; content: string }[];
  page_context?: string;
  /** Capped tool results from earlier turns, echoed so follow-ups don't re-run tools. */
  evidence?: { name: string; data: string }[];
}

export interface StreamCallbacks {
  onToken: (text: string) => void;
  onToolCall: (name: string, label: string) => void;
  onToolResult: (name: string, ok: boolean, summary: string, data: string) => void;
  onDone: (content: string) => void;
  onError: (detail: string) => void;
}

export async function streamChat(
  body: ChatRequest,
  signal: AbortSignal,
  cb: StreamCallbacks
): Promise<void> {
  const res = await fetch("/api/copilot/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok || !res.body) {
    let detail = res.statusText || `HTTP ${res.status}`;
    try {
      const j = (await res.json()) as { error?: string };
      if (j.error) detail = j.error;
    } catch {
      /* non-JSON error body */
    }
    cb.onError(detail);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      for (const line of frame.split("\n")) {
        const l = line.trimStart();
        if (!l.startsWith("data:")) continue; // skip ": ping" heartbeats and blanks
        const data = l.slice(5).trim();
        if (data === "[DONE]") return;
        let ev: Record<string, unknown>;
        try {
          ev = JSON.parse(data) as Record<string, unknown>;
        } catch {
          continue;
        }
        switch (ev.type) {
          case "token":
            cb.onToken(String(ev.text ?? ""));
            break;
          case "tool_call":
            cb.onToolCall(String(ev.name ?? ""), String(ev.label ?? ev.name ?? ""));
            break;
          case "tool_result":
            cb.onToolResult(
              String(ev.name ?? ""),
              Boolean(ev.ok),
              String(ev.summary ?? ""),
              String(ev.data ?? "")
            );
            break;
          case "done":
            cb.onDone(String(ev.content ?? ""));
            break;
          case "error":
            cb.onError(String(ev.detail ?? "Something went wrong."));
            break;
        }
      }
    }
  }
}
