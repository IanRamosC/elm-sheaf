import type { Code, Nodes, Parents } from "mdast";
import { definitions } from "mdast-util-definitions";
import {
  type ContainerDirective,
  directiveFromMarkdown,
  type LeafDirective,
} from "mdast-util-directive";
import {
  type Extension,
  fromMarkdown,
  type Handle,
  type Options,
} from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { directive } from "micromark-extension-directive";
import { gfm } from "micromark-extension-gfm";
import { normalizeUri } from "micromark-util-sanitize-uri";
import type { SourceDocument } from "../content/document";
import type { Diagnostic, Span } from "../diagnostics/diagnostic";
import type { Recovered } from "../result";
import { parseCodeOptions } from "./code-options";
import { HeadingIds } from "./heading-id";
import type { CodeOptions, DirectiveAttribute, Node } from "./tree";

/** The parts of a document that its parse reads. */
export type MarkdownSource = Pick<
  SourceDocument,
  "body" | "bodyStartLine" | "sourcePath"
>;

type SourcePosition = NonNullable<Nodes["position"]>;
type SourcePoint = SourcePosition["start"];

const directiveTree = directiveFromMarkdown({ verbose: true });
// Containers and leaves share one handler for the end of their attributes.
// Without it no directive would get its attributes, so a release of
// mdast-util-directive that renames it must fail here, not quietly.
const exitAttributes = directiveTree.exit?.directiveLeafAttributes;
if (exitAttributes === undefined) {
  throw new Error(
    "mdast-util-directive has no `directiveLeafAttributes` exit handler.",
  );
}

/**
 * Keeps the first value of an attribute written twice, which is reported,
 * where `mdast-util-directive` keeps the last. Classes still combine.
 */
const keepFirstValue: Handle = function (token) {
  const seen = new Set<string>();
  this.data.directiveAttributes = this.data.directiveAttributes?.filter(
    ([name]) => {
      if (name === "class") return true;
      if (seen.has(name)) return false;
      seen.add(name);
      return true;
    },
  );
  exitAttributes.call(this, token);
};

const firstAttributeValue: Extension = {
  exit: {
    directiveContainerAttributes: keepFirstValue,
    directiveLeafAttributes: keepFirstValue,
  },
};

/** The syntax Sheaf reads. It holds no state, so every document shares it. */
const MARKDOWN_OPTIONS: Options = {
  // Text directives (`:name[…]`) are not part of Sheaf, so their syntax is
  // left out and prose such as `12:30` stays plain CommonMark everywhere,
  // image descriptions and heading ids included.
  extensions: [gfm(), { flow: directive().flow }],
  // `verbose` records where a container's opening and closing fences are.
  // Later extensions replace the handlers of earlier ones.
  mdastExtensions: [gfmFromMarkdown(), directiveTree, firstAttributeValue],
};

/**
 * Parses a document's body (CommonMark plus GFM tables, task lists,
 * strikethrough, footnotes and autolinks, and container and leaf directives)
 * into the protocol tree. Raw HTML is an error: every occurrence is reported,
 * not just the first.
 *
 * Each problem has a fallback, so the tree still goes through every later
 * check: raw HTML and a labelled excerpt marker are left out, a label is
 * dropped, an unclosed component gives way to its children, and bad code
 * options are ignored.
 */
