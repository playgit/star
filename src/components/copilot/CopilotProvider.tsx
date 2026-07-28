"use client";

/**
 * Global copilot context, mounted in the app shell. Holds the config gate, open/closed state,
 * the pending-prompt slot used by Ask buttons/chips, and the registered page entity (keyed by
 * pathname so a stale entity from the previous route is ignored). No-op safe defaults mean
 * nothing breaks when the copilot is disabled.
 */
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { PageEntity, RegisteredEntity } from "./types";

export interface PendingPrompt {
  text: string;
  /** true = send immediately on open; false = prefill the composer for editing. */
  autoSend: boolean;
}

interface CopilotContextValue {
  enabled: boolean;
  model: string | null;
  ready: boolean; // config probe resolved
  open: boolean;
  setOpen: (open: boolean) => void;
  openWith: (prompt: string, opts?: { send?: boolean }) => void;
  pendingPrompt: PendingPrompt | null;
  clearPendingPrompt: () => void;
  entity: PageEntity | null;
  registerEntity: (entity: RegisteredEntity) => void;
  pathname: string;
}

const noop = () => {};

const CopilotContext = createContext<CopilotContextValue>({
  enabled: false,
  model: null,
  ready: false,
  open: false,
  setOpen: noop,
  openWith: noop,
  pendingPrompt: null,
  clearPendingPrompt: noop,
  entity: null,
  registerEntity: noop,
  pathname: "/",
});

export function useCopilot() {
  return useContext(CopilotContext);
}

export function CopilotProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [config, setConfig] = useState<{ enabled: boolean; model: string | null; ready: boolean }>({
    enabled: false,
    model: null,
    ready: false,
  });
  const [open, setOpen] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<PendingPrompt | null>(null);
  const [registered, setRegistered] = useState<RegisteredEntity | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/copilot/config")
      .then((r) => (r.ok ? r.json() : { enabled: false, model: null }))
      .then((c: { enabled?: boolean; model?: string | null }) => {
        if (!cancelled) setConfig({ enabled: !!c.enabled, model: c.model ?? null, ready: true });
      })
      .catch(() => {
        if (!cancelled) setConfig({ enabled: false, model: null, ready: true });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const openWith = useCallback((prompt: string, opts?: { send?: boolean }) => {
    setPendingPrompt({ text: prompt, autoSend: opts?.send === true });
    setOpen(true);
  }, []);

  const clearPendingPrompt = useCallback(() => setPendingPrompt(null), []);

  const registerEntity = useCallback((entity: RegisteredEntity) => {
    setRegistered(entity);
  }, []);

  // Only surface the entity when it belongs to the current route.
  const entity = registered && registered.pathname === pathname ? registered : null;

  const value: CopilotContextValue = {
    enabled: config.enabled,
    model: config.model,
    ready: config.ready,
    open,
    setOpen,
    openWith,
    pendingPrompt,
    clearPendingPrompt,
    entity,
    registerEntity,
    pathname,
  };

  return <CopilotContext.Provider value={value}>{children}</CopilotContext.Provider>;
}
