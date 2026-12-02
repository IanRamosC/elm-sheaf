import { describe, expect, test } from "bun:test";
import { isLocal, references } from "../../src/emit/stylesheet-references";

const targets = (css: string) => references(css).map((r) => r.target);

describe("references", () => {
  test("finds an unquoted url() and its offsets", () => {
    const css = "a { background: url(img/a.png) }";
    const found = references(css);

    expect(found).toHaveLength(1);
    expect(found[0]?.target).toBe("img/a.png");
    expect(css.slice(found[0]?.start, found[0]?.end)).toBe("img/a.png");
  });

  test("leaves out the quotes and the space inside url()", () => {
    expect(targets(`url("a b.png")`)).toEqual(["a b.png"]);
    expect(targets("url('a.png')")).toEqual(["a.png"]);
    expect(targets("url( a.png )")).toEqual(["a.png"]);
  });

  test("finds @import with a string or a url()", () => {
    expect(targets(`@import "base.css";`)).toEqual(["base.css"]);
    expect(targets(`@import 'base.css' screen;`)).toEqual(["base.css"]);
    expect(targets("@import url(base.css);")).toEqual(["base.css"]);
  });

  test("skips comments and strings", () => {
    expect(targets(`/* url(no.png) */ a { content: "url(no.png)" }`)).toEqual(
      [],
    );
  });

  test("matches url and @import in any case", () => {
    expect(targets("URL(a.png)")).toEqual(["a.png"]);
    expect(targets(`@IMPORT "a.css";`)).toEqual(["a.css"]);
  });

  test("does not take other names ending in url", () => {
    expect(targets("a { --myurl(x) }")).toEqual([]);
    expect(targets("a { b: fooUrl(x) }")).toEqual([]);
  });

  test("does not take an unquoted url with a space in it", () => {
    expect(targets("url(a b.png)")).toEqual([]);
  });

  test("keeps an escaped quote as written", () => {
    expect(targets(`url("a\\"b.png")`)).toEqual([`a\\"b.png`]);
  });

  test("points at the first character of the target", () => {
    const css =
      "a { background: url(a.png) }\n\nb { background: url('b.png') }";
    const [first, second] = references(css);

    expect(first?.span).toEqual({
      start: { line: 1, column: 21 },
      end: { line: 1, column: 26 },
    });
    expect(second?.span).toEqual({
      start: { line: 3, column: 22 },
      end: { line: 3, column: 27 },
    });
  });
});

describe("isLocal", () => {
  test("accepts paths of the site", () => {
    for (const target of ["a.png", "../a.png", "/a.png", "a.png?v=2"]) {
      expect(isLocal(target)).toBe(true);
    }
  });

  test("rejects URLs with a scheme, protocol-relative ones, fragments and nothing", () => {
    for (const target of [
      "https://x.dev/a.png",
      "data:image/png;base64,AA",
      "blob:x",
      "about:blank",
      "//cdn.x/a.png",
      "#gradient",
      "",
    ]) {
      expect(isLocal(target)).toBe(false);
    }
  });
});