export function parseMarkdown(
  document: MarkdownSource,
): Recovered<Node, Diagnostic> {
  const root = fromMarkdown(document.body, MARKDOWN_OPTIONS);
  const definitionFor = definitions(root);
  const headingIds = new HeadingIds();
  const errors: Diagnostic[] = [];
  const lineOffset = document.bodyStartLine - 1;

  function spanOf(node: Nodes): Span {
    return toSpan(node.position ?? missingPosition(node));
  }

  function toSpan({ start, end }: SourcePosition): Span {
    return {
      start: { line: start.line + lineOffset, column: start.column },
      end: { line: end.line + lineOffset, column: end.column },
    };
  }

  function problem(
    title: string,
    span: Span,
    message: string,
    hint?: string,
  ): Diagnostic {
    return {
      severity: "error",
      title,
      message,
      sourcePath: document.sourcePath,
      span,
      ...(hint === undefined ? {} : { hint }),
    };
  }

  function convertChildren(node: Parents): Node[] {
    // Inline HTML arrives one tag at a time, so `<b>bold</b>` is two nodes.
    // The closing tag of an element already reported is not a second problem.
    const reportedTags = new Set<string>();
    return node.children.flatMap((child) => {
      if (child.type === "definition") return [];
      if (child.type === "html") {
        const closing = tagName(CLOSING_TAG, child.value);
        if (closing !== undefined && reportedTags.delete(closing)) return [];
        const opening = tagName(OPENING_TAG, child.value);
        if (opening !== undefined) reportedTags.add(opening);
      }
      return convert(child);
    });
  }

  /**
   * The attributes in the order they are written. `mdast-util-directive` gives
   * them as an object, which loses that order and any repeat, so the names
   * are read again from the source; the values still come from the object,
   * with their character references decoded.
   */
  function attributesOf(
    node: ContainerDirective | LeafDirective,
    position: Span,
  ): DirectiveAttribute[] {
    const values = node.attributes ?? {};
    const { start } = node.position ?? missingPosition(node);
    const attributes: DirectiveAttribute[] = [];
    const repeated = new Set<string>();
    for (const name of attributeNames(document.body, offsetOf(node, start))) {
      if (!attributes.some((attribute) => attribute.name === name)) {
        // Not `values[name]`, which for `__proto__` is the object's prototype.
        const value = Object.hasOwn(values, name) ? values[name] : undefined;
        attributes.push({ name, value: value ?? "" });
      } else if (name !== "class" && !repeated.has(name)) {
        // Classes combine, so only other names can be written twice.
        repeated.add(name);
        errors.push(
          problem(
            "DUPLICATE ATTRIBUTE",
            position,
            `The \`${name}\` attribute is written twice.`,
          ),
        );
      }
    }
    return attributes;
  }

  function reportLabel(position: Span): void {
    errors.push(
      problem(
        "DIRECTIVE LABEL",
        position,
        "Components don't take a `[label]` in this version of Sheaf.",
        'Pass the text as an attribute instead, such as `::youtube{title="My video"}`.',
      ),
    );
  }

  /**
   * The excerpt marker takes no label, and since a label never reaches Elm,
   * it is reported here in the words Elm uses for a marker with attributes.
   */
  function reportMarkerLabel(position: Span): void {
    errors.push(
      problem(
        "BAD EXCERPT MARKER",
        position,
        "The `::more` that ends the excerpt takes no attributes and no label.",
        "Put one `::more` on its own line where the excerpt should end.",
      ),
    );
  }

  /**
   * A container without a closing fence runs to the end of the document,
   * swallowing everything after it. One that an outer fence closes ends
   * earlier, and is not a problem. Reports a container left open, and says
   * whether it is closed.
   */
  function checkClosed(node: ContainerDirective): boolean {
    const fences = node.data?.position;
    const { end } = node.position ?? missingPosition(node);
    if (fences?.closing || offsetOf(node, end) < document.body.length) {
      return true;
    }
    errors.push(
      problem(
        "UNCLOSED COMPONENT",
        toSpan(fences?.opening ?? missingPosition(node)),
        `The \`${node.name}\` component is never closed, so it would take in the rest of the document.`,
        "Close it with a line holding only `:::`.",
      ),
    );
    return false;
  }

  /**
   * The options written after the fence's language, read from the source so
   * that a problem is located at its column, even in a quote or a list. An
   * indented code block has no fence, so it has no options.
   */
  function codeOptionsOf(node: Code): CodeOptions {
    const { start } = node.position ?? missingPosition(node);
    const lineStart = offsetOf(node, start);
    const lineEnd = document.body.indexOf("\n", lineStart);
    const fenceLine = document.body
      .slice(lineStart, lineEnd === -1 ? undefined : lineEnd)
      .trimEnd();
    const beforeMeta = FENCE_BEFORE_META.exec(fenceLine);
    if (beforeMeta === null) return { lines: [], lineNumbers: false };
    const [withLanguage, fence = "", language = ""] = beforeMeta;
    const metaStart = isOption(language) ? fence.length : withLanguage.length;
    const lineCount =
      node.value === "" ? 0 : node.value.split(/\r\n|\r|\n/).length;
    const options = parseCodeOptions(fenceLine.slice(metaStart), lineCount);
    if (options.ok) return options.value;

    const { message, offset, length } = options.error;
    const line = start.line + lineOffset;
    const column = start.column + metaStart + offset;
    errors.push(
      problem(
        "BAD CODE OPTIONS",
        {
          start: { line, column },
          end: { line, column: column + length },
        },
        message,
        "Write options after the language, such as `elm {2,4-5} ins={7} del={6} showLineNumbers`.",
      ),
    );
    return { lines: [], lineNumbers: false };
  }

  // Returns a list because raw HTML converts to nothing (it is reported instead).
  function convert(node: Nodes): Node[] {
    const position = spanOf(node);
    switch (node.type) {
      case "root":
      case "paragraph":
      case "emphasis":
      case "strong":
      case "delete":
      case "blockquote":
      case "tableRow":
      case "tableCell":
        return [{ type: node.type, position, children: convertChildren(node) }];
      case "heading":
        return [
          {
            type: "heading",
            position,
            depth: node.depth,
            id: headingIds.next(plainText(node)),
            children: convertChildren(node),
          },
        ];
      case "text":
      case "inlineCode":
        return [{ type: node.type, position, value: node.value }];
      case "code": {
        const lang = languageOf(node);
        return [
          {
            type: "code",
            position,
            ...(lang ? { lang } : {}),
            value: node.value,
            options: codeOptionsOf(node),
          },
        ];
      }
      case "list":
        return [
          {
            type: "list",
            position,
            ordered: node.ordered ?? false,
            ...(node.start != null ? { start: node.start } : {}),
            spread: node.spread ?? false,
            children: convertChildren(node),
          },
        ];
      case "listItem":
        return [
          {
            type: "listItem",
            position,
            ...(node.checked != null ? { checked: node.checked } : {}),
            children: convertChildren(node),
          },
        ];
      case "thematicBreak":
      case "break":
        return [{ type: node.type, position }];
      case "link":
        return [
          {
            type: "link",
            position,
            url: node.url,
            ...(node.title ? { title: node.title } : {}),
            children: convertChildren(node),
          },
        ];
      case "linkReference": {
        const definition = resolve(node.identifier);
        return [
          {
            type: "link",
            position,
            url: definition.url,
            ...(definition.title ? { title: definition.title } : {}),
            children: convertChildren(node),
          },
        ];
      }
      case "image":
        return [
          {
            type: "image",
            position,
            url: node.url,
            alt: node.alt ?? "",
            ...(node.title ? { title: node.title } : {}),
          },
        ];
      case "imageReference": {
        const definition = resolve(node.identifier);
        return [
          {
            type: "image",
            position,
            url: definition.url,
            alt: node.alt ?? "",
            ...(definition.title ? { title: definition.title } : {}),
          },
        ];
      }
      case "table":
        return [
          {
            type: "table",
            position,
            align: node.align ?? [],
            children: convertChildren(node),
          },
        ];
      case "footnoteDefinition":
        return [
          {
            type: "footnoteDefinition",
            position,
            identifier: footnoteId(node.identifier),
            children: convertChildren(node),
          },
        ];
      case "footnoteReference":
        return [
          {
            type: "footnoteReference",
            position,
            identifier: footnoteId(node.identifier),
          },
        ];
      case "containerDirective": {
        const [first, ...rest] = node.children;
        const labelled =
          first?.type === "paragraph" && first.data?.directiveLabel === true;
        if (labelled) reportLabel(position);
        const content = labelled ? { ...node, children: rest } : node;
        const closed = checkClosed(node);
        const attributes = attributesOf(node, position);
        if (!closed) return convertChildren(content);
        return [
          {
            type: "containerDirective",
            position,
            name: node.name,
            attributes,
            children: convertChildren(content),
          },
        ];
      }
      case "leafDirective":
        if (node.children.length > 0) {
          if (node.name === "more") {
            reportMarkerLabel(position);
            return [];
          }
          reportLabel(position);
        }
        return [
          {
            type: "leafDirective",
            position,
            name: node.name,
            attributes: attributesOf(node, position),
          },
        ];
      case "html":
        errors.push(
          problem(
            "RAW HTML",
            position,
            `This document contains raw HTML (\`${firstLine(node.value)}\`).`,
            "Raw HTML is not supported. Use a component instead.",
          ),
        );
        return [];
      default:
        throw new Error(`Unsupported Markdown node type: ${node.type}`);
    }
  }

  // mdast only creates a reference node when its definition exists.
  function resolve(identifier: string) {
    const definition = definitionFor(identifier);
    if (!definition) {
      throw new Error(`Reference \`${identifier}\` has no definition`);
    }
    return definition;
  }

  const [tree] = convert(root);
  if (!tree) throw new Error("A Markdown root converts to one node");
  return { value: tree, problems: errors };
}

