import { describe, expect, test } from "bun:test";
import type { SourceDocument } from "../../src/content/document";
import { ContentFiles } from "../../src/content/files";
import { checkLinks, LinkTargets } from "../../src/markdown/links";
import { parseMarkdown } from "../../src/markdown/parse";
import type { Node } from "../../src/markdown/tree";

function documentAt(
  collection: string,
  slug: string,
  body = "",
): SourceDocument {
  return {
    id: `${collection}/${slug}`,
    collection,
    sourcePath: `content/${collection}/${slug}.md`,
    slug,
    draft: false,
    excluded: false,
    frontmatter: {},
    frontmatterPositions: [],
    aliases: [],
    body,
    bodyStartLine: 1,
  };
}

const all = [
  documentAt("posts", "a"),
  documentAt("posts", "hello-world"),
  documentAt("posts", "café-notes"),
  documentAt("pages", "about"),
];

const files = new ContentFiles([
  ...all.map(({ sourcePath }) => sourcePath),
  "content/posts/a/notes.pdf",
]);

function check(
  body: string,
  document = documentAt("posts", "a", body),
  documents = all,
  contentFiles = files,
) {
  const parsed = parseMarkdown(document);
  if (parsed.problems.length > 0) throw new Error("parse failed");
  return checkLinks(
    parsed.value,
    document,
    new LinkTargets(documents, contentFiles),
  );
}

function linkIn(
  body: string,
  document = documentAt("posts", "a", body),
  documents = all,
  contentFiles = files,
): Node {
  const result = check(body, document, documents, contentFiles);
  if (result.problems.length > 0)
    throw new Error(JSON.stringify(result.problems));
  const paragraph = result.value.type === "root" && result.value.children[0];
  if (!paragraph || !("children" in paragraph)) throw new Error("no paragraph");
  const link = paragraph.children[0];
  if (!link) throw new Error("no link");
  return link;
}

function errorsFor(body: string, document = documentAt("posts", "a", body)) {
  const result = check(body, document);
  if (result.problems.length === 0) throw new Error("expected errors");
  return result.problems;
}

