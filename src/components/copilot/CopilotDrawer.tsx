"use client";

/**
 * The global copilot drawer. Streams turns from /api/copilot/chat, holds conversation history in
 * localStorage (star.db is read-only, so chat never touches the server DB), and renders the SSE
 * event stream as a patchable "last message". Renders nothing when the copilot is disabled.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUpIcon,
  ClockIcon,
  PlusIcon,
  StopIcon,
  XMarkIcon,
  SparklesIcon,
  CheckCircleIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";
import { useCopilot } from "./CopilotProvider";
import { streamChat, type ChatRequest } from "./stream";
import { describePage, clampContext } from "./context";
import { suggestionsFor, followupsFor } from "./suggestions";
import { EVIDENCE_TOTAL_CAP } from "@/lib/copilot/shared";
import type { Activity, Conversation, CopilotMessage, Evidence } from "./types";

const STORAGE_KEY = "star.copilot.conversations";
const WIDTH_KEY = "star.copilot.width";
const MAX_CONVERSATIONS = 50;

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `c-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  }
}

export function CopilotDrawer() {
  const { enabled, model, open, setOpen, entity, pathname, pendingPrompt, clearPendingPrompt } =
    useCopilot();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [view, setView] = useState<"chat" | "history">("chat");
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [useContext, setUseContext] = useState(true);
  const [width, setWidth] = useState(440);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const descriptor = useMemo(() => describePage(pathname, entity), [pathname, entity]);
  const current = conversations.find((c) => c.id === currentId) ?? null;
  const messages = useMemo(() => current?.messages ?? [], [current]);

  // ---- persistence -------------------------------------------------------
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Conversation[];
        if (Array.isArray(parsed)) setConversations(parsed);
      }
      const w = Number(localStorage.getItem(WIDTH_KEY));
      if (Number.isFinite(w) && w >= 340) setWidth(Math.min(w, 720));
    } catch {
      /* ignore */
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations.slice(0, MAX_CONVERSATIONS)));
    } catch {
      /* quota — ignore */
    }
  }, [conversations, loaded]);

  // ---- autoscroll + focus -----------------------------------------------
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, streaming]);

  useEffect(() => {
    if (open && view === "chat") textareaRef.current?.focus();
  }, [open, view]);

  // Auto-grow the composer to fit its content (up to the CSS max-height, then it scrolls).
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [input, open, view]);

  // Ask-button / chip handoff: send immediately when flagged, otherwise prefill for editing.
  useEffect(() => {
    if (open && pendingPrompt !== null) {
      clearPendingPrompt();
      setView("chat");
      if (pendingPrompt.autoSend) {
        void send(pendingPrompt.text);
      } else {
        setInput(pendingPrompt.text);
        textareaRef.current?.focus();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send is stable per render pass
  }, [open, pendingPrompt, clearPendingPrompt]);

  // Abort any in-flight stream when the route changes.
  useEffect(() => {
    return () => abortRef.current?.abort();
  }, [pathname]);

  // ---- streaming ---------------------------------------------------------
  const patchLastAssistant = useCallback(
    (convId: string, fn: (m: CopilotMessage) => CopilotMessage) => {
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== convId) return c;
          const msgs = c.messages.slice();
          const idx = msgs.length - 1;
          if (idx >= 0 && msgs[idx].role === "assistant") msgs[idx] = fn(msgs[idx]);
          return { ...c, messages: msgs, updatedAt: Date.now() };
        })
      );
    },
    []
  );

  async function send(text: string) {
    const content = text.trim();
    if (!content || streaming) return;

    let convId = currentId;
    const prior = convId ? (conversations.find((c) => c.id === convId)?.messages ?? []) : [];

    const userMsg: CopilotMessage = { role: "user", content };
    const assistantMsg: CopilotMessage = { role: "assistant", content: "", activities: [] };

    if (!convId) {
      convId = newId();
      const conv: Conversation = {
        id: convId,
        title: content.slice(0, 60),
        updatedAt: Date.now(),
        messages: [userMsg, assistantMsg],
      };
      setConversations((prev) => [conv, ...prev]);
      setCurrentId(convId);
    } else {
      const id = convId;
      setConversations((prev) =>
        prev.map((c) =>
          c.id === id
            ? { ...c, updatedAt: Date.now(), messages: [...c.messages, userMsg, assistantMsg] }
            : c
        )
      );
    }

    setInput("");
    setView("chat");

    const apiMessages = [...prior, userMsg]
      .filter((m) => m.content.trim().length > 0)
      .map((m) => ({ role: m.role, content: m.content }));
    const body: ChatRequest = { messages: apiMessages };
    if (useContext) body.page_context = clampContext(descriptor.context);
    const evidence = collectEvidence(prior);
    if (evidence.length) body.evidence = evidence;

    const ac = new AbortController();
    abortRef.current = ac;
    setStreaming(true);
    const id = convId;
    try {
      await streamChat(body, ac.signal, {
        onToken: (t) => patchLastAssistant(id, (m) => ({ ...m, content: m.content + t })),
        onToolCall: (name, label) =>
          patchLastAssistant(id, (m) => ({
            ...m,
            activities: [...(m.activities ?? []), { name, label, done: false }],
          })),
        onToolResult: (name, ok, summary, data) =>
          patchLastAssistant(id, (m) => ({
            ...m,
            activities: markActivityDone(m.activities, name, ok, summary),
            evidence:
              ok && data ? [...(m.evidence ?? []), { name, data }] : m.evidence,
          })),
        onDone: (finalContent) =>
          patchLastAssistant(id, (m) => ({ ...m, content: finalContent || m.content })),
        onError: (detail) => patchLastAssistant(id, (m) => ({ ...m, error: detail })),
      });
    } catch (e) {
      if ((e as Error).name === "AbortError")
        patchLastAssistant(id, (m) => ({ ...m, stopped: true }));
      else patchLastAssistant(id, (m) => ({ ...m, error: (e as Error).message }));
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  function newChat() {
    abortRef.current?.abort();
    setCurrentId(null);
    setView("chat");
    setInput("");
    textareaRef.current?.focus();
  }

  function openThread(id: string) {
    abortRef.current?.abort();
    setCurrentId(id);
    setView("chat");
  }

  // ---- width resizer -----------------------------------------------------
  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const onMove = (ev: PointerEvent) => {
      const w = Math.min(720, Math.max(340, window.innerWidth - ev.clientX));
      setWidth(w);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      // width is persisted by the effect below whenever it settles
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }
  // persist width whenever it settles
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(WIDTH_KEY, String(width));
    } catch {
      /* ignore */
    }
  }, [width, loaded]);

  if (!enabled || !open) return null;

  const suggestions = suggestionsFor(pathname, entity);
  const lastMsg = messages[messages.length - 1];
  const showFollowups =
    !streaming && lastMsg?.role === "assistant" && !!lastMsg.content && !lastMsg.error;
  const followups = showFollowups
    ? (() => {
        const mined = followupsFor(lastMsg.content);
        return mined.length ? mined : suggestions.slice(0, 2);
      })()
    : [];

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-label="Copilot" data-copilot="drawer">
      <button
        type="button"
        aria-label="Close copilot"
        className="flex-1 cursor-default bg-black/30"
        onClick={() => setOpen(false)}
      />
      <aside
        className="relative flex h-full flex-col border-l border-hairline bg-page shadow-2xl shadow-black/50"
        style={{ width }}
      >
        {/* resize handle */}
        <div
          onPointerDown={startResize}
          className="absolute left-0 top-0 h-full w-1 cursor-ew-resize hover:bg-accent/40"
          aria-hidden="true"
        />

        {/* header */}
        <header className="flex items-center gap-2 border-b border-hairline px-4 py-3">
          <span className="grid size-6 place-items-center rounded-md bg-accent-soft text-accent">
            <SparklesIcon className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink">Copilot</div>
            {model && <div className="truncate text-[11px] text-ink-3">{model}</div>}
          </div>
          <div className="ml-auto flex items-center gap-1">
            <IconBtn label="New chat" onClick={newChat}>
              <PlusIcon className="size-4" />
            </IconBtn>
            <IconBtn
              label="History"
              onClick={() => setView((v) => (v === "history" ? "chat" : "history"))}
              active={view === "history"}
            >
              <ClockIcon className="size-4" />
            </IconBtn>
            <IconBtn label="Close" onClick={() => setOpen(false)}>
              <XMarkIcon className="size-4" />
            </IconBtn>
          </div>
        </header>

        {/* body */}
        {view === "history" ? (
          <HistoryList
            conversations={conversations}
            currentId={currentId}
            onOpen={openThread}
            onDelete={(id) =>
              setConversations((prev) => prev.filter((c) => c.id !== id))
            }
          />
        ) : (
          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {messages.length === 0 ? (
              <EmptyState suggestions={suggestions} onPick={(p) => send(p)} />
            ) : (
              messages.map((m, i) => (
                <MessageBubble key={i} message={m} streaming={streaming && i === messages.length - 1} />
              ))
            )}
            {showFollowups && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {followups.map((s) => (
                  <Chip key={s.label} onClick={() => send(s.prompt)}>
                    {s.label}
                  </Chip>
                ))}
              </div>
            )}
          </div>
        )}

        {/* composer */}
        {view === "chat" && (
          <div className="border-t border-hairline px-4 py-3">
            <button
              type="button"
              onClick={() => setUseContext((v) => !v)}
              className={`mb-2 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ${
                useContext
                  ? "border-accent/40 bg-accent-soft text-accent"
                  : "border-hairline bg-surface-1 text-ink-3 line-through"
              }`}
              title="Toggle sending the current page as context"
            >
              {descriptor.label}
            </button>
            <div className="flex items-end gap-2 rounded-xl border border-hairline bg-surface-1 px-3 py-2 focus-within:border-accent/50">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                rows={1}
                placeholder="Ask about your portfolio…"
                className="max-h-48 flex-1 resize-none overflow-y-auto bg-transparent text-sm leading-6 text-ink outline-none placeholder:text-ink-3"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={stop}
                  aria-label="Stop"
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-ink transition-colors hover:text-accent"
                >
                  <StopIcon className="size-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => send(input)}
                  disabled={!input.trim()}
                  aria-label="Send"
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <ArrowUpIcon className="size-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

/** Evidence from the last two assistant turns, oldest first, capped to the server budget. */
function collectEvidence(prior: CopilotMessage[]): Evidence[] {
  const turns = prior.filter((m) => m.role === "assistant" && m.evidence?.length).slice(-2);
  const out: Evidence[] = [];
  let total = 0;
  for (const turn of turns) {
    for (const e of turn.evidence ?? []) {
      if (total + e.data.length > EVIDENCE_TOTAL_CAP) return out;
      total += e.data.length;
      out.push(e);
    }
  }
  return out;
}

function markActivityDone(
  activities: Activity[] | undefined,
  name: string,
  ok: boolean,
  summary: string
): Activity[] {
  const list = (activities ?? []).slice();
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].name === name && !list[i].done) {
      list[i] = { ...list[i], done: true, ok, summary };
      return list;
    }
  }
  return list;
}

