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

// Categorical hues (dataviz reference palette, dark-surface steps), validated as a
// set: adjacent CVD ΔE ≥ 16.7, every hue ≥ 4.8:1 text contrast on --surface-1.
// The two misc buckets stay neutral on purpose so real categories carry the color.
const CATEGORY_COLORS: Record<string, string> = {
  "AI Platform": "#9085e9",
  "Meetings & Speech": "#db6390",
  Analytics: "#3987e5",
  "Developer Tooling": "#199e70",
  "Enterprise App": "#de6935",
  Infrastructure: "#c98500",
  "Knowledge & RAG": "#21a1c4",
  "Framework & Standards": "#0a9d0a",
  "Browser Extension": "#e66767",
  "Prototype/POC": "#aaa79c",
  Other: "#898781",
};

/** Text color + soft translucent background for a category (same recipe as --accent/--accent-soft). */
export function categoryColor(category: string | null, alpha = 0.14): { fg: string; bg: string } {
  const fg = (category && CATEGORY_COLORS[category]) || "#898781";
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(fg.slice(i, i + 2), 16));
  return { fg, bg: `rgba(${r}, ${g}, ${b}, ${alpha})` };
}

export function CategoryIcon({ category, className }: { category: string | null; className?: string }) {
  const Icon = (category && CATEGORY_ICONS[category]) || FolderIcon;
  return <Icon className={className ?? "size-3"} aria-hidden="true" />;
}
