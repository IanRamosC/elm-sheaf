import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { build } from "../src/build";
import { initSite } from "../src/init/init";

const STARTER = join(import.meta.dir, "../templates/default");
const REPO = join(import.meta.dir, "../..");
const SLOW = 60_000;

/** Creates the site the way `sheaf init --local` does, in a folder of its own. */
async function initStarter(): Promise<string> {
  const root = join(mkdtempSync(join(tmpdir(), "sheaf-starter-")), "site");
  const created = await initSite(root, { local: REPO, today: "2026-01-02" });
  if (!created.ok) throw new Error(created.error[0]?.message);
  return root;
}

function htmlFilesIn(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".html"))
    .map((path) => join(directory, path));
}

describe("the default starter", () => {
  let root = "";
  let built: Awaited<ReturnType<typeof build>>;
  const read = (path: string) => readFileSync(join(root, "dist", path), "utf8");

  beforeAll(async () => {
    root = await initStarter();
    // A second post, a day older than the welcome post, so each has a neighbor.
    writeFileSync(
      join(root, "content/posts/older.md"),
      "---\ntitle: An older post\ndate: 2026-01-01\n---\n\nHi.\n",
    );
    writeFileSync(
      join(root, "content/posts/summarized.md"),
      "---\ntitle: A summarized post\ndate: 2025-12-31\nsummary: Complete on its own.\n---\n\nHi.\n",
    );
    built = await build(root, {
      mode: "production",
      now: new Date("2026-01-03T00:00:00Z"),
      output: join(root, "dist"),
      optimize: true,
      log: () => {},
    });
  }, SLOW);

  afterAll(() => rmSync(dirname(root), { recursive: true, force: true }));

  test("builds", () => {
    expect(built.ok ? [] : built.error.map(({ title }) => title)).toEqual([]);
  });

  test("every page has a skip link to its main landmark", () => {
    for (const path of ["index.html", "about/index.html", "404.html"]) {
      const page = read(path);
      expect(page).toContain('href="#main"');
      expect(page).toContain('<main id="main">');
    }
  });

  test("every page links the favicon, which is written to the site", () => {
    expect(read("index.html")).toContain(
      '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    );
    expect(existsSync(join(root, "dist", "favicon.svg"))).toBe(true);
  });

  test("the welcome post has highlighted code and a callout", () => {
    const post = read("posts/welcome/index.html");
    expect(post).toContain('<pre class="shiki line-numbers"');
    expect(post).toContain('<aside class="callout note">');
    expect(post).toContain('property="og:type" content="article"');
  });

  test("the welcome post's code marks, inserts and deletes lines", () => {
    const post = read("posts/welcome/index.html");
    expect(post).toContain('<mark class="line">');
    expect(post).toContain('<ins class="line">');
    expect(post).toContain('<del class="line">');
  });

  test("a post's byline has its reading time", () => {
    expect(read("posts/welcome/index.html")).toMatch(
      /<p class="byline">.*?<span>\d+ min read<\/span>.*?<\/p>/s,
    );
  });

  test("the home page shows the welcome post's excerpt and a link to the rest", () => {
    const index = read("index.html");
    expect(index).toContain('<div class="excerpt"><p>This post is Markdown');
    expect(index).not.toContain("What to edit first");
    expect(index).toContain(
      '<a href="/posts/welcome/">Read more<span class="visually-hidden"> about Welcome to your blog</span></a>',
    );
  });

  test("a post without an excerpt or a summary is listed by its title alone", () => {
    const older = read("index.html").match(
      /<li><h2><a href="\/posts\/older\/">.*?<\/li>/s,
    )?.[0];
    expect(older).toBeDefined();
    expect(older).not.toContain("Read more");
    expect(older).not.toContain("<p>");
  });

  test("a post with a summary and no excerpt is listed with its summary", () => {
    const summarized = read("index.html").match(
      /<li><h2><a href="\/posts\/summarized\/">.*?<\/li>/s,
    )?.[0];
    expect(summarized).toContain("<p>Complete on its own.</p>");
    expect(summarized).not.toContain("Read more");
  });

  test("the archive lists titles only", () => {
    const archive = read("archive/index.html");
    expect(archive).not.toContain('class="excerpt"');
    expect(archive).not.toContain("Read more");
  });

  test("the welcome post lists its sections", () => {
    const contents = read("posts/welcome/index.html").match(
      /<nav aria-label="Contents">.*?<\/nav>/s,
    )?.[0];
    expect(contents).toBeDefined();
    expect(contents).toContain('href="#what-to-edit-first"');
    expect(contents).toContain('href="#code"');
    expect(contents).toContain('href="#older-and-newer-posts"');
  });

  test("a post with few sections has no contents", () => {
    expect(read("posts/older/index.html")).not.toContain(
      'aria-label="Contents"',
    );
  });

  test("each post links to its older and newer neighbor", () => {
    const morePosts = (path: string) =>
      read(path).match(/<nav aria-label="More posts">.*?<\/nav>/s)?.[0] ?? "";
    expect(morePosts("posts/welcome/index.html")).toContain("Older");
    expect(morePosts("posts/welcome/index.html")).toContain(
      'href="/posts/older/"',
    );
    expect(morePosts("posts/older/index.html")).toContain("Newer");
    expect(morePosts("posts/older/index.html")).toContain(
      'href="/posts/welcome/"',
    );
  });

  test("each post's older and newer links say which way they go", () => {
    const linkTo = (page: string, target: string) =>
      read(page).match(new RegExp(`<a [^>]*href="${target}"[^>]*>`))?.[0];
    expect(linkTo("posts/welcome/index.html", "/posts/older/")).toContain(
      'rel="prev"',
    );
    expect(linkTo("posts/older/index.html", "/posts/welcome/")).toContain(
      'rel="next"',
    );
  });

  test("each feed is linked once from the head", () => {
    const index = read("index.html");
    expect(
      index.split('rel="alternate" type="application/rss+xml"'),
    ).toHaveLength(2);
    expect(
      index.split('rel="alternate" type="application/atom+xml"'),
    ).toHaveLength(2);
  });

  test("the feed has the welcome post", () => {
    expect(read("feed.xml")).toContain("/posts/welcome/");
  });

  test("the output has no JavaScript", () => {
    for (const path of htmlFilesIn(join(root, "dist"))) {
      expect(readFileSync(path, "utf8")).not.toContain("<script");
    }
  });

  test("the Elm is formatted with elm-format", () => {
    const result = spawnSync(
      "elm-format",
      ["--validate", join(STARTER, "src")],
      {
        encoding: "utf8",
      },
    );
    expect((result.stdout + result.stderr).trim()).toBe("[]");
    expect(result.status).toBe(0);
  });

  test("the deploy workflow keeps hidden files such as .well-known", () => {
    const workflow = readFileSync(
      join(STARTER, ".github/workflows/deploy.yml"),
      "utf8",
    );
    expect(workflow).toContain("include-hidden-files: true");
  });
});
