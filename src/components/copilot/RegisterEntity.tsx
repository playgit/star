"use client";

/**
 * Rendered by detail pages to register their primary entity so the copilot's page context
 * carries the human name, not just a URL id. Registration is keyed by pathname in the provider.
 */
import { useEffect } from "react";
import { useCopilot } from "./CopilotProvider";
import type { PageEntity } from "./types";

export function RegisterEntity({ kind, id, name }: PageEntity) {
  const { registerEntity, pathname } = useCopilot();
  useEffect(() => {
    registerEntity({ kind, id, name, pathname });
  }, [kind, id, name, pathname, registerEntity]);
  return null;
}
