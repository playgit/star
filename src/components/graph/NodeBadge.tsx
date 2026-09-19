import {
  BookOpenIcon,
  CpuChipIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon,
  GlobeAltIcon,
  LightBulbIcon,
  PuzzlePieceIcon,
  RectangleStackIcon,
  ScaleIcon,
} from "@heroicons/react/16/solid";
import type { NodeType } from "@/lib/kg/types";

const ICONS: Record<NodeType, typeof RectangleStackIcon> = {
  Project: RectangleStackIcon,
  Technology: CpuChipIcon,
  Component: PuzzlePieceIcon,
  Concept: LightBulbIcon,
  Decision: ScaleIcon,
  Problem: ExclamationTriangleIcon,
  ExternalSystem: GlobeAltIcon,
  Session: DocumentTextIcon,
  Knowledge: BookOpenIcon,
};

// Session and Knowledge share --kg-doc: both are "a document, not an extracted entity" to a reader,
// and the eight --kg-* tokens mirror the dataviz skill's eight-hue cap. Validated with the skill's
// script: it fails the all-pairs CVD gate (same as the project CATEGORY_COLORS set), which is why
// every use here pairs the colour with an icon and the type name — identity is never colour alone.
const TOKENS: Record<NodeType, string> = {
  Project: "--kg-project",
  Technology: "--kg-technology",
  Component: "--kg-component",
  Concept: "--kg-concept",
  Decision: "--kg-decision",
  Problem: "--kg-problem",
  ExternalSystem: "--kg-external",
  Session: "--kg-doc",
  Knowledge: "--kg-doc",
};

export function nodeTypeColor(type: NodeType): string {
  return `var(${TOKENS[type]})`;
}

export const NODE_TYPE_LABEL: Record<NodeType, string> = {
  Project: "Project",
  Technology: "Technology",
  Component: "Component",
  Concept: "Concept",
  Decision: "Decision",
  Problem: "Problem",
  ExternalSystem: "External system",
  Session: "Session",
  Knowledge: "Knowledge",
};

/** A node type's icon on its colour, with the type name unless `label={false}` (a legend row supplies it). */
export function NodeBadge({ type, label = true }: { type: NodeType; label?: boolean }) {
  const Icon = ICONS[type];
  const color = nodeTypeColor(type);
  return (
    <span
      title={NODE_TYPE_LABEL[type]}
      style={{ color, backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)` }}
      className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium"
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {label ? NODE_TYPE_LABEL[type] : null}
    </span>
  );
}
