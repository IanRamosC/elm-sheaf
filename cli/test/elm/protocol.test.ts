import { describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { embeddedFixtureModule } from "../../scripts/embed-protocol-fixtures";
import type { SourceDocument } from "../../src/content/document";
import { ContentFiles } from "../../src/content/files";
import { countWords, textOf } from "../../src/content/words";
import {
  type BuildInfo,
  decodeResponse,
  encodeRequest,
  type Feed,
  PROTOCOL_VERSION,
  type Request,
  type Response,
} from "../../src/elm/protocol";
import { HighlightCache } from "../../src/highlight/cache";
import {
  createCodeHighlighter,
  highlightCode,
  languagesIn,
} from "../../src/highlight/highlight";
import { resolveImages } from "../../src/images/resolve";
import { checkLinks, LinkTargets } from "../../src/markdown/links";
import { parseMarkdown } from "../../src/markdown/parse";

const FIXTURES = join(import.meta.dir, "../../../tests/fixtures/protocol");

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));
}

/** Rebuilds what the loader and parser would hand to `encodeRequest`. */
function sourcesOf(request: Request) {
  return request.documents.map(
    ({ tree, date, updated, image, recovered, ...rest }) => {
      const source: SourceDocument = {
        ...rest,
        body: "",
        bodyStartLine: 1,
      };
      if (date) {
        source.date = {
          instant: new Date(date.posixMillis),
          isoDate: date.isoDate,
        };
      }
      if (updated) {
        source.updated = {
          instant: new Date(updated.posixMillis),
          isoDate: updated.isoDate,
        };
      }
      if (image) source.image = { src: image.url, alt: image.alt };
      return { source, tree, recovered, ...(image && { image }) };
    },
  );
}

/** The build settings a fixture's `build` was encoded from. */
function buildOf({ build }: Request): BuildInfo {
  return {
    siteUrl: build.origin + build.basePath,
    basePath: build.basePath,
  };
}

describe("encodeRequest", () => {
  for (const name of ["minimal-request", "all-nodes-request"]) {
    test(`produces the ${name} fixture`, () => {
      const expected = fixture(name) as Request;
      expect(
        encodeRequest(
          buildOf(expected),
          expected.collections,
          sourcesOf(expected),
          expected.slugs,
          { stylesheets: expected.stylesheets, scripts: expected.scripts },
          { files: expected.files, uncheckedPaths: expected.uncheckedPaths },
        ),
      ).toEqual(expected);
    });
  }

  test("sends the origin of the site URL, without its base path", () => {
    const request = encodeRequest(
      {
        siteUrl: "https://example.com/blog/",
        basePath: "/blog/",
      },
      [],
      [],
      [],
      { stylesheets: [], scripts: [] },
      { files: [], uncheckedPaths: [] },
    );
    expect(request.build.origin).toBe("https://example.com");
  });

  test("speaks protocol version 10, without the site URL or the build mode, and sends every document's aliases", () => {
    const expected = fixture("minimal-request") as Request;
    const request = encodeRequest(
      buildOf(expected),
      expected.collections,
      sourcesOf(expected),
      expected.slugs,
      { stylesheets: expected.stylesheets, scripts: expected.scripts },
      { files: expected.files, uncheckedPaths: expected.uncheckedPaths },
    );

    expect(request.protocolVersion).toBe(10);
    expect(request.build).not.toHaveProperty("siteUrl");
    expect(request.build).not.toHaveProperty("mode");
    expect(request.documents.map((document) => document.aliases)).toEqual([
      ["/2019/hello/", "/hello.html"],
    ]);
  });

  test("counts the words of a document's text, inline code and code blocks", () => {
    const [expected] = sourcesOf(fixture("minimal-request") as Request);
    if (expected === undefined) throw new Error("fixture has no document");
    const parsed = parseMarkdown({
      ...expected.source,
      body: 'One [two](https://example.com/three "Four") `five` ![Six](a.png)\n\n```\nseven eight\n```\n',
    });
    if (parsed.problems.length > 0)
      throw new Error(JSON.stringify(parsed.problems));
    const request = encodeRequest(
      buildOf(fixture("minimal-request") as Request),
      ["posts"],
      [{ source: expected.source, tree: parsed.value, recovered: false }],
      [],
      { stylesheets: [], scripts: [] },
      { files: [], uncheckedPaths: [] },
    );
    expect(request.documents.map((document) => document.wordCount)).toEqual([
      5,
    ]);
  });
});

