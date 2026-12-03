import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  fingerprintedCopies,
  hashedPath,
  standIns,
} from "../../src/emit/fingerprint";
import type { OutputFile } from "../../src/emit/write";

const bytes = new TextEncoder().encode("body { margin: 0 }");
const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 8);

const atRoot = { basePath: "/", leftOut: [], generated: [] };

function hashOf(contents: string | Uint8Array): string {
  return createHash("sha256").update(contents).digest("hex").slice(0, 8);
}

type StaticFile = Extract<OutputFile, { kind: "copy" }>;

/** Writes `files` into a new `static/` and lists them as `listStaticFiles` does. */
async function staticFiles(
  files: Record<string, string | Uint8Array>,
): Promise<StaticFile[]> {
  const folder = await mkdtemp(join(tmpdir(), "sheaf-fingerprint-"));
  const listed: StaticFile[] = [];
  for (const [path, contents] of Object.entries(files)) {
    const source = join(folder, "static", path);
    await mkdir(dirname(source), { recursive: true });
    await writeFile(source, contents);
    listed.push({ kind: "copy", path, source });
  }
  return listed;
}

/** The text of the output at `path`, whether written or copied. */
async function textOf(copies: OutputFile[], path: string): Promise<string> {
  const copy = copies.find((file) => file.path === path);
  if (copy === undefined) throw new Error(`No copy at ${path}`);
  if (copy.kind === "copy") return await Bun.file(copy.source).text();
  return copy.kind === "text"
    ? copy.content
    : new TextDecoder().decode(copy.content);
}

/** The hashed copy of the stylesheet at `path`. */
async function hashedText(
  result: Awaited<ReturnType<typeof fingerprintedCopies>>,
  path: string,
): Promise<string> {
  const stylesheet = result.stylesheets.find((s) => s.path === path);
  if (stylesheet === undefined) throw new Error(`No stylesheet ${path}`);
  return textOf(result.copies, stylesheet.hashed);
}

describe("hashedPath", () => {
  test("puts the first eight hex digits of the SHA-256 before the extension", () => {
    expect(hashedPath("style.css", bytes)).toBe(`style.${digest}.css`);
  });

  test("keeps the folder, and the dots of the name", () => {
    expect(hashedPath("css/site.css", bytes)).toBe(`css/site.${digest}.css`);
    expect(hashedPath("a.b.css", bytes)).toBe(`a.b.${digest}.css`);
  });

  test("changes with one byte and not otherwise", () => {
    const changed = bytes.slice();
    changed[0] = (changed[0] ?? 0) ^ 1;

    expect(hashedPath("style.css", changed)).not.toBe(
      hashedPath("style.css", bytes),
    );
    expect(hashedPath("style.css", bytes.slice())).toBe(
      hashedPath("style.css", bytes),
    );
  });
});

describe("fingerprintedCopies", () => {
  test("makes one copy and stylesheet of each .css file, whatever its case, and ignores the rest", async () => {
    const folder = await mkdtemp(join(tmpdir(), "sheaf-fingerprint-"));
    const files: OutputFile[] = [];
    for (const path of ["style.css", "css/THEME.CSS", "favicon.svg", ".css"]) {
      const source = join(folder, path.replaceAll("/", "-"));
      await writeFile(source, bytes);
      files.push({ kind: "copy", path, source });
    }

    const { stylesheets, scripts, copies } = await fingerprintedCopies(
      files,
      atRoot,
    );

    expect(scripts).toEqual([]);
    expect(stylesheets).toEqual([
      { path: "style.css", hashed: `style.${digest}.css` },
      { path: "css/THEME.CSS", hashed: `css/THEME.${digest}.CSS` },
    ]);
    expect(copies).toEqual([
      {
        kind: "copy",
        path: `style.${digest}.css`,
        source: join(folder, "style.css"),
      },
      {
        kind: "copy",
        path: `css/THEME.${digest}.CSS`,
        source: join(folder, "css-THEME.CSS"),
      },
    ]);
  });

  test("makes one copy and script of each .js and .mjs file, and not of .json", async () => {
    const folder = await mkdtemp(join(tmpdir(), "sheaf-fingerprint-"));
    const files: OutputFile[] = [];
    for (const path of ["app.js", "js/search.mjs", "data.json", "Up.JS"]) {
      const source = join(folder, path.replaceAll("/", "-"));
      await writeFile(source, bytes);
      files.push({ kind: "copy", path, source });
    }

    const { stylesheets, scripts, copies } = await fingerprintedCopies(
      files,
      atRoot,
    );

    expect(stylesheets).toEqual([]);
    expect(scripts).toEqual([
      { path: "app.js", hashed: `app.${digest}.js` },
      { path: "js/search.mjs", hashed: `js/search.${digest}.mjs` },
      { path: "Up.JS", hashed: `Up.${digest}.JS` },
    ]);
    expect(copies.map(({ path }) => path)).toEqual([
      `app.${digest}.js`,
      `js/search.${digest}.mjs`,
      `Up.${digest}.JS`,
    ]);
  });
});