/**
 * The language of a code block. mdast takes the info string up to the first
 * space as the language, so options written against it (`elm{2}`), or with no
 * language at all (`{2}`, `showLineNumbers`), are split off here.
 */
function languageOf(node: Code): string | undefined {
  if (!node.lang) return undefined;
  const brace = node.lang.indexOf("{");
  const language = brace === -1 ? node.lang : node.lang.slice(0, brace);
  return isOption(language) ? undefined : language;
}

/** Whether the first word of a fence is an option rather than a language. */
function isOption(word: string): boolean {
  return (
    word === "showLineNumbers" ||
    word.startsWith("ins=") ||
    word.startsWith("del=")
  );
}

// A code fence up to its options: the fence, then the language, which ends at
// a space or at the `{` of options written against it.
const FENCE_BEFORE_META = /^((?:`{3,}|~{3,})[ \t]*)([^ \t{]*)[ \t]*/;

/** The text of a heading with emphasis and other markup stripped. */
function plainText(node: Nodes): string {
  if (node.type === "text" || node.type === "inlineCode") return node.value;
  return "children" in node ? node.children.map(plainText).join("") : "";
}

/**
 * Footnote identifiers become `id`s and `#` links, so they are made URL-safe
 * the way `mdast-util-to-hast` does. `normalizeUri` keeps existing escapes,
 * so `[^é]` and `[^%C3%A9]` are the same footnote, as on GitHub.
 */
function footnoteId(identifier: string): string {
  return normalizeUri(identifier.toLowerCase());
}

function missingPosition(node: Nodes): never {
  throw new Error(`Markdown ${node.type} node has no position`);
}

function offsetOf(node: Nodes, point: SourcePoint): number {
  if (point.offset === undefined) {
    throw new Error(`Markdown ${node.type} node has no offset`);
  }
  return point.offset;
}

// One attribute inside `{…}`: an `#id` or `.class` shortcut, or a name with an
// optional value, as `micromark-extension-directive` reads it.
const ATTRIBUTE =
  /\s*(?:([#.])[^\s#.}]*|([^\s=}]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s}]+))?)/y;

/**
 * The attribute names of the directive whose `:` marker is at `start`, in
 * the order they are written, repeats included. micromark has already
 * checked the syntax, so this only steps over the name and the label.
 */
function attributeNames(source: string, start: number): string[] {
  let at = start;
  while (source[at] === ":") at++;
  while (at < source.length && !/[\s[{]/.test(source.charAt(at))) at++;
  if (source[at] === "[") at = labelEnd(source, at);
  if (source[at] !== "{") return [];

  const names: string[] = [];
  ATTRIBUTE.lastIndex = at + 1;
  for (
    let match = ATTRIBUTE.exec(source);
    match !== null;
    match = ATTRIBUTE.exec(source)
  ) {
    const [, shortcut, name] = match;
    if (shortcut === "#") names.push("id");
    else if (shortcut === ".") names.push("class");
    else if (name !== undefined) names.push(name);
  }
  return names;
}

/** Just after the `]` that closes the label opened at `open`. */
function labelEnd(source: string, open: number): number {
  let depth = 0;
  for (let at = open + 1; at < source.length; at++) {
    const character = source[at];
    if (character === "\\") at++;
    else if (character === "[") depth++;
    else if (character === "]" && depth-- === 0) return at + 1;
  }
  return source.length;
}

const OPENING_TAG = /^<([A-Za-z][A-Za-z0-9-]*)\b[^>]*>$/;
const CLOSING_TAG = /^<\/([A-Za-z][A-Za-z0-9-]*)\s*>$/;

function tagName(pattern: RegExp, html: string): string | undefined {
  return pattern.exec(html)?.[1]?.toLowerCase();
}

/** A block of HTML can run for many lines; its first is enough to find it. */
function firstLine(text: string): string {
  const [first = "", ...rest] = text.split("\n");
  return rest.length > 0 ? `${first}…` : first;
}
