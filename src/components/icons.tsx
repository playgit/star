import {
  BeakerIcon,
  BookOpenIcon,
  BuildingOfficeIcon,
  ChartBarIcon,
  CubeIcon,
  FolderIcon,
  MicrophoneIcon,
  PuzzlePieceIcon,
  ServerStackIcon,
  SparklesIcon,
  WrenchScrewdriverIcon,
} from "@heroicons/react/16/solid";

// Keyed on the category vocabulary the enrich prompt allows (scripts/enrich.ts).
const CATEGORY_ICONS: Record<string, typeof FolderIcon> = {
  "AI Platform": SparklesIcon,
  "Meetings & Speech": MicrophoneIcon,
  Analytics: ChartBarIcon,
  "Developer Tooling": WrenchScrewdriverIcon,
  "Enterprise App": BuildingOfficeIcon,
  Infrastructure: ServerStackIcon,
  "Knowledge & RAG": BookOpenIcon,
  "Framework & Standards": CubeIcon,
  "Browser Extension": PuzzlePieceIcon,
  "Prototype/POC": BeakerIcon,
  Other: FolderIcon,
};

export function CategoryIcon({ category, className }: { category: string | null; className?: string }) {
  const Icon = (category && CATEGORY_ICONS[category]) || FolderIcon;
  return <Icon className={className ?? "size-3"} aria-hidden="true" />;
}