describe("checkLinks", () => {
  test("turns a collection link into a sheafLink", () => {
    expect(linkIn("[x](posts:hello-world)")).toMatchObject({
      type: "sheafLink",
      collection: "posts",
      slug: "hello-world",
    });
  });

  test("keeps the fragment of a collection link", () => {
    expect(linkIn("[x](posts:hello-world#setup)")).toMatchObject({
      type: "sheafLink",
      slug: "hello-world",
      fragment: "setup",
    });
  });

  test("keeps the title and the link text", () => {
    const link = linkIn('[the *post*](posts:a "Title")');
    expect(link).toMatchObject({ type: "sheafLink", title: "Title" });
    expect("children" in link && link.children.map((c) => c.type)).toEqual([
      "text",
      "emphasis",
    ]);
  });

  test("reports a mistyped slug with suggestions at the link", () => {
    const errors = errorsFor("[the first post](posts:helo-world)");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toEqual({
      severity: "error",
      title: "BROKEN LINK",
      message:
        "This document links to `posts:helo-world`, but no document in `posts` has that slug.",
      sourcePath: "content/posts/a.md",
      span: { start: { line: 1, column: 18 }, end: { line: 1, column: 34 } },
      hint: "Did you mean one of these?\n\n    posts:hello-world",
    });
  });

  test("lists the known collections for an unknown collection", () => {
    const [error] = errorsFor("[x](nope:x)");
    expect(error?.title).toBe("BROKEN LINK");
    expect(error?.message).toContain("`nope`");
    expect(error?.hint).toContain("pages");
    expect(error?.hint).toContain("posts");
  });

  test("resolves a relative .md path against the linking document", () => {
    expect(linkIn("[x](../pages/about.md)")).toMatchObject({
      type: "sheafLink",
      collection: "pages",
      slug: "about",
    });
    expect(linkIn("[x](./hello-world.md)")).toMatchObject({
      type: "sheafLink",
      collection: "posts",
      slug: "hello-world",
    });
  });

  test("keeps the fragment of a relative link", () => {
    expect(linkIn("[x](../pages/about.md#team)")).toMatchObject({
      type: "sheafLink",
      slug: "about",
      fragment: "team",
    });
  });

  test("reports a relative link to a missing document", () => {
    const [error] = errorsFor("[x](./missing.md)");
    expect(error?.title).toBe("BROKEN LINK");
    expect(error?.message).toContain("./missing.md");
  });

  test("leaves URLs, fragments and other relative paths alone", () => {
    for (const url of [
      "https://elm-lang.org",
      "tel:+351000000",
      "#section",
      "/about/",
      "/notes.pdf",
      "../b/",
      "//example.com/readme.md",
      "../v1.2/",
      "../node.js-tips/",
    ]) {
      expect(linkIn(`[x](${url})`)).toMatchObject({ type: "link", url });
    }
  });

  test("decodes percent-encoded non-ASCII slugs and paths", () => {
    for (const url of ["./caf%C3%A9-notes.md", "posts:caf%C3%A9-notes"]) {
      expect(linkIn(`[x](${url})`)).toMatchObject({
        type: "sheafLink",
        collection: "posts",
        slug: "café-notes",
      });
    }
  });

  test("accepts literal non-ASCII slugs and paths", () => {
    for (const url of ["./café-notes.md", "posts:café-notes"]) {
      expect(linkIn(`[x](${url})`)).toMatchObject({
        type: "sheafLink",
        collection: "posts",
        slug: "café-notes",
      });
    }
  });

  test("reports an invalid percent-encoding", () => {
    const [error] = errorsFor("[x](posts:%E0)");
    expect(error?.title).toBe("BROKEN LINK");
  });

  test("reports every broken link in a document", () => {
    expect(errorsFor("[a](posts:nope) and [b](pages:nope)")).toHaveLength(2);
  });

  test("locates a reference-style link at its use", () => {
    const [error] = errorsFor("See [x][r].\n\n[r]: posts:helo-world\n");
    expect(error?.title).toBe("BROKEN LINK");
    expect(error?.span).toEqual({
      start: { line: 1, column: 5 },
      end: { line: 1, column: 11 },
    });
  });

  test("locates a reference definition's link at its use", () => {
    expect(errorsFor("[x]\n\n[x]: posts:helo\n")[0]?.span).toEqual({
      start: { line: 1, column: 1 },
      end: { line: 1, column: 4 },
    });
  });

  test("keeps the whole span of a reference link whose label holds an image", () => {
    expect(
      errorsFor("[![img](a.png)][r]\n\n[r]: posts:helo\n")[0]?.span,
    ).toEqual({
      start: { line: 1, column: 1 },
      end: { line: 1, column: 19 },
    });
  });

  test("never looks past a reference link into the next link", () => {
    const body =
      "[![badge](https://x/b.svg)][r] and [y](https://e.com)\n\n[r]: posts:helo\n";
    expect(errorsFor(body)[0]?.span).toEqual({
      start: { line: 1, column: 1 },
      end: { line: 1, column: 31 },
    });
  });

  test("ends an angle-bracketed destination at its unescaped `>`", () => {
    expect(errorsFor("[y](<a\\>b.md>)")[0]?.span).toEqual({
      start: { line: 1, column: 6 },
      end: { line: 1, column: 13 },
    });
  });

  test("underlines only the destination of an inline link", () => {
    const body = "Intro.\n\nSee [the post](posts:helo) now.";
    const document = { ...documentAt("posts", "a", body), bodyStartLine: 5 };
    expect(errorsFor(body, document)[0]?.span).toEqual({
      start: { line: 7, column: 16 },
      end: { line: 7, column: 26 },
    });
  });

  test("finds a destination on the line after the label", () => {
    expect(errorsFor("[x](\n  posts:helo)")[0]?.span).toEqual({
      start: { line: 2, column: 3 },
      end: { line: 2, column: 13 },
    });
  });

  test("finds the destination of an empty label", () => {
    expect(errorsFor("[](posts:helo)")[0]?.span).toEqual({
      start: { line: 1, column: 4 },
      end: { line: 1, column: 14 },
    });
  });

  test("underlines an angle-bracketed destination inside its brackets", () => {
    expect(errorsFor("[y](<my fle.md>)")[0]?.span).toEqual({
      start: { line: 1, column: 6 },
      end: { line: 1, column: 15 },
    });
  });

  test("underlines an autolink inside its angle brackets", () => {
    expect(errorsFor("<posts:helo>")[0]?.span).toEqual({
      start: { line: 1, column: 2 },
      end: { line: 1, column: 12 },
    });
  });

  test("gives a link it leaves alone the span of its destination", () => {
    expect(linkIn("[x](../archive/#top)")).toMatchObject({
      type: "link",
      destination: {
        start: { line: 1, column: 5 },
        end: { line: 1, column: 20 },
      },
    });
  });

  test("gives a sheafLink the span of its destination", () => {
    expect(linkIn("[x](posts:hello-world#setup)")).toMatchObject({
      type: "sheafLink",
      destination: {
        start: { line: 1, column: 5 },
        end: { line: 1, column: 28 },
      },
    });
  });

  test("gives a link inside another node the span of its destination", () => {
    const result = check("*[x](/about/)*");
    if (result.problems.length > 0)
      throw new Error(JSON.stringify(result.problems));
    expect(JSON.stringify(result.value)).toContain(
      '"destination":{"start":{"line":1,"column":6},"end":{"line":1,"column":13}}',
    );
  });

  test("reports a link to a local file that is not a document", () => {
    const body = "[pdf](./notes.pdf)";
    const document = {
      ...documentAt("posts", "a", body),
      sourcePath: "content/posts/a/index.md",
    };
    expect(errorsFor(body, document)).toEqual([
      expect.objectContaining({
        title: "LOCAL FILE LINK",
        hint: "Move `notes.pdf` to `static/` and link to it with a path starting with `/`, such as `/notes.pdf`.",
      }),
    ]);
  });

  test("reports a relative link to a missing file", () => {
    const [error] = errorsFor("[x](./missing.pdf)");
    expect(error?.title).toBe("BROKEN LINK");
    expect(error?.message).toContain("./missing.pdf");
  });

  test("resolves a root-relative .md link from content/", () => {
    const body = "[a](/posts/a.md)";
    expect(linkIn(body, documentAt("pages", "about", body))).toMatchObject({
      type: "sheafLink",
      collection: "posts",
      slug: "a",
    });
  });

  test("reports a link whose case differs from the file's", () => {
    const [error] = errorsFor("[x](./Hello-World.md)");
    expect(error).toMatchObject({
      title: "CASE MISMATCH",
      message:
        "The file is `hello-world.md`, but this refers to `Hello-World.md`. Linux treats them as different files, so the site would fail to build there.",
    });
  });

  test("finds a file stored in NFD from a link written in NFC", () => {
    const body = "[x](./caf\u00e9.md)";
    const document = documentAt("posts", "a", body);
    const stored = documentAt("posts", "cafe\u0301");
    const link = linkIn(
      body,
      document,
      [document, stored],
      new ContentFiles([document.sourcePath, stored.sourcePath]),
    );
    expect(link).toMatchObject({
      type: "sheafLink",
      slug: "cafe\u0301",
    });
  });
});

