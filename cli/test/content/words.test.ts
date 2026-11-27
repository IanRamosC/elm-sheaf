import { describe, expect, test } from "bun:test";
import { countWords, textOf } from "../../src/content/words";
import { parseMarkdown } from "../../src/markdown/parse";

describe("countWords", () => {
  test("counts words, not punctuation", () => {
    expect(countWords("Hello, world!")).toBe(2);
  });

  test("keeps a contraction whole", () => {
    expect(countWords("don't stop")).toBe(2);
  });

  test("splits Chinese, which has no spaces, into words", () => {
    expect(
      countWords("我们今天在公园里散步，然后去图书馆看书。"),
    ).toBeGreaterThanOrEqual(5);
  });

  test("an empty text has no words", () => {
    expect(countWords("")).toBe(0);
  });
});

describe("textOf", () => {
  function treeOf(body: string) {
    const parsed = parseMarkdown({
      id: "posts/a",
      collection: "posts",
      sourcePath: "content/posts/a.md",
      slug: "a",
      draft: false,
      excluded: false,
      frontmatter: {},
      frontmatterPositions: [],
      aliases: [],
      body,
      bodyStartLine: 1,
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
    return parsed.value;
  }

  test("takes text, inline code and code, and not URLs, titles or alt text", () => {
    const text = textOf(
      treeOf(
        '[one](https://example.com "Title") `two` ![Alt](a.png)\n\n```\nthree\n```\n',
      ),
    );
    expect(countWords(text)).toBe(3);
    expect(text).not.toContain("example");
    expect(text).not.toContain("Alt");
  });

  test("does not join the words of neighbouring blocks", () => {
    expect(countWords(textOf(treeOf("one\n\ntwo\n\n- three\n- four\n")))).toBe(
      4,
    );
  });

  test("does not split a word that markup runs through", () => {
    expect(countWords(textOf(treeOf("un**believ**able")))).toBe(1);
  });
});
