import { describe, expect, test } from "bun:test";
import {
  type FieldPosition,
  splitFrontmatter,
} from "../../src/content/frontmatter";

const sourcePath = "content/posts/a.md";

const post = `---
title: Hello
tags: [elm, 42]
author:
  name: Ian
---
Body text.
`;

function span(
  startLine: number,
  startColumn: number,
  endLine: number,
  endColumn: number,
) {
  return {
    start: { line: startLine, column: startColumn },
    end: { line: endLine, column: endColumn },
  };
}

function split(source: string) {
  const result = splitFrontmatter(source, sourcePath);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function positionAt(positions: FieldPosition[], path: string) {
  return positions.find((position) => position.path === path);
}

function problems(source: string) {
  const result = splitFrontmatter(source, sourcePath);
  if (result.ok) throw new Error("expected frontmatter to be rejected");
  return result.error;
}

describe("splitFrontmatter", () => {
  test("reads data, body and the line the body starts on", () => {
    const { data, body, bodyStartLine } = split(post);

    expect(data).toEqual({
      title: "Hello",
      tags: ["elm", 42],
      author: { name: "Ian" },
    });
    expect(body).toBe("Body text.\n");
    expect(bodyStartLine).toBe(7);
  });

  test("locates keys and values in file lines and columns", () => {
    const { positions } = split(post);

    expect(positionAt(positions, "")).toEqual({
      path: "",
      value: span(1, 1, 1, 4),
    });
    expect(positionAt(positions, "tags")).toEqual({
      path: "tags",
      key: span(3, 1, 3, 5),
      value: span(3, 7, 3, 16),
    });
    expect(positionAt(positions, "tags.1")).toEqual({
      path: "tags.1",
      value: span(3, 13, 3, 15),
    });
    expect(positionAt(positions, "author.name")).toEqual({
      path: "author.name",
      key: span(5, 3, 5, 7),
      value: span(5, 9, 5, 12),
    });
  });

  test("locates keys that are names of object properties", () => {
    const { positions } = split(
      "---\nhasOwnProperty: a\n__proto__: b\n---\nBody\n",
    );

    expect(positionAt(positions, "hasOwnProperty")?.key).toEqual(
      span(2, 1, 2, 15),
    );
    expect(positionAt(positions, "__proto__")?.key).toEqual(span(3, 1, 3, 10));
  });

  test("keeps the root position on the opening fence when a key is empty", () => {
    const result = split('---\n"": value\n---\nBody\n');

    expect(result.positions.filter(({ path }) => path === "")).toEqual([
      { path: "", value: span(1, 1, 1, 4) },
    ]);
  });

  test("treats a file without frontmatter as all body", () => {
    const result = split("Just text.\n");

    expect(result.data).toEqual({});
    expect(result.body).toBe("Just text.\n");
    expect(result.bodyStartLine).toBe(1);
    expect(result.positions).toEqual([{ path: "", value: span(1, 1, 1, 1) }]);
  });

  test("accepts empty frontmatter", () => {
    const result = split("---\n---\nBody\n");

    expect(result.data).toEqual({});
    expect(result.body).toBe("Body\n");
    expect(result.bodyStartLine).toBe(3);
  });

  test("gives CRLF and BOM input the same positions as LF", () => {
    const expected = split(post);
    for (const variant of [
      post.replaceAll("\n", "\r\n"),
      `﻿${post}`,
      `﻿${post.replaceAll("\n", "\r\n")}`,
    ]) {
      const result = split(variant);
      expect(result.data).toEqual(expected.data);
      expect(result.positions).toEqual(expected.positions);
      expect(result.bodyStartLine).toBe(expected.bodyStartLine);
    }
  });

  test("keeps a byte order mark that does not start the file", () => {
    const result = split("Zero\uFEFFwidth\n");

    expect(result.body).toBe("Zero\uFEFFwidth\n");
  });

  test("rejects an opening fence with no closing fence", () => {
    const [problem, ...rest] = problems("---\ntitle: Hello\n\nBody\n");

    expect(rest).toEqual([]);
    expect(problem).toMatchObject({
      severity: "error",
      title: "BAD FRONTMATTER",
      sourcePath,
      span: span(1, 1, 1, 4),
    });
  });

  test("locates a YAML syntax error in the file", () => {
    const [problem] = problems("---\ntitle: ok\ntags: [a, b\nother: 1\n---\n");

    expect(problem?.title).toBe("BAD FRONTMATTER");
    expect(problem?.span?.start.line).toBeGreaterThanOrEqual(3);
    expect(problem?.span?.start.line).toBeLessThanOrEqual(5);
  });

  describe("an unpaired surrogate, which UTF-8 cannot hold", () => {
    const unpaired = (line: number, column: number, unit: string) => ({
      severity: "error",
      title: "BAD FRONTMATTER",
      message: `This text has an unpaired surrogate (\`${unit}\`), which can't be written as UTF-8.`,
      sourcePath,
      span: { start: { line, column } },
    });

    test("is reported in a value", () => {
      expect(problems('---\nslug: "\\uDC00x"\n---\n')).toMatchObject([
        unpaired(2, 7, "\\uDC00"),
      ]);
      expect(problems('---\ntitle: "\\uD800"\n---\n')).toMatchObject([
        unpaired(2, 8, "\\uD800"),
      ]);
    });

    test("is reported in a key", () => {
      expect(problems('---\n"\\uDC00title": x\n---\n')).toMatchObject([
        unpaired(2, 1, "\\uDC00"),
      ]);
    });

    test("is reported in a nested list, once for each text", () => {
      expect(
        problems(
          '---\ntags: [elm, "a\\uDFFFb"]\nauthor:\n  links: ["\\uDBFF"]\n---\n',
        ),
      ).toMatchObject([unpaired(2, 13, "\\uDFFF"), unpaired(4, 11, "\\uDBFF")]);
    });

    test("is not reported for a whole pair", () => {
      expect(split('---\ntitle: "\\uD83D\\uDE00 and 😀"\n---\n').data).toEqual({
        title: "😀 and 😀",
      });
    });
  });

  test("rejects frontmatter that is not a mapping", () => {
    const [problem] = problems("---\n- a\n- b\n---\n");

    expect(problem).toMatchObject({
      title: "BAD FRONTMATTER",
      span: { start: { line: 2, column: 1 } },
    });
  });
});
