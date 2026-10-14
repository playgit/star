"use client";

/** Floating trigger that opens the drawer. Renders nothing until the copilot is confirmed on. */
import { SparklesIcon } from "@heroicons/react/24/outline";
import { useCopilot } from "./CopilotProvider";

export function CopilotLauncher() {
  const { enabled, open, setOpen } = useCopilot();
  if (!enabled || open) return null;
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label="Open copilot"
      data-copilot="launcher"
      className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full border border-hairline bg-surface-1 px-4 py-2.5 text-sm font-medium text-ink shadow-lg shadow-black/30 transition-colors hover:border-accent/40 hover:bg-surface-2"
    >
      <SparklesIcon className="size-4 text-accent" aria-hidden="true" />
      Ask
    </button>
  );
}
