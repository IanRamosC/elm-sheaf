import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "../src/build";
import { copyFixture, removeFixtureCopies } from "./support/fixtures";

// The first compile of a site can take several seconds.
const SLOW = 60_000;

const REPO = join(import.meta.dir, "../..");

// The docs site's own copy, installed by `bun install` in docs/. Its command
// is run with `bun --bun`, because under Node it looks for the binary that
// matches Node's architecture, which under Rosetta is one Bun never installed.
const PAGEFIND = join(REPO, "docs/node_modules/pagefind/lib/runner/bin.cjs");
const hasPagefind = existsSync(PAGEFIND);
if (!hasPagefind) {
  console.warn(
    `Skipping the search index tests: ${PAGEFIND} is missing. Run \`bun install\` in docs/ to install Pagefind.`,
  );
}

/** Every `<script>` and `<link rel="stylesheet">` tag on the page. */
function scriptsAndStylesheets(html: string): string[] {
  return [
    ...html.matchAll(/<script[^>]*>|<link [^>]*rel="stylesheet"[^>]*>/g),
  ].map(([tag]) => tag);
}

describe("the search recipe", () => {
  let root: string;
  let ok: boolean;

  const read = (path: string) => readFileSync(join(root, "dist", path), "utf8");

  beforeAll(async () => {
    root = copyFixture("search");
    const result = await build(root, {
      mode: "production",
      now: new Date("2026-12-01T00:00:00Z"),
      output: join(root, "dist"),
      optimize: true,
      siteUrl: "https://example.com/blog/",
      log: () => {},
    });
    ok = result.ok;
  }, SLOW);

  afterAll(removeFixtureCopies);

  test("builds the site under a base path", () => {
    expect(ok).toBe(true);
  });

  test("links only search.js on the search page, as a module", () => {
    expect(scriptsAndStylesheets(read("search/index.html"))).toEqual([
      expect.stringMatching(
        /^<script src="\/blog\/search\.[0-9a-f]+\.js" type="module">$/,
      ),
    ]);
  });

  test("adds no script to any other page", () => {
    for (const page of ["posts/frontmatter/index.html", "404.html"]) {
      expect(read(page)).not.toContain("<script");
    }
  });

  test("uses the same search.js as the documentation site", () => {
    expect(readFileSync(join(root, "static/search.js"), "utf8")).toBe(
      readFileSync(join(REPO, "docs/static/search.js"), "utf8"),
    );
  });

  test.skipIf(!hasPagefind)(
    "indexes the posts and nothing else, and writes the UI beside the index",
    () => {
      const indexing = Bun.spawnSync(
        ["bun", "--bun", PAGEFIND, "--site", "dist"],
        { cwd: root, stdout: "pipe", stderr: "pipe" },
      );
      const output = `${indexing.stdout}${indexing.stderr}`;
      expect(indexing.exitCode, output).toBe(0);
      expect(output).toContain("Indexed 2 pages");
      for (const file of ["pagefind.js", "pagefind-ui.js", "pagefind-ui.css"]) {
        expect(existsSync(join(root, "dist/pagefind", file))).toBe(true);
      }
    },
    SLOW,
  );
});
