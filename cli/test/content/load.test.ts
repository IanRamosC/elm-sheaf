import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "../../src/config/config";
import { loadContent, readContentFiles } from "../../src/content/load";
import type { Diagnostic } from "../../src/diagnostics/diagnostic";

const config: Config = {
  siteUrl: new URL("https://example.com/"),
  basePath: "/",
  timezone: "UTC",
  highlight: {
    theme: { light: "github-light", dark: "github-dark" },
    grammars: new Map(),
    themes: new Map(),
  },
  images: { widths: [480, 960, 1600], formats: ["webp"] },
  uncheckedPaths: [],
};
const buildStart = new Date("2026-11-23T12:00:00Z");

function file(path: string, frontmatter = "", body = "Body.\n") {
  const source = frontmatter ? `---\n${frontmatter}\n---\n${body}` : body;
  return { path, source };
}

function load(
  files: { path: string; source: string }[],
  mode: "production" | "drafts" = "production",
) {
  return loadContent(files, config, buildStart, mode);
}

function documents(
  files: { path: string; source: string }[],
  mode: "production" | "drafts" = "production",
) {
  const result = load(files, mode);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function problems(files: { path: string; source: string }[]): Diagnostic[] {
  const result = load(files);
  if (result.ok) throw new Error("expected loading to fail");
  return result.error;
}

describe("loadContent documents", () => {
  test("takes slug and date from a dated file name", () => {
    const [doc] = documents([
      file("content/posts/2026-11-23-hello-world.md", "title: Hi"),
    ]);

    expect(doc).toMatchObject({
      id: "posts/hello-world",
      collection: "posts",
      sourcePath: "content/posts/2026-11-23-hello-world.md",
      slug: "hello-world",
      date: {
        instant: new Date("2026-11-23T00:00:00Z"),
        isoDate: "2026-11-23",
      },
      draft: false,
      excluded: false,
      frontmatter: { title: "Hi" },
      body: "Body.\n",
      bodyStartLine: 4,
    });
    expect(doc?.updated).toBeUndefined();
    expect(doc?.image).toBeUndefined();
  });

  test("names a document folder's index.md after the folder", () => {
    const [doc] = documents([file("content/posts/typed-links/index.md")]);

    expect(doc).toMatchObject({ id: "posts/typed-links", slug: "typed-links" });
    expect(doc?.date).toBeUndefined();
  });

  test("lets frontmatter override slug and date, and removes reserved keys", () => {
    const [doc] = documents([
      file(
        "content/posts/2026-11-23-hello.md",
        [
          "slug: other",
          "date: 2026-11-01",
          "updated: 2026-11-02T10:00:00+02:00",
          "draft: false",
          "image: cover.png",
          "title: Hi",
        ].join("\n"),
      ),
    ]);

    expect(doc).toMatchObject({
      id: "posts/other",
      date: { isoDate: "2026-11-01" },
      updated: {
        instant: new Date("2026-11-02T08:00:00Z"),
        isoDate: "2026-11-02",
      },
      image: { src: "cover.png", alt: "" },
      frontmatter: { title: "Hi" },
    });
  });

  test("reads an image with alt text", () => {
    const [doc] = documents([
      file("content/posts/a.md", "image: { src: cover.png, alt: Cover }"),
    ]);

    expect(doc?.image).toEqual({ src: "cover.png", alt: "Cover" });
  });

  test("reads dates in the configured timezone", () => {
    const result = loadContent(
      [file("content/posts/2026-07-01-a.md")],
      { ...config, timezone: "Europe/Lisbon" },
      buildStart,
      "production",
    );

    expect(result.ok && result.value[0]?.date?.instant).toEqual(
      new Date("2026-06-30T23:00:00Z"),
    );
  });

  test("keeps the frontmatter positions for the host protocol", () => {
    const [doc] = documents([file("content/posts/a.md", "title: Hi")]);

    const title = doc?.frontmatterPositions.find(
      (position) => position.path === "title",
    );
    expect(title?.key?.start).toEqual({
      line: 2,
      column: 1,
    });
  });
});

describe("loadContent aliases", () => {
  const aliasesOf = (frontmatter: string) =>
    documents([file("content/posts/a.md", frontmatter)])[0]?.aliases;

  test("reads aliases as a list of site paths", () => {
    const [doc] = documents([
      file("content/posts/a.md", "aliases: [/old/, /2019/x.html]"),
    ]);

    expect(doc?.aliases).toEqual(["/old/", "/2019/x.html"]);
    expect(doc?.frontmatter).not.toHaveProperty("aliases");
  });

  test("aliases default to none", () => {
    expect(aliasesOf("title: Hi")).toEqual([]);
  });

  test("a single alias may be a string", () => {
    expect(aliasesOf("aliases: /old/")).toEqual(["/old/"]);
  });

  test("empty aliases are none", () => {
    expect(aliasesOf("aliases:")).toEqual([]);
    expect(aliasesOf("aliases: []")).toEqual([]);
  });

  test.each([
    "https://x.com/a/",
    "old/",
    "/a/../b/",
    "/a/?q=1",
    "/a/#f",
    "//x.com/a/",
    "/a\\b/",
    "/caf%C3%A9/",
    "/a//b/",
    "/a b/",
    "/_sheaf/old/",
    "/_Sheaf",
    "/robots.txt",
    "/Sitemap.XML/",
  ])("rejects the alias %p", (alias) => {
    const found = problems([
      file("content/posts/a.md", `title: Hi\naliases: [/ok/, '${alias}']`),
    ]);

    expect(found).toEqual([
      expect.objectContaining({
        title: "BAD ALIAS",
        sourcePath: "content/posts/a.md",
        span: { start: { line: 3, column: 17 }, end: expect.anything() },
      }),
    ]);
  });

  test("points a bad alias that is not text at the item", () => {
    const [problem, ...rest] = problems([
      file("content/posts/a.md", "aliases: [1]"),
    ]);

    expect(rest).toEqual([]);
    expect(problem).toMatchObject({
      title: "BAD ALIAS",
      span: { start: { line: 2, column: 11 }, end: { line: 2, column: 12 } },
    });
  });

  test.each(["12", "{ a: /b/ }", "old/"])(
    "points `aliases: %s` at the key",
    (value) => {
      const [problem] = problems([
        file("content/posts/a.md", `aliases: ${value}`),
      ]);

      expect(problem).toMatchObject({
        title: "BAD ALIAS",
        span: { start: { line: 2, column: 1 }, end: { line: 2, column: 8 } },
      });
    },
  );

  test("shows how to write aliases when the value is not a path", () => {
    const [notPaths] = problems([file("content/posts/a.md", "aliases: 12")]);
    const [badPath] = problems([file("content/posts/a.md", "aliases: old/")]);

    expect(notPaths?.hint).toContain("Write it as a list of paths");
    expect(badPath?.message).toBe("`old/` is not a path on this site.");
    expect(badPath?.hint).toContain("An alias starts with `/`");
  });

  test.each([
    ["[1]", "such as `/2019/old-name/`"],
    ["[/a//b/]", "single slashes"],
    ["[/a/../b/]", "Write the path it leads to"],
  ])("gives `aliases: %s` a hint", (value, hint) => {
    const [problem] = problems([
      file("content/posts/a.md", `aliases: ${value}`),
    ]);

    expect(problem?.hint).toContain(hint);
  });

  test("keeps aliases out of the folder Sheaf writes its own files to", () => {
    const [problem] = problems([
      file("content/posts/a.md", "aliases: [/_SHEAF/images/a.png]"),
    ]);

    expect(problem).toMatchObject({
      title: "BAD ALIAS",
      message:
        "The alias `/_SHEAF/images/a.png` is in `/_sheaf/`, which is reserved for files Sheaf writes.",
      hint: "Choose an alias that does not start with `/_sheaf/`.",
    });
  });

  test("keeps aliases off robots.txt and sitemap.xml", () => {
    const [robots, sitemap] = problems([
      file("content/posts/a.md", "aliases: [/Robots.txt, /sitemap.xml/]"),
    ]);

    expect(robots?.message).toContain("is `/robots.txt`, which is reserved");
    expect(sitemap?.message).toContain("is `/sitemap.xml`, which is reserved");
  });

  test("allows a path that only starts like a reserved one", () => {
    expect(aliasesOf("aliases: [/_sheafs/, /robots.txt.html]")).toEqual([
      "/_sheafs/",
      "/robots.txt.html",
    ]);
  });

  test("reports a bad alias with the document's other problems", () => {
    const found = problems([
      file("content/posts/a.md", "slug: a b\naliases: [old/]"),
    ]);

    expect(found.map(({ title }) => title)).toEqual([
      "BAD FRONTMATTER",
      "BAD ALIAS",
    ]);
  });

  test("suggests the decoded form of a percent-encoded alias", () => {
    const [problem] = problems([
      file("content/posts/a.md", "aliases: [/caf%C3%A9/]"),
    ]);

    expect(problem?.hint).toContain("`/café/`");
  });
});

describe("loadContent exclusion", () => {
  const files = [
    file("content/posts/draft.md", "draft: true"),
    file("content/posts/future.md", "date: 2026-11-24"),
    file("content/posts/today.md", "date: 2026-11-23"),
  ];

  test("excludes drafts and future-dated documents in production", () => {
    const excluded = documents(files).map((doc) => [doc.slug, doc.excluded]);

    expect(excluded).toEqual([
      ["draft", true],
      ["future", true],
      ["today", false],
    ]);
  });

  test("includes everything when building drafts", () => {
    const docs = documents(files, "drafts");

    expect(docs.map((doc) => doc.excluded)).toEqual([false, false, false]);
    expect(docs[0]?.draft).toBe(true);
  });
});

describe("loadContent errors", () => {
  test("reports hello.md and hello/index.md as one collision naming both", () => {
    const found = problems([
      file("content/posts/hello.md"),
      file("content/posts/hello/index.md"),
    ]);

    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain("content/posts/hello.md");
    expect(found[0]?.message).toContain("content/posts/hello/index.md");
  });

  test("detects collisions on the final slug, after overrides", () => {
    const found = problems([
      file("content/posts/a.md", "slug: b"),
      file("content/posts/b.md"),
    ]);

    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain("content/posts/a.md");
    expect(found[0]?.message).toContain("content/posts/b.md");
  });

  test("allows the same slug in different collections", () => {
    expect(
      documents([file("content/posts/a.md"), file("content/notes/a.md")]),
    ).toHaveLength(2);
  });

  test("points an invalid slug override at the slug key", () => {
    for (const slug of ["../x", "a/b", '""', "a b", ".."]) {
      const [problem, ...rest] = problems([
        file("content/posts/a.md", `title: Hi\nslug: ${slug}`),
      ]);

      expect(rest).toEqual([]);
      expect(problem).toMatchObject({
        sourcePath: "content/posts/a.md",
        span: { start: { line: 3, column: 1 }, end: { line: 3, column: 5 } },
      });
    }
  });

  test("rejects URL delimiters and escapes in a file name", () => {
    for (const name of ["c#-tips", "why?", "100%"]) {
      const [problem] = problems([file(`content/posts/${name}.md`)]);

      expect(problem?.title).toBe("BAD SLUG");
      expect(problem?.message).toContain("`#`, `?` or `%`");
    }
  });

  test("rejects URL delimiters and escapes in a slug override", () => {
    for (const slug of ["c#-tips", "why?", "100%"]) {
      const [problem] = problems([
        file("content/posts/a.md", `slug: "${slug}"`),
      ]);

      expect(problem?.title).toBe("BAD FRONTMATTER");
      expect(problem?.span?.start).toEqual({ line: 2, column: 1 });
    }
  });

  test("rejects a slug that is not text", () => {
    const [problem] = problems([file("content/posts/a.md", "slug: 12")]);

    expect(problem?.span?.start).toEqual({ line: 2, column: 1 });
  });

  test("names the file when its folder name is not a valid slug", () => {
    const [problem] = problems([file("content/posts/my post/index.md")]);

    expect(problem?.sourcePath).toBe("content/posts/my post/index.md");
    expect(problem?.span).toBeUndefined();
  });

  test("rejects collection names that are not lowercase words", () => {
    for (const name of ["Posts", "my_posts", "2026", "-posts"]) {
      const [problem] = problems([file(`content/${name}/a.md`)]);

      expect(problem?.title).toBe("BAD COLLECTION NAME");
      expect(problem?.message).toContain(name);
    }
  });

  test("rejects collection names that are URL schemes, and says why", () => {
    for (const name of ["data", "mailto"]) {
      const [problem] = problems([file(`content/${name}/a.md`)]);

      expect(problem?.title).toBe("BAD COLLECTION NAME");
      expect(problem?.message).toContain("URL scheme");
    }
  });

  test("reports collection folders that become the same Elm module", () => {
    const result = loadContent(
      [file("content/a-b/x.md"), file("content/a--b/y.md")],
      config,
      buildStart,
      "production",
      ["a--b", "a-b", "posts"],
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toHaveLength(1);
    expect(result.error[0]).toMatchObject({
      title: "NAME CLASH",
      sourcePath: "content/a--b",
    });
    expect(result.error[0]?.message).toContain("content/a-b");
    expect(result.error[0]?.message).toContain("Content.AB");
  });

  test("reports a bad collection once however many files it holds", () => {
    const found = problems([
      file("content/Posts/a.md"),
      file("content/Posts/b.md"),
    ]);

    expect(found).toHaveLength(1);
  });

  test("rejects a file directly in content/", () => {
    const [problem] = problems([file("content/about.md")]);

    expect(problem?.sourcePath).toBe("content/about.md");
    expect(problem?.message).toContain("collection folder");
  });

  test("rejects other markdown files inside a document folder", () => {
    const [problem] = problems([file("content/posts/a/notes.md")]);

    expect(problem?.sourcePath).toBe("content/posts/a/notes.md");
  });

  test("points a wrongly typed draft at its key", () => {
    const [problem] = problems([file("content/posts/a.md", "draft: yes!")]);
    const [other] = problems([file("content/posts/a.md", 'draft: "yes"')]);

    expect(problem?.span?.start).toEqual({ line: 2, column: 1 });
    expect(other).toMatchObject({
      title: "BAD FRONTMATTER",
      span: { start: { line: 2, column: 1 }, end: { line: 2, column: 6 } },
    });
  });

  test("rejects a cover image that is not an http or https URL or a file", () => {
    for (const image of [
      "//cdn.example.com/x.png",
      "data:image/png;base64,AAAA",
      "{ src: //cdn.example.com/x.png }",
      "12",
      "{ alt: Cover }",
      "{ src: cover.png, title: Cover }",
    ]) {
      const [problem] = problems([
        file("content/posts/a.md", `image: ${image}`),
      ]);

      expect(problem).toMatchObject({
        title: "BAD FRONTMATTER",
        span: { start: { line: 2, column: 1 }, end: { line: 2, column: 6 } },
      });
    }
  });

  test("points a bad date at its key", () => {
    const [problem] = problems([
      file("content/posts/a.md", "date: 2026-13-01"),
    ]);

    expect(problem?.span?.start).toEqual({ line: 2, column: 1 });
  });

  test("points a bad updated value at its key", () => {
    const [problem] = problems([
      file("content/posts/a.md", "updated: 2026-13-01"),
    ]);

    expect(problem).toMatchObject({
      title: "BAD FRONTMATTER",
      span: { start: { line: 2, column: 1 } },
    });
  });

  test("points a date with no value at its key", () => {
    const [problem] = problems([file("content/posts/a.md", "date:")]);

    expect(problem).toMatchObject({
      title: "BAD FRONTMATTER",
      span: { start: { line: 2, column: 1 } },
    });
  });

  test("reports a malformed date prefix in the file name", () => {
    const [problem] = problems([file("content/posts/2026-13-45-a.md")]);

    expect(problem?.sourcePath).toBe("content/posts/2026-13-45-a.md");
  });

  test("returns the errors of several files together", () => {
    const found = problems([
      file("content/posts/a.md", 'draft: "yes"'),
      file("content/posts/b.md", "slug: a/b"),
      file("content/posts/c.md", "title: [unclosed"),
      file("content/about.md"),
    ]);

    expect(found.map((problem) => problem.sourcePath)).toEqual([
      "content/posts/a.md",
      "content/posts/b.md",
      "content/posts/c.md",
      "content/about.md",
    ]);
  });
});

describe("readContentFiles", () => {
  let root: string | undefined;

  afterEach(async () => {
    if (root) await rm(root, { recursive: true });
    root = undefined;
  });

  test("reads Markdown files recursively, with / separators, sorted", async () => {
    root = await mkdtemp(join(tmpdir(), "sheaf-content-"));
    await mkdir(join(root, "content/posts/typed-links"), { recursive: true });
    await writeFile(join(root, "content/posts/b.md"), "b");
    await writeFile(join(root, "content/posts/a.md"), "a");
    await writeFile(join(root, "content/posts/typed-links/index.md"), "t");
    await writeFile(join(root, "content/posts/typed-links/cover.png"), "png");

    expect(await readContentFiles(root)).toEqual([
      { path: "content/posts/a.md", source: "a" },
      { path: "content/posts/b.md", source: "b" },
      { path: "content/posts/typed-links/index.md", source: "t" },
    ]);
  });
});
