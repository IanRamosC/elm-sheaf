import type { Position, Span } from "../diagnostics/diagnostic";
import { URL_SCHEME } from "../url-schemes";

/** One `url(...)` or `@import` target, as written, and where its text is. */
export type Reference = {
  target: string;
  start: number;
  end: number;
  span: Span;
};

/**
 * Whether a target names a file of the site: not a URL with a scheme
 * (`https:`, `data:`), not protocol-relative, not a `#fragment` of the
 * current document, and not empty.
 */
export function isLocal(target: string): boolean {
  return (
    target !== "" &&
    !URL_SCHEME.test(target) &&
    !target.startsWith("//") &&
    !target.startsWith("#")
  );
}

/**
 * The `url(...)` and `@import` targets of a stylesheet, in order. A single
 * scan is enough: comments and strings elsewhere are skipped, so text that
 * only looks like a reference (`content: "url(x)"`) is not found.
 */
export function references(css: string): Reference[] {
  const found: Reference[] = [];
  const lineStarts = [0];
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "\n") lineStarts.push(i + 1);
  }

  const positionOf = (offset: number): Position => {
    let line = lineStarts.length - 1;
    while ((lineStarts[line] ?? 0) > offset) line--;
    return { line: line + 1, column: offset - (lineStarts[line] ?? 0) + 1 };
  };

  const add = (start: number, end: number) => {
    found.push({
      target: css.slice(start, end),
      start,
      end,
      span: { start: positionOf(start), end: positionOf(end) },
    });
  };

  let i = 0;
  while (i < css.length) {
    const char = css[i] as string;
    if (char === "/" && css[i + 1] === "*") {
      const close = css.indexOf("*/", i + 2);
      i = close === -1 ? css.length : close + 2;
    } else if (char === '"' || char === "'") {
      i = stringEnd(css, i) + 1;
    } else if (char === "@" && startsWithWord(css, i + 1, "import")) {
      const quote = skipSpace(css, i + "@import".length);
      if (css[quote] === '"' || css[quote] === "'") {
        const close = stringEnd(css, quote);
        add(quote + 1, close);
        i = close + 1;
      } else {
        i = quote;
      }
    } else if (startsWithWord(css, i, "url(") && !continuesName(css, i)) {
      i = scanUrl(css, i + "url(".length, add);
    } else {
      i++;
    }
  }
  return found;
}

/** Reads what follows `url(`; returns where scanning resumes. */
function scanUrl(
  css: string,
  from: number,
  add: (start: number, end: number) => void,
): number {
  const open = skipSpace(css, from);
  const quote = css[open];
  if (quote === '"' || quote === "'") {
    const close = stringEnd(css, open);
    add(open + 1, close);
    return close + 1;
  }
  let end = open;
  while (end < css.length && !/[\s)"'(]/.test(css[end] as string)) {
    end++;
    if (css[end - 1] === "\\") end++;
  }
  // An unquoted URL ends at `)`, after optional space; anything else is a bad
  // URL, which CSS does not treat as a reference.
  if (css[skipSpace(css, end)] !== ")") return end;
  add(open, end);
  return skipSpace(css, end) + 1;
}

/** The offset of the quote closing the string opened at `open`, or the end of `css`. */
function stringEnd(css: string, open: number): number {
  const quote = css[open];
  let i = open + 1;
  while (i < css.length && css[i] !== quote) {
    i += css[i] === "\\" ? 2 : 1;
  }
  return Math.min(i, css.length);
}

function skipSpace(css: string, from: number): number {
  let i = from;
  while (i < css.length && /\s/.test(css[i] as string)) i++;
  return i;
}

function startsWithWord(css: string, at: number, word: string): boolean {
  return css.slice(at, at + word.length).toLowerCase() === word;
}

/** `fooUrl(x)` and `--myurl(x)` are other names, not the `url` function. */
function continuesName(css: string, at: number): boolean {
  return /[\w\-\\\u0080-￿]/.test(css[at - 1] ?? "");
}