// ---- subcomponents -------------------------------------------------------

/** Internal links navigate client-side (drawer stays open); external open a new tab. */
const markdownComponents: Components = {
  a: ({ href, children }) => {
    const url = href ?? "";
    if (url.startsWith("/")) {
      return <Link href={url}>{children}</Link>;
    }
    return (
      <a href={url} target="_blank" rel="noreferrer">
        {children}
      </a>
    );
  },
};

function MessageBubble({ message, streaming }: { message: CopilotMessage; streaming: boolean }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-surface-2 px-3 py-2 text-sm text-ink">
          {message.content}
        </div>
      </div>
    );
  }

  const hasBody = message.content.trim().length > 0;
  return (
    <div className="space-y-2">
      {message.activities?.map((a, i) => (
        <ActivityRow key={i} activity={a} />
      ))}
      {message.error ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {message.error}
        </div>
      ) : hasBody ? (
        <div className="prose prose-sm">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
            {message.content}
          </ReactMarkdown>
        </div>
      ) : streaming ? (
        <div className="flex items-center gap-1.5 text-xs text-ink-3">
          <span className="size-1.5 animate-pulse rounded-full bg-ink-3" />
          Thinking…
        </div>
      ) : message.stopped ? (
        <div className="text-xs text-ink-3">Stopped.</div>
      ) : (
        <div className="text-xs text-ink-3">No answer was produced.</div>
      )}
      {message.stopped && hasBody && <div className="text-[11px] text-ink-3">Stopped.</div>}
    </div>
  );
}

