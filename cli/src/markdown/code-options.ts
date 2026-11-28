import { err, ok, type Result } from "../result";
import type { CodeLineKind, CodeOptions } from "./tree";

/**
 * What is wrong with a fence's options, located by its `offset` and `length`
 * in the text given to `parseCodeOptions`.
 */
export type CodeOptionsProblem = {
  message: string;
  offset: number;
  length: number;
};

/**
 * Reads the options written after a code fence's language, such as
 * `{1,3-5} ins={7} del={6} showLineNumbers`, for a block of `lineCount`
 * lines. Every line must be in the block, and in only one of `{…}`, `ins`
 * and `del`; the first problem found is returned.
 */
export function parseCodeOptions(
  meta: string,
  lineCount: number,
): Result<CodeOptions, CodeOptionsProblem> {
  const kinds = new Map<number, CodeLineKind>();
  const seen = new Set<OptionName>();
  let lineNumbers = false;

  for (const { 0: option, index: offset } of meta.matchAll(/\S+/g)) {
    const problemHere = (message: string) =>
      err({ message, offset, length: option.length });
    const name = optionName(option);
    if (name === undefined) return problemHere(`Unknown option \`${option}\`.`);
    if (seen.has(name)) {
      return problemHere(`The \`${name}\` option is written twice.`);
    }
    seen.add(name);

    if (name === "showLineNumbers") {
      lineNumbers = true;
      continue;
    }
    const kind = KINDS[name];
    const braces = BRACES.exec(option);
    if (!braces?.[1]) {
      return problemHere(
        `Expected lines in braces without spaces, such as \`${name.replace("…", "1,3-5")}\`, but found \`${option}\`.`,
      );
    }
    const listOffset = offset + option.indexOf("{") + 1;
    const spans = parseSpans(braces[1], listOffset, lineCount);
    if (!spans.ok) return spans;
    for (const { first, last, at } of spans.value) {
      for (let line = first; line <= last; line++) {
        const existing = kinds.get(line);
        if (existing === undefined) kinds.set(line, kind);
        else if (existing !== kind) {
          return err({
            message: `Line ${line} is in more than one of \`{…}\`, \`ins\` and \`del\`.`,
            ...at,
          });
        }
      }
    }
  }

  const lines = [...kinds]
    .sort(([a], [b]) => a - b)
    .map(([line, kind]) => ({ line, kind }));
  return ok({ lines, lineNumbers });
}

type OptionName = "{…}" | "ins={…}" | "del={…}" | "showLineNumbers";

const KINDS: Record<Exclude<OptionName, "showLineNumbers">, CodeLineKind> = {
  "{…}": "mark",
  "ins={…}": "ins",
  "del={…}": "del",
};

const BRACES = /^(?:ins=|del=)?\{(.*)\}$/;

function optionName(option: string): OptionName | undefined {
  if (option === "showLineNumbers") return option;
  if (option.startsWith("{")) return "{…}";
  if (option.startsWith("ins=")) return "ins={…}";
  if (option.startsWith("del=")) return "del={…}";
  return undefined;
}

type LineSpan = {
  first: number;
  last: number;
  at: { offset: number; length: number };
};

/**
 * The spans of a comma-separated list such as `1,3-5` that starts at
 * `listOffset`. Each is checked against the block before any is expanded, so
 * `1-1000000000` is an error and not a billion lines.
 */
function parseSpans(
  list: string,
  listOffset: number,
  lineCount: number,
): Result<LineSpan[], CodeOptionsProblem> {
  const spans: LineSpan[] = [];
  let offset = listOffset;
  for (const entry of list.split(",")) {
    if (entry === "") {
      const isLast = offset === listOffset + list.length;
      return err({
        message: "An entry in this list is empty; remove the extra comma.",
        offset: isLast ? offset - 1 : offset,
        length: 1,
      });
    }
    const at = { offset, length: entry.length };
    offset += entry.length + 1;
    const problem = (message: string) => err({ message, ...at });

    const match = /^(\d+)(?:-(\d+))?$/.exec(entry);
    if (match?.[1] === undefined) {
      return problem(
        `Expected a line or a span of lines, such as \`3\` or \`3-5\`, but found \`${entry}\`.`,
      );
    }
    const first = Number(match[1]);
    const last = match[2] === undefined ? first : Number(match[2]);
    if (first === 0 || last === 0) {
      return problem("Lines are counted from 1, so there is no line 0.");
    }
    if (last < first) {
      return problem(
        `The span \`${entry}\` runs backwards; write it as \`${last}-${first}\`.`,
      );
    }
    if (last > lineCount) {
      const past = first > lineCount ? first : last;
      return problem(
        `Line ${past} is past the end of this ${lineCount}-line block.`,
      );
    }
    spans.push({ first, last, at });
  }
  return ok(spans);
}
