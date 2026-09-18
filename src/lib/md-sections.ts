/**
 * Markdown helpers with no React in them, so scripts and src/lib can use them too.
 *
 * splitSections splits a body on `## ` headings, keeping any preamble before the first one.
 * The copilot's help corpus (copilot/help.ts) and knowledge-doc chunking share it.
 * stripMarkdown flattens markdown to plain text for one-liners and search snippets.
 */
export interface MdSection {
  /** The `## ` heading text, or null for the preamble. */
  heading: string | null;
  /** Section body, trimmed. Empty when a heading has nothing under it. */
  content: string;
}

export function splitSections(body: string): MdSection[] {
  const sections: MdSection[] = [];
  const parts = body.split(/^##\s+/m);
  const preamble = parts.shift()?.trim();
  if (preamble) sections.push({ heading: null, content: preamble });
  for (const part of parts) {
    const nl = part.indexOf("\n");
    const heading = (nl === -1 ? part : part.slice(0, nl)).trim();
    const content = (nl === -1 ? "" : part.slice(nl + 1)).trim();
    if (heading) sections.push({ heading, content });
  }
  return sections;
}

/** Flatten markdown to its plain text — for truncated one-liners and search snippets. */
export function stripMarkdown(text: string): string {
  return text
    .replace(/```+/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1") // links/images → label
    .replace(/(\*\*|__)(.*?)\1/g, "$2") // bold
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s.,;:!?)]|$)/g, "$1$2") // italics
    .replace(/`+/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "") // headings
    .replace(/^\s{0,3}>\s?/gm, "") // blockquotes
    .replace(/^\s*([-*+]|\d+\.)\s+/gm, "") // list markers
    // tables ([ \t], not \s: a newline must survive, or the rows run together)
    .replace(/^[ \t]*\|?[ \t:|-]*-{3}[ \t:|-]*$/gm, "") // separator rows (|---|:--:|)
    .replace(/^[ \t]*\|(.*?)\|?[ \t]*$/gm, (_, cells: string) =>
      cells
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean)
        .join(" · ")
    ) // table rows → "a · b · c"
    .replace(/\s+/g, " ")
    .trim();
}
