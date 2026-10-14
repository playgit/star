/**
 * The app's side of the showcase tour (written once by `showcase runtime vendor`; yours to edit,
 * never overwritten). `ShowcaseTour.tsx` passes it to the runtime with Next's router.
 *
 * Star's tours only read: the one `write` is the search form's GET, so there is nothing to
 * `reset`. (`film --in-app` plays against the frozen snapshot through `app.snapshot` in
 * `showcase/config.json`.)
 */
import type { Adapter } from "./runtime/showcase-runtime.mjs";

export const adapter: Adapter = {
  // The copilot is kept out of a tour: globals.css hides `[data-copilot]` while <html> carries the
  // mark. It runs on every start and resume, so the search step's page load sets it again.
  beforeStart: () => {
    document.documentElement.dataset.showcaseTour = "";
  },
  onExit: () => {
    delete document.documentElement.dataset.showcaseTour;
  },
};
