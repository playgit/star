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
import { NODE_TYPE_LABEL, NODE_TYPE_TOKEN, nodeTypeColor } from "./tokens";

export { NODE_TYPE_LABEL, NODE_TYPE_TOKEN, nodeTypeColor };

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