describe("fingerprintedCopies, for the files a stylesheet refers to", () => {
  test("copies a relative target under its hashed name and refers to that", async () => {
    const css = "@font-face { src: url(../fonts/a.woff2) }";
    const files = await staticFiles({
      "css/style.css": css,
      "fonts/a.woff2": "font",
    });

    const result = await fingerprintedCopies(files, atRoot);

    const font = `fonts/a.${hashOf("font")}.woff2`;
    expect(result.problems).toEqual([]);
    expect(result.copies).toContainEqual({
      kind: "copy",
      path: font,
      source: files[1]?.source as string,
    });
    expect(result.referenced).toEqual([
      { path: "fonts/a.woff2", hashed: font },
    ]);
    expect(await hashedText(result, "css/style.css")).toBe(
      `@font-face { src: url(../fonts/a.${hashOf("font")}.woff2) }`,
    );
    expect(files[0]).toEqual({
      kind: "copy",
      path: "css/style.css",
      source: files[0]?.source as string,
    });
  });

  test("adds the base path, once, to a root-relative target", async () => {
    const files = await staticFiles({
      "style.css": "a { background: url(/img/a.png) }",
      "img/a.png": "png",
    });
    const png = `img/a.${hashOf("png")}.png`;

    const atSlash = await fingerprintedCopies(files, atRoot);
    const atBlog = await fingerprintedCopies(files, {
      basePath: "/blog/",
      leftOut: [],
      generated: [],
    });

    expect(await hashedText(atSlash, "style.css")).toBe(
      `a { background: url(/${png}) }`,
    );
    expect(await hashedText(atBlog, "style.css")).toBe(
      `a { background: url(/blog/${png}) }`,
    );
  });

  test("finds a root-relative target that already starts with the base path", async () => {
    const files = await staticFiles({
      "style.css": "a { background: url(/blog/img/a.png) }",
      "img/a.png": "png",
    });

    const result = await fingerprintedCopies(files, {
      basePath: "/blog/",
      leftOut: [],
      generated: [],
    });

    expect(result.problems).toEqual([]);
    expect(await hashedText(result, "style.css")).toBe(
      `a { background: url(/blog/img/a.${hashOf("png")}.png) }`,
    );
  });

  test("finds a root-relative target whose base path is percent-encoded", async () => {
    const files = await staticFiles({
      "style.css": "a { background: url(/bl%6Fg/img/a.png) }",
      "img/a.png": "png",
    });

    const result = await fingerprintedCopies(files, {
      basePath: "/blog/",
      leftOut: [],
      generated: [],
    });

    expect(result.problems).toEqual([]);
    expect(await hashedText(result, "style.css")).toBe(
      `a { background: url(/blog/img/a.${hashOf("png")}.png) }`,
    );
  });

  test("leaves alone a target the build writes besides static/", async () => {
    const css =
      "a { background: url(/_sheaf/images/a.1234.webp) } b { background: url(/blog/robots.txt) }";
    const files = await staticFiles({ "style.css": css });

    const result = await fingerprintedCopies(files, {
      basePath: "/blog/",
      leftOut: [],
      generated: ["_sheaf/images/a.1234.webp", "robots.txt"],
    });

    expect(result.problems).toEqual([]);
    expect(await hashedText(result, "style.css")).toBe(css);
  });

  test("keeps every other byte of a stylesheet that is not UTF-8", async () => {
    const latin1 = (text: string) => Buffer.from(text, "latin1");
    const css = latin1('a { content: "\u00e9"; background: url(a.png) }');
    const files = await staticFiles({ "style.css": css, "a.png": "png" });

    const result = await fingerprintedCopies(files, atRoot);

    const expected = latin1(
      `a { content: "\u00e9"; background: url(a.${hashOf("png")}.png) }`,
    );
    const copy = result.copies.find(
      ({ path }) => path === `style.${hashOf(expected)}.css`,
    );
    expect(copy).toEqual({
      kind: "bytes",
      path: `style.${hashOf(expected)}.css`,
      content: expected,
    });
  });

  test("decodes and normalizes a target, and keeps it encoded as written", async () => {
    const files = await staticFiles({
      "style.css": `@font-face { src: url("my%20font.woff2") }\na { background: url(caf%C3%A9.png) }`,
      "my font.woff2": "font",
      "cafe\u0301.png": "png",
    });

    const result = await fingerprintedCopies(files, atRoot);

    expect(result.problems).toEqual([]);
    expect(await hashedText(result, "style.css")).toBe(
      `@font-face { src: url("my%20font.${hashOf("font")}.woff2") }\na { background: url(caf%C3%A9.${hashOf("png")}.png) }`,
    );
  });

  test("reports a target that differs in case, naming the file", async () => {
    const files = await staticFiles({
      "style.css": "a { background: url(A.PNG) }",
      "a.png": "png",
    });

    const { problems } = await fingerprintedCopies(files, atRoot);

    expect(problems.map(({ title }) => title)).toEqual(["BROKEN LINK"]);
    expect(problems[0]?.hint).toContain("`a.png`");
  });

  test("keeps a target's fragment and query", async () => {
    const files = await staticFiles({
      "style.css":
        "a { mask: url(icons.svg#star); src: url('font.woff2?v=2') }",
      "icons.svg": "svg",
      "font.woff2": "font",
    });

    const result = await fingerprintedCopies(files, atRoot);

    expect(await hashedText(result, "style.css")).toBe(
      `a { mask: url(icons.${hashOf("svg")}.svg#star); src: url('font.${hashOf("font")}.woff2?v=2') }`,
    );
  });

  test("hashes an imported stylesheet after rewriting it, from the leaves up", async () => {
    const before = await staticFiles({
      "main.css": '@import "base.css";',
      "base.css": "a { background: url(a.png) }",
      "a.png": "one",
    });
    const after = await staticFiles({
      "main.css": '@import "base.css";',
      "base.css": "a { background: url(a.png) }",
      "a.png": "two",
    });

    const result = await fingerprintedCopies(before, atRoot);
    const changed = await fingerprintedCopies(after, atRoot);

    const base = `a { background: url(a.${hashOf("one")}.png) }`;
    expect(await hashedText(result, "base.css")).toBe(base);
    expect(await hashedText(result, "main.css")).toBe(
      `@import "base.${hashOf(base)}.css";`,
    );
    expect(changed.stylesheets.find((s) => s.path === "main.css")).not.toEqual(
      result.stylesheets.find((s) => s.path === "main.css"),
    );
  });

  test("warns about a target that does not exist, at its place, and leaves it as written", async () => {
    const css = "a {\n  color: red;\n}\nb { background: url(missing.png) }";
    const files = await staticFiles({ "css/style.css": css });

    const result = await fingerprintedCopies(files, atRoot);

    expect(result.problems).toHaveLength(1);
    const [problem] = result.problems;
    expect(problem?.title).toBe("BROKEN LINK");
    expect(problem?.severity).toBe("warning");
    expect(problem?.sourcePath).toBe("static/css/style.css");
    expect(problem?.span).toEqual({
      start: { line: 4, column: 21 },
      end: { line: 4, column: 32 },
    });
    expect(problem?.message).toContain("`missing.png`");
    expect(result.stylesheets).toEqual([
      { path: "css/style.css", hashed: `css/style.${hashOf(css)}.css` },
    ]);
  });

  test("warns about a target outside static/", async () => {
    const files = await staticFiles({
      "css/style.css": "a { background: url(../../outside.png) }",
    });

    const { problems } = await fingerprintedCopies(files, atRoot);

    expect(problems.map(({ title }) => title)).toEqual(["BROKEN LINK"]);
    expect(problems[0]?.severity).toBe("warning");
    expect(problems[0]?.message).toContain("outside `static/`");
  });

  test("rewrites the fonts that exist and leaves the missing ones as written", async () => {
    const css =
      "@font-face { src: url(a.woff2) format('woff2'), url(a.woff) format('woff'), url(a.ttf) format('truetype') }";
    const files = await staticFiles({ "style.css": css, "a.woff2": "font" });

    const result = await fingerprintedCopies(files, atRoot);

    expect(
      result.problems.map(({ title, severity, message }) => ({
        title,
        severity,
        missing: message.match(/`(.*?)`/)?.[1],
      })),
    ).toEqual([
      { title: "BROKEN LINK", severity: "warning", missing: "a.woff" },
      { title: "BROKEN LINK", severity: "warning", missing: "a.ttf" },
    ]);
    expect(await hashedText(result, "style.css")).toBe(
      css.replace("url(a.woff2)", `url(a.${hashOf("font")}.woff2)`),
    );
  });

  test("leaves alone a target with a CSS escape, which it does not unescape", async () => {
    const css = 'a { background: url(a\\ b.png); mask: url("caf\\e9.png") }';
    const files = await staticFiles({ "style.css": css });

    const result = await fingerprintedCopies(files, atRoot);

    expect(result.problems).toEqual([]);
    expect(await hashedText(result, "style.css")).toBe(css);
  });

  test("warns about stylesheets that import each other, once, and rewrites neither", async () => {
    const files = await staticFiles({
      "a.css": '@import "b.css";',
      "b.css": '@import "a.css";',
    });

    const result = await fingerprintedCopies(files, atRoot);

    expect(result.problems.map(({ title }) => title)).toEqual([
      "BAD STYLESHEET",
    ]);
    expect(result.problems[0]?.severity).toBe("warning");
    expect(result.problems[0]?.message).toContain(
      "`a.css` → `b.css` → `a.css`",
    );
    expect(await hashedText(result, "a.css")).toBe('@import "b.css";');
    expect(await hashedText(result, "b.css")).toBe('@import "a.css";');
  });

  test("copies a file once, however many stylesheets refer to it", async () => {
    const files = await staticFiles({
      "one.css": "a { background: url(a.png) }",
      "two.css": "b { background: url(/a.png) }",
      "main.css": '@import "one.css"; @import url(two.css);',
      "icons.css": "i { color: red }",
      "uses-icons.css": "x { background: url(icons.css) }",
      "a.png": "png",
    });

    const { copies, stylesheets } = await fingerprintedCopies(files, atRoot);

    const paths = copies.map(({ path }) => path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.filter((path) => path.startsWith("a."))).toEqual([
      `a.${hashOf("png")}.png`,
    ]);
    expect(paths.filter((path) => path.startsWith("icons."))).toEqual([
      `icons.${hashOf("i { color: red }")}.css`,
    ]);
    expect(stylesheets.map(({ path }) => path)).toEqual([
      "one.css",
      "two.css",
      "main.css",
      "icons.css",
      "uses-icons.css",
    ]);
  });

  test("leaves alone a target left out of static/, inside a folder left out, or only a query", async () => {
    const css =
      "a { background: url(broken.png) } b { src: url(/fonts/a.woff2) } c { background: url(?v=2) }";
    const files = await staticFiles({ "style.css": css });

    const result = await fingerprintedCopies(files, {
      basePath: "/",
      leftOut: ["broken.png", "fonts"],
      generated: [],
    });

    expect(result.problems).toEqual([]);
    expect(await hashedText(result, "style.css")).toBe(css);
  });

  test("copies the bytes of a stylesheet with nothing to rewrite, whatever its encoding", async () => {
    const latin1 = new Uint8Array([
      0x61, 0x3a, 0x3a, 0x61, 0x66, 0x74, 0x65, 0x72, 0x7b, 0x63, 0x6f, 0x6e,
      0x74, 0x65, 0x6e, 0x74, 0x3a, 0x22, 0xe9, 0x22, 0x7d,
    ]);
    const plain = "a { background: url(https://example.com/a.png) }";
    const files = await staticFiles({
      "latin1.css": latin1,
      "plain.css": plain,
    });

    const { copies } = await fingerprintedCopies(files, atRoot);

    expect(copies).toEqual([
      {
        kind: "copy",
        path: `latin1.${hashOf(latin1)}.css`,
        source: files[0]?.source as string,
      },
      {
        kind: "copy",
        path: `plain.${hashOf(plain)}.css`,
        source: files[1]?.source as string,
      },
    ]);
  });
});

describe("standIns", () => {
  test("lets each stylesheet and script left out stand for itself", () => {
    expect(standIns(["css/a.css", "app.mjs", "b.JS", "logo.png"])).toEqual({
      stylesheets: [{ path: "css/a.css", hashed: "css/a.css" }],
      scripts: [
        { path: "app.mjs", hashed: "app.mjs" },
        { path: "b.JS", hashed: "b.JS" },
      ],
    });
  });
});