function ActivityRow({ activity }: { activity: Activity }) {
  return (
    <div className="flex items-center gap-2 text-[11px] text-ink-3">
      {!activity.done ? (
        <span className="size-3 shrink-0 animate-spin rounded-full border border-ink-3 border-t-transparent" />
      ) : activity.ok ? (
        <CheckCircleIcon className="size-3.5 shrink-0 text-[var(--good)]" />
      ) : (
        <ExclamationCircleIcon className="size-3.5 shrink-0 text-red-400" />
      )}
      <span className="truncate">{activity.done ? activity.summary || activity.label : activity.label}</span>
    </div>
  );
}

function EmptyState({
  suggestions,
  onPick,
}: {
  suggestions: { label: string; prompt: string }[];
  onPick: (prompt: string) => void;
}) {
  return (
    <div className="flex h-full flex-col justify-center gap-4 py-6">
      <div className="text-center">
        <div className="text-sm font-medium text-ink">Ask about your portfolio</div>
        <div className="mt-1 text-xs text-ink-3">
          Projects, sessions, technologies, or how to use the dashboard.
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        {suggestions.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => onPick(s.prompt)}
            className="rounded-lg border border-hairline bg-surface-1 px-3 py-2 text-left text-xs text-ink-2 transition-colors hover:border-accent/40 hover:bg-surface-2 hover:text-ink"
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function HistoryList({
  conversations,
  currentId,
  onOpen,
  onDelete,
}: {
  conversations: Conversation[];
  currentId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  if (!conversations.length) {
    return (
      <div className="flex-1 px-4 py-6 text-center text-xs text-ink-3">No conversations yet.</div>
    );
  }
  return (
    <div className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
      {[...conversations]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((c) => (
          <div
            key={c.id}
            className={`group flex items-center gap-2 rounded-lg border px-3 py-2 transition-colors ${
              c.id === currentId
                ? "border-accent/40 bg-surface-2"
                : "border-transparent hover:border-hairline hover:bg-surface-2"
            }`}
          >
            <button type="button" onClick={() => onOpen(c.id)} className="min-w-0 flex-1 text-left">
              <div className="truncate text-xs text-ink">{c.title || "Untitled"}</div>
              <div className="text-[11px] text-ink-3">{relativeTime(c.updatedAt)}</div>
            </button>
            <button
              type="button"
              onClick={() => onDelete(c.id)}
              aria-label="Delete conversation"
              className="opacity-0 transition-opacity group-hover:opacity-100"
            >
              <XMarkIcon className="size-3.5 text-ink-3 hover:text-red-400" />
            </button>
          </div>
        ))}
    </div>
  );
}

function IconBtn({
  children,
  label,
  onClick,
  active,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`inline-flex size-8 items-center justify-center rounded-md transition-colors hover:bg-surface-2 hover:text-ink ${
        active ? "bg-surface-2 text-ink" : "text-ink-3"
      }`}
    >
      {children}
    </button>
  );
}

function Chip({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center rounded-full border border-hairline bg-surface-1 px-2.5 py-0.5 text-[11px] text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
    >
      {children}
    </button>
  );
}

function relativeTime(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}
