import {
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  type Node,
  parseDocument,
} from "yaml";
import type { Diagnostic, Position, Span } from "../diagnostics/diagnostic";
import { err, ok, type Result } from "../result";

/**
 * Where a frontmatter value sits in its file. `path` is dotted (`tags`,
 * `tags.1`, `author.name`). `key` is absent for list items, which have no key;
 * an error about a value underlines `value`, and one about a key (an unknown
 * field, say) underlines `key`.
 */
export type FieldPosition = { path: string; key?: Span; value: Span };

/** A Markdown file taken apart into its frontmatter and body. */
export type SplitSource = {
  data: Record<string, unknown>;
  /**
   * In file lines and columns. A list rather than an object keyed by path,
   * because a frontmatter key may be `hasOwnProperty` or `__proto__`. The root
   * path `""` always comes first so that a missing field still has somewhere
   * to point: the opening fence, or an empty span at 1:1 when the file has no
   * frontmatter, which Elm mentions in its hint.
   */
  positions: FieldPosition[];
  body: string;
  /** The 1-based file line on which `body` begins. */
  bodyStartLine: number;
};

const FENCE = "---";
const LEADING_BYTE_ORDER_MARK = /^\uFEFF/;

/**
 * Splits `---`-fenced YAML frontmatter from the Markdown that follows it. A
 * file that does not open with a fence has no frontmatter.
 */
export function splitFrontmatter(
  source: string,
  sourcePath: string,
): Result<SplitSource, Diagnostic[]> {
  // Positions are the same for LF and CRLF files because the line endings are
  // normalized here; the body is returned with LF endings for the same reason.
  const lines = source
    .replace(LEADING_BYTE_ORDER_MARK, "")
    .replaceAll("\r\n", "\n")
    .split("\n");
  const isFence = (line: string) => line.trimEnd() === FENCE;

  if (!isFence(lines[0] ?? "")) {
    return ok({
      data: {},
      positions: [{ path: "", value: span(1, 1, 1, 1) }],
      body: lines.join("\n"),
      bodyStartLine: 1,
    });
  }

  const openingFence = span(1, 1, 1, FENCE.length + 1);
  const closingIndex = lines.findIndex(
    (line, index) => index > 0 && isFence(line),
  );
  if (closingIndex === -1) {
    return err([
      badFrontmatter(
        sourcePath,
        "This file opens frontmatter with `---` but never closes it.",
        openingFence,
        "Add a line containing only `---` after the last frontmatter field.",
      ),
    ]);
  }

  const yaml = lines.slice(1, closingIndex).join("\n");
  const parsed = parseYaml(yaml, sourcePath);
  if (!parsed.ok) return parsed;

  return ok({
    data: parsed.value.data,
    positions: [
      { path: "", value: openingFence },
      // A YAML key `""` would otherwise claim the root path.
      ...parsed.value.positions.filter(({ path }) => path !== ""),
    ],
    body: lines.slice(closingIndex + 1).join("\n"),
    bodyStartLine: closingIndex + 2,
  });
}

type ParsedYaml = Pick<SplitSource, "data" | "positions">;

// The YAML sits below the opening fence, so its line 1 is file line 2.
const YAML_FIRST_FILE_LINE = 2;

function parseYaml(
  yaml: string,
  sourcePath: string,
): Result<ParsedYaml, Diagnostic[]> {
  const lineCounter = new LineCounter();
  const document = parseDocument(yaml, { lineCounter, prettyErrors: false });

  const fileSpan = (start: number, end: number): Span => {
    const from = filePosition(lineCounter.linePos(start));
    const to = filePosition(lineCounter.linePos(end));
    return { start: from, end: to };
  };

  if (document.errors.length > 0) {
    return err(
      document.errors.map((error) =>
        badFrontmatter(sourcePath, error.message, fileSpan(...error.pos)),
      ),
    );
  }

  const root = document.contents;
  if (root === null) return ok({ data: {}, positions: [] });
  if (!isMap(root)) {
    const [start, end] = root.range ?? [0, 0];
    return err([
      badFrontmatter(
        sourcePath,
        "Frontmatter must be a list of `key: value` fields.",
        fileSpan(start, end),
      ),
    ]);
  }

  const positions: FieldPosition[] = [];
  const unpaired: Diagnostic[] = [];
  const checkText = (node: unknown) => {
    if (isScalar(node) && typeof node.value === "string" && node.range) {
      const unit = unpairedSurrogate(node.value);
      if (unit !== undefined) {
        unpaired.push(
          unpairedSurrogateDiagnostic(
            sourcePath,
            unit,
            fileSpan(node.range[0], node.range[1]),
          ),
        );
      }
    }
  };
  const record = (path: string, key: Node | null, value: Node | null) => {
    if (value?.range) {
      positions.push({
        path,
        ...(key?.range && { key: fileSpan(key.range[0], key.range[1]) }),
        value: fileSpan(value.range[0], value.range[1]),
      });
    }
  };
  const walk = (node: unknown, path: string) => {
    checkText(node);
    if (isMap(node)) {
      for (const pair of node.items) {
        if (!isScalar(pair.key)) continue;
        checkText(pair.key);
        const childPath = joinPath(path, String(pair.key.value));
        record(childPath, pair.key, pair.value as Node | null);
        walk(pair.value, childPath);
      }
    } else if (isSeq(node)) {
      node.items.forEach((item, index) => {
        const childPath = joinPath(path, String(index));
        record(childPath, null, item as Node | null);
        walk(item, childPath);
      });
    }
  };
  walk(root, "");
  if (unpaired.length > 0) return err(unpaired);

  return ok({ data: document.toJS() as Record<string, unknown>, positions });
}

function filePosition({ line, col }: { line: number; col: number }): Position {
  return { line: line + YAML_FIRST_FILE_LINE - 1, column: col };
}

function joinPath(parent: string, child: string): string {
  return parent === "" ? child : `${parent}.${child}`;
}

function span(
  startLine: number,
  startColumn: number,
  endLine: number,
  endColumn: number,
): Span {
  return {
    start: { line: startLine, column: startColumn },
    end: { line: endLine, column: endColumn },
  };
}

function badFrontmatter(
  sourcePath: string,
  message: string,
  at: Span,
  hint?: string,
): Diagnostic {
  return {
    severity: "error",
    title: "BAD FRONTMATTER",
    message,
    sourcePath,
    span: at,
    ...(hint === undefined ? {} : { hint }),
  };
}

/**
 * The first UTF-16 unit of `text` that is half of a surrogate pair without the
 * other half, written as a JavaScript escape, such as `\uDC00`. YAML's
 * `"\uDC00"` writes one; UTF-8 has no way to hold it.
 */
function unpairedSurrogate(text: string): string | undefined {
  if (text.isWellFormed()) return undefined;
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    const isHigh = unit >= 0xd800 && unit <= 0xdbff;
    const isLow = unit >= 0xdc00 && unit <= 0xdfff;
    const next = text.charCodeAt(index + 1);
    if (isHigh && next >= 0xdc00 && next <= 0xdfff) {
      index += 1;
    } else if (isHigh || isLow) {
      return `\\u${unit.toString(16).toUpperCase()}`;
    }
  }
  return undefined;
}

function unpairedSurrogateDiagnostic(
  sourcePath: string,
  unit: string,
  at: Span,
): Diagnostic {
  return badFrontmatter(
    sourcePath,
    `This text has an unpaired surrogate (\`${unit}\`), which can't be written as UTF-8.`,
    at,
    "Write the character itself, such as `😀`, or both halves of its pair, such as `\\uD83D\\uDE00`.",
  );
}
