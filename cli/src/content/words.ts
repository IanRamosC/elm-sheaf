import type { Node } from "../markdown/tree";

// Without a locale, ICU still splits Chinese, Japanese and Thai by dictionary.
// The site's language lives in Elm, so the host doesn't know it.
const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** The number of words in `text`, as Unicode's word boundaries find them. */
export function countWords(text: string): number {
  let count = 0;
  for (const segment of segmenter.segment(text)) {
    if (segment.isWordLike) count++;
  }
  return count;
}

/**
 * The words a reader reads in a tree: its text, inline code and code blocks.
 * URLs, link titles and image descriptions are left out. Blocks are put on
 * lines of their own, so the last word of one never runs into the next.
 */
export function textOf(node: Node): string {
  switch (node.type) {
    case "text":
    case "inlineCode":
    case "code":
      return node.value;
    case "break":
      return "\n";
    default:
      if (!("children" in node)) return "";
      return node.children.map(textOf).join(INLINE.has(node.type) ? "" : "\n");
  }
}

/** The nodes whose children are runs of text, joined without a break. */
const INLINE = new Set<Node["type"]>([
  "paragraph",
  "heading",
  "emphasis",
  "strong",
  "delete",
  "link",
  "sheafLink",
  "tableCell",
]);
