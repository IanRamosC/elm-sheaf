import type { Span } from "../diagnostics/diagnostic";

/**
 * The Markdown part of the JSON the host sends to the Elm worker, a subset of
 * mdast. Elm mirrors this union exactly, so a change here is a protocol
 * change. Positions are file-relative (the body's offset is already added).
 */
export type Node = { position: Span } & (
  | { type: "root"; children: Node[] }
  | { type: "paragraph"; children: Node[] }
  | { type: "heading"; depth: number; id: string; children: Node[] }
  | { type: "text"; value: string }
  | { type: "emphasis"; children: Node[] }
  | { type: "strong"; children: Node[] }
  | { type: "delete"; children: Node[] }
  | { type: "inlineCode"; value: string }
  | {
      type: "code";
      lang?: string;
      value: string;
      options: CodeOptions;
      highlight?: Highlight;
    }
  | { type: "blockquote"; children: Node[] }
  | {
      type: "list";
      ordered: boolean;
      start?: number;
      spread: boolean;
      children: Node[];
    }
  | { type: "listItem"; checked?: boolean; children: Node[] }
  | { type: "thematicBreak" }
  | { type: "break" }
  | {
      type: "link";
      /**
       * Where the URL is written, which a problem with it is reported at.
       * Parsing leaves it out; link checking sets it on every link, and Elm
       * requires it.
       */
      destination?: Span;
      url: string;
      title?: string;
      children: Node[];
    }
  | {
      type: "sheafLink";
      destination: Span;
      collection: string;
      slug: string;
      fragment?: string;
      title?: string;
      children: Node[];
    }
  | {
      type: "image";
      url: string;
      alt: string;
      title?: string;
      /** Set for an image in `content/` or `static/` once it is resolved. */
      local?: LocalImage;
    }
  | { type: "table"; align: TableAlignment[]; children: Node[] }
  | { type: "tableRow"; children: Node[] }
  | { type: "tableCell"; children: Node[] }
  | { type: "footnoteDefinition"; identifier: string; children: Node[] }
  | { type: "footnoteReference"; identifier: string }
  | {
      type: "containerDirective";
      name: string;
      attributes: DirectiveAttribute[];
      children: Node[];
    }
  | { type: "leafDirective"; name: string; attributes: DirectiveAttribute[] }
);

/**
 * A local image as published: `src` is the original format at the largest
 * width, and `width` and `height` are that file's. `variants[0]` lists the
 * original format's widths and the rest one configured format each; GIF and
 * SVG files are copied unchanged, so they have no variants. Paths are site
 * paths without the base path.
 */
export type LocalImage = {
  src: string;
  width: number;
  height: number;
  variants: ImageVariant[];
};

/** One format of an image at every width it is written in, narrowest first. */
export type ImageVariant = {
  mediaType: string;
  files: { path: string; width: number }[];
};

/**
 * What the options after a code fence's language ask for: the lines to mark
 * (`{…}`), to show as inserted (`ins={…}`) or deleted (`del={…}`), each once
 * and in order, and whether to number the lines (`showLineNumbers`). A fence
 * without options has no lines and no numbers.
 */
export type CodeOptions = {
  lines: { line: number; kind: CodeLineKind }[];
  lineNumbers: boolean;
};

export type CodeLineKind = "mark" | "ins" | "del";

/**
 * A code block as Shiki highlights it for the light and dark themes: the
 * block's style, and each line as tokens. Parsing leaves it out; highlighting
 * gives it to every code node but one in a language it doesn't know, which
 * Elm renders as plain lines.
 */
export type Highlight = { style: string; lines: HighlightToken[][] };

/** A run of code with one style; `style` is `""` when Shiki gives none. */
export type HighlightToken = { content: string; style: string };

/**
 * An attribute of a directive, in the order they are written. `#x` is `id`,
 * every `.y` is one `class` joined by spaces, and a bare name has value `""`.
 */
export type DirectiveAttribute = { name: string; value: string };

/** How a table column is aligned; `null` when the column has no alignment marker. */
export type TableAlignment = "left" | "right" | "center" | null;
