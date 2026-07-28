"use client";

/**
 * A small, quiet icon button placed next to a page section. Opens the drawer and sends the
 * section-specific prompt immediately (same behavior as the suggestion chips). Accepts prompt
 * as a function so names resolve at click time. Renders nothing when the copilot is disabled.
 */
import { SparklesIcon } from "@heroicons/react/24/outline";
import { useCopilot } from "./CopilotProvider";

export function AskButton({
  prompt,
  label = "Ask the copilot",
}: {
  prompt: string | (() => string);
  label?: string;
}) {
  const { enabled, openWith } = useCopilot();
  if (!enabled) return null;
  return (
    <button
      type="button"
      onClick={() => openWith(typeof prompt === "function" ? prompt() : prompt, { send: true })}
      aria-label={label}
      className="tip inline-flex size-6 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-surface-2 hover:text-accent"
      data-tip={label}
    >
      <SparklesIcon className="size-4" aria-hidden="true" />
    </button>
  );
}
