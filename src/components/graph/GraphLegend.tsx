import { NODE_TYPES, type NodeType } from "@/lib/kg/types";
import { NodeBadge } from "./NodeBadge";

const BLURB: Record<NodeType, string> = {
  Project: "one of the repos in this portfolio",
  Technology: "a language, framework or tool",
  Component: "a piece of one project — a module, page or service",
  Concept: "an idea or pattern a session names",
  Decision: "a choice made, and why",
  Problem: "a bug or blocker",
  ExternalSystem: "something outside the codebase a project talks to",
  Session: "a /wrapup session log (hidden unless \"docs\" is on)",
  Knowledge: "a project brief, overview, theme doc or FAQ entry (hidden unless \"docs\" is on)",
};

/** Every node type, badge + one-line meaning. Server component, so it renders without JS. */
export function GraphLegend({ types = NODE_TYPES }: { types?: readonly NodeType[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-xs text-ink-2 sm:grid-cols-2">
      {types.map((t) => (
        <div key={t} className="flex items-baseline gap-2">
          <dt>
            <NodeBadge type={t} />
          </dt>
          <dd className="text-ink-3">{BLURB[t]}</dd>
        </div>
      ))}
    </dl>
  );
}