describe("the all-nodes fixture tree", () => {
  test("is what parsing, link checking, highlighting and image resolving produce for all-nodes.md", async () => {
    const [fixtureDocument] = (fixture("all-nodes-request") as Request)
      .documents;
    if (fixtureDocument === undefined)
      throw new Error("fixture has no document");
    const document: SourceDocument = {
      id: fixtureDocument.id,
      collection: fixtureDocument.collection,
      sourcePath: fixtureDocument.sourcePath,
      slug: fixtureDocument.slug,
      draft: false,
      excluded: false,
      frontmatter: {},
      frontmatterPositions: [],
      aliases: [],
      image: { src: "a.png", alt: "A cat" },
      body: readFileSync(join(FIXTURES, "all-nodes.md"), "utf8"),
      bodyStartLine: 1,
    };
    const siteRoot = mkdtempSync(join(tmpdir(), "sheaf-protocol-"));
    const imagePath = "content/posts/a.png";
    mkdirSync(join(siteRoot, "content/posts"), { recursive: true });
    cpSync(join(FIXTURES, "a.png"), join(siteRoot, imagePath));
    const parsed = parseMarkdown(document);
    if (parsed.problems.length > 0)
      throw new Error("the sample does not parse");
    const checked = checkLinks(
      parsed.value,
      document,
      new LinkTargets([document], new ContentFiles([document.sourcePath])),
    );
    if (checked.problems.length > 0)
      throw new Error("the sample has a broken link");
    using highlighter = await createCodeHighlighter(
      { light: "github-light", dark: "github-dark" },
      languagesIn([checked.value]),
      new HighlightCache(),
    );
    const highlighted = highlightCode(checked.value, document, highlighter);
    if (highlighted.problems.length > 0)
      throw new Error("the sample does not highlight");
    try {
      const resolved = await resolveImages(
        highlighted.value,
        document,
        siteRoot,
        {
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
        },
        new ContentFiles([document.sourcePath, imagePath]),
      );
      if (resolved.problems.length > 0)
        throw new Error(JSON.stringify(resolved.problems));
      expect(resolved.value.tree).toEqual(fixtureDocument.tree);
      expect(countWords(textOf(fixtureDocument.tree))).toBe(
        fixtureDocument.wordCount,
      );
      expect(fixtureDocument.wordCount).toBe(32);
      expect(resolved.value.image).toEqual(fixtureDocument.image);
    } finally {
      rmSync(siteRoot, { recursive: true, force: true });
    }
  });
});

describe("decodeResponse", () => {
  test("decodes the response fixture", () => {
    const { protocolVersion, ...body } = fixture(
      "response-with-diagnostic",
    ) as Response & { protocolVersion: number };
    expect(protocolVersion).toBe(PROTOCOL_VERSION);
    expect(decodeResponse(fixture("response-with-diagnostic"))).toEqual({
      ok: true,
      value: body,
    });
  });

  test("decodes a response whose optional fields are null", () => {
    const result = decodeResponse(fixture("response-with-diagnostic"));
    if (!result.ok) throw new Error(result.error);
    expect(result.value.site.author.email).toBeNull();
    expect(result.value.feeds[0]?.items[0]?.summary).toBeNull();
    expect(result.value.sitemap[1]?.lastModified).toBeNull();
  });

  test("keeps the source path of the document an alias page redirects to", () => {
    const result = decodeResponse(fixture("response-with-diagnostic"));
    if (!result.ok) throw new Error(result.error);
    expect(result.value.pages.map((page) => page.aliasOf)).toEqual([
      undefined,
      "content/posts/x.md",
    ]);
  });

  test("rejects a response that is not an object", () => {
    expect(decodeResponse("nope").ok).toBe(false);
  });

  test("names the field that is wrong", () => {
    const result = decodeResponse({
      ...(fixture("response-with-diagnostic") as Response),
      pages: [{ path: "a/index.html" }],
    });
    expect(result).toEqual({
      ok: false,
      error: "pages[0].html must be a string",
    });
  });

  test("rejects a feed without a title", () => {
    const base = fixture("response-with-diagnostic") as Response;
    const { title: _title, ...untitled } = base.feeds[0] as Feed;
    const result = decodeResponse({ ...base, feeds: [untitled] });
    expect(result).toEqual({
      ok: false,
      error: "feeds[0].title must be a string",
    });
  });

  test("rejects a feed without a page", () => {
    const base = fixture("response-with-diagnostic") as Response;
    const { page: _page, ...pageless } = base.feeds[0] as Feed;
    const result = decodeResponse({ ...base, feeds: [pageless] });
    expect(result).toEqual({
      ok: false,
      error: "feeds[0].page must be a string",
    });
  });

  test("rejects a feed whose page is not a path", () => {
    const base = fixture("response-with-diagnostic") as Response;
    const result = decodeResponse({
      ...base,
      feeds: [{ ...(base.feeds[0] as Feed), page: 3 }],
    });
    expect(result).toEqual({
      ok: false,
      error: "feeds[0].page must be a string",
    });
  });

  test("rejects an unknown severity", () => {
    const result = decodeResponse({
      ...(fixture("response-with-diagnostic") as Response),
      diagnostics: [{ severity: "fatal", title: "t", message: "m" }],
    });
    expect(result).toEqual({
      ok: false,
      error: 'diagnostics[0].severity must be "error" or "warning"',
    });
  });
});

describe("the embedded fixtures", () => {
  test("match the committed tests/ProtocolFixtures.elm", () => {
    const committed = readFileSync(
      join(FIXTURES, "../../ProtocolFixtures.elm"),
      "utf8",
    );
    if (embeddedFixtureModule() !== committed) {
      throw new Error("Run bun run embed-fixtures");
    }
  });
});
