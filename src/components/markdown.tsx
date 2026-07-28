import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Session and project copy is authored markdown (`/wrapup` summaries) or LLM output that
 * imitates it — `**bold**`, backticked identifiers, bullet lists, the occasional table.
 * Rendering it as a raw string leaks the syntax into the page, so every long-form field
 * goes through one of these two renderers. Styling lives in the `.prose` block in globals.css.
 */

const blockComponents: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  ),
};

/** Marks that survive inline rendering; everything else unwraps to its text. */
const INLINE_ELEMENTS = ["em", "strong", "code", "del", "sup", "sub"];

export function Markdown({ children, className }: { children: string | null | undefined; className?: string }) {
  if (!children?.trim()) return null;
  return (
    <div className={className ? `prose ${className}` : "prose"}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={blockComponents}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

/**
 * One-liner contexts: table cells, card taglines, truncated headings. Paragraphs, lists and
 * headings unwrap to their text so nothing breaks `truncate`/`line-clamp`, and links unwrap
 * to their label (these often sit inside a card-wide `<Link>`, where a nested `<a>` is invalid).
 */
/** Flatten markdown to its plain text — for truncated one-liners and FTS snippets. */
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
    .replace(/\s+/g, " ")
    .trim();
}

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/**
 * FTS5 hands back a snippet of the raw session text with `<mark>` wrappers already inserted.
 * It is rendered as HTML, so everything except those wrappers must be escaped, and the
 * markdown syntax carried over from the source file has to be flattened out.
 */
export function sanitizeSnippet(snippet: string): string {
  return snippet
    .split(/(<\/?mark>)/)
    .map((part, i) => {
      if (i % 2 === 1) return part; // the <mark>/</mark> wrappers themselves
      const cleaned = stripMarkdown(part).replace(/[&<>"]/g, (c) => HTML_ESCAPES[c]);
      if (!cleaned) return /\s/.test(part) ? " " : "";
      // stripMarkdown trims, but the space either side of a highlight must survive
      return (/^\s/.test(part) ? " " : "") + cleaned + (/\s$/.test(part) ? " " : "");
    })
    .join("");
}

export function MarkdownInline({ children, className }: { children: string | null | undefined; className?: string }) {
  if (!children?.trim()) return null;
  return (
    <span className={className ? `prose prose-inline ${className}` : "prose prose-inline"}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} allowedElements={INLINE_ELEMENTS} unwrapDisallowed>
        {children}
      </ReactMarkdown>
    </span>
  );
}