describe("checkLinks fallbacks", () => {
  /** The paragraph of a one-paragraph body, as checked, with its problems. */
  function paragraphOf(
    body: string,
    document = documentAt("posts", "a", body),
  ) {
    const { value, problems } = check(body, document);
    const paragraph = value.type === "root" ? value.children[0] : undefined;
    if (!paragraph || !("children" in paragraph))
      throw new Error("no paragraph");
    return {
      types: paragraph.children.map((child) => child.type),
      titles: problems.map((problem) => problem.title),
    };
  }

  test("puts the text of a broken link in its place", () => {
    expect(paragraphOf("See [the *post*](posts:nope).")).toEqual({
      types: ["text", "text", "emphasis", "text"],
      titles: ["BROKEN LINK"],
    });
  });

  test("puts the text of a link whose case differs in its place", () => {
    expect(paragraphOf("[x](./Hello-World.md)")).toEqual({
      types: ["text"],
      titles: ["CASE MISMATCH"],
    });
  });

  test("puts the text of a link to a local file in its place", () => {
    const body = "[pdf](./notes.pdf)";
    const document = {
      ...documentAt("posts", "a", body),
      sourcePath: "content/posts/a/index.md",
    };
    expect(paragraphOf(body, document)).toEqual({
      types: ["text"],
      titles: ["LOCAL FILE LINK"],
    });
  });

  test("keeps checking the links after a broken one", () => {
    expect(paragraphOf("[a](posts:nope) [b](posts:hello-world)")).toEqual({
      types: ["text", "text", "sheafLink"],
      titles: ["BROKEN LINK"],
    });
  });
});

describe("LinkTargets", () => {
  const targets = new LinkTargets(
    [
      documentAt("posts", "b"),
      documentAt("pages", "about"),
      documentAt("posts", "a"),
      documentAt("notes", "z"),
    ],
    files,
  );

  test("lists the collections in the order their first documents came", () => {
    expect(targets.collections()).toEqual(["posts", "pages", "notes"]);
  });

  test("lists each collection's slugs in document order", () => {
    expect([...(targets.slugsIn("posts") ?? [])]).toEqual(["b", "a"]);
    expect(targets.slugsIn("drafts")).toBeUndefined();
  });

  test("finds a document by the path of its file", () => {
    expect(targets.documentAt("content/pages/about.md")?.slug).toBe("about");
    expect(targets.documentAt("content/pages/missing.md")).toBeUndefined();
  });
});
