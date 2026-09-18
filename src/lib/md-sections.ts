/**
 * Split a markdown body on `## ` headings, keeping any preamble before the first one.
 * Shared by the copilot's help corpus (copilot/help.ts) and knowledge-doc chunking.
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
