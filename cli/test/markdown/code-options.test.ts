import { describe, expect, test } from "bun:test";
import { parseCodeOptions } from "../../src/markdown/code-options";

function optionsOf(meta: string, lineCount = 10) {
  const result = parseCodeOptions(meta, lineCount);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function problemOf(meta: string, lineCount = 10) {
  const result = parseCodeOptions(meta, lineCount);
  if (result.ok) throw new Error(`expected \`${meta}\` to be rejected`);
  return result.error;
}

describe("parseCodeOptions", () => {
  test("an empty meta marks nothing and numbers nothing", () => {
    expect(optionsOf("")).toEqual({ lines: [], lineNumbers: false });
  });

  test("marks single lines and spans", () => {
    expect(optionsOf("{1,3-5}")).toEqual({
      lines: [
        { line: 1, kind: "mark" },
        { line: 3, kind: "mark" },
        { line: 4, kind: "mark" },
        { line: 5, kind: "mark" },
      ],
      lineNumbers: false,
    });
  });

  test("reads inserted and deleted lines and line numbers, sorted by line", () => {
    expect(optionsOf("ins={4} del={2} showLineNumbers")).toEqual({
      lines: [
        { line: 2, kind: "del" },
        { line: 4, kind: "ins" },
      ],
      lineNumbers: true,
    });
  });

  test("accepts the same line twice within one option", () => {
    expect(optionsOf("{1,1-2}").lines).toEqual([
      { line: 1, kind: "mark" },
      { line: 2, kind: "mark" },
    ]);
  });

  test("allows a line on the last line of the block", () => {
    expect(optionsOf("{4}", 4).lines).toEqual([{ line: 4, kind: "mark" }]);
  });

  test("rejects a span that runs backwards", () => {
    expect(problemOf("{3-1}")).toMatchObject({ offset: 1, length: 3 });
  });

  test("rejects something that is not a line", () => {
    expect(problemOf("{a}")).toMatchObject({ offset: 1, length: 1 });
    expect(problemOf("{1,+2}")).toMatchObject({ offset: 3, length: 2 });
    expect(problemOf("{1e3}")).toMatchObject({ offset: 1, length: 3 });
    expect(problemOf("{}")).toMatchObject({ offset: 0, length: 2 });
    expect(problemOf("ins=4")).toMatchObject({ offset: 0, length: 5 });
  });

  test("locates an empty entry at its comma", () => {
    const message = "An entry in this list is empty; remove the extra comma.";
    expect(problemOf("{1,}")).toEqual({ message, offset: 2, length: 1 });
    expect(problemOf("{,1}")).toEqual({ message, offset: 1, length: 1 });
    expect(problemOf("{1,,2}")).toEqual({ message, offset: 3, length: 1 });
    expect(problemOf("ins={1,}")).toEqual({ message, offset: 6, length: 1 });
  });

  test("says that lines are written without spaces", () => {
    expect(problemOf("{1, 3}")).toEqual({
      message:
        "Expected lines in braces without spaces, such as `{1,3-5}`, but found `{1,`.",
      offset: 0,
      length: 3,
    });
  });

  test("rejects line 0", () => {
    expect(problemOf("{2} ins={0}")).toMatchObject({ offset: 9, length: 1 });
  });

  test("rejects an unknown option", () => {
    expect(problemOf("{2} foo")).toEqual({
      message: "Unknown option `foo`.",
      offset: 4,
      length: 3,
    });
  });

  test("rejects a line in two options", () => {
    expect(problemOf("{2} ins={2}")).toMatchObject({ offset: 9, length: 1 });
  });

  test("rejects an option written twice", () => {
    expect(problemOf("{1} {3}")).toMatchObject({ offset: 4, length: 3 });
    expect(problemOf("showLineNumbers showLineNumbers")).toMatchObject({
      offset: 16,
      length: 15,
    });
  });

  test("rejects a line past the end of the block", () => {
    expect(problemOf("{2,9}", 4)).toEqual({
      message: "Line 9 is past the end of this 4-line block.",
      offset: 3,
      length: 1,
    });
  });

  test("checks a span's end before expanding it", () => {
    expect(problemOf("{1-1000000000}", 2)).toEqual({
      message: "Line 1000000000 is past the end of this 2-line block.",
      offset: 1,
      length: 12,
    });
  });

  test("an empty block has no lines to mark", () => {
    expect(problemOf("{1}", 0).message).toBe(
      "Line 1 is past the end of this 0-line block.",
    );
  });
});
