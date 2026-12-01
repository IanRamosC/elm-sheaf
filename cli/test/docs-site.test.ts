import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { build } from "../src/build";

// The first compile of a site can take several seconds.
const SLOW = 60_000;

const REPO = join(import.meta.dir, "../..");
const BASE = "/elm-sheaf";

const REPOSITORY = "https://github.com/IanRamosC/elm-sheaf";

/** The guide's groups, in the order the index shows them. */
const SECTIONS = ["Start", "Guides", "Reference", "About"] as const;

/** Every page of the guide, in the order of its index. */
const GUIDE = [
  ["why", "Why Sheaf", "Start"],
  ["getting-started", "Getting started", "Start"],
  ["coming-from", "Coming from Hugo, Jekyll or Eleventy", "Start"],
  ["content", "Content", "Guides"],
  ["templates", "Templates", "Guides"],
  ["static-files-and-images", "Static files and images", "Guides"],
  ["deploying", "Deploying", "Guides"],
  ["search", "Search", "Guides"],
  ["configuration", "Configuration", "Reference"],
  ["cli", "CLI reference", "Reference"],
  ["api", "API reference", "Reference"],
  ["troubleshooting", "Troubleshooting", "Reference"],
  ["stability", "Stability", "Reference"],
  ["how-it-works", "How Sheaf works", "About"],
  ["performance", "Performance", "About"],
  ["faq", "Questions and answers", "About"],
  ["roadmap", "Roadmap", "About"],
] as const;

/**
 * Copies `docs/` to a temporary folder, adds `extraFiles` (paths relative to
 * the site, with their contents), and builds it. The copy reaches the Elm
 * package by an absolute path, since it no longer sits beside `src/`.
 */
async function buildDocs(extraFiles: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "sheaf-docs-"));
  cpSync(join(REPO, "docs"), root, {
    recursive: true,
    filter: (source) =>
      !/[\\/](\.sheaf|dist|elm-stuff|node_modules)$/.test(source),
  });

  const elmJsonPath = join(root, "elm.json");
  const elmJson = JSON.parse(readFileSync(elmJsonPath, "utf8"));
  elmJson["source-directories"] = elmJson["source-directories"].map(
    (directory: string) =>
      directory === "../src" ? join(REPO, "src") : directory,
  );
  writeFileSync(elmJsonPath, JSON.stringify(elmJson, null, 2));

  for (const [path, contents] of Object.entries(extraFiles)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }

  const output = join(root, "dist");
  const result = await build(root, {
    mode: "production",
    now: new Date("2026-12-01T00:00:00Z"),
    output,
    optimize: true,
    log: () => {},
  });
  return { root, output, result };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The href of the page's link with this `rel`, if it has one. */
function relHref(html: string, rel: string): string | undefined {
  const link = new RegExp(`<a [^>]*rel="${rel}"[^>]*>`).exec(html)?.[0];
  return link && /href="([^"]*)"/.exec(link)?.[1];
}

describe("the documentation site", () => {
  let site: Awaited<ReturnType<typeof buildDocs>>;

  const read = (path: string) => readFileSync(join(site.output, path), "utf8");

  beforeAll(async () => {
    site = await buildDocs();
  }, SLOW);

  afterAll(() => rmSync(site.root, { recursive: true, force: true }));

  test("builds the documentation site", () => {
    expect(site.result.ok).toBe(true);
    const pages = [
      "index.html",
      "guide/index.html",
      ...GUIDE.map(([slug]) => `guide/${slug}/index.html`),
      "search/index.html",
      "showcase/index.html",
      "404.html",
      "sitemap.xml",
      "robots.txt",
    ];
    expect(
      pages.filter((page) => !existsSync(join(site.output, page))),
    ).toEqual([]);
  });

  test("writes the landing page once, at the root", () => {
    expect(existsSync(join(site.output, "index/index.html"))).toBe(false);
  });

  test("links search.js on the Search page only, as a module", () => {
    const scripts = (html: string) =>
      [...html.matchAll(/<script[^>]*>/g)].map(([tag]) => tag);
    expect(scripts(read("search/index.html"))).toEqual([
      expect.stringMatching(
        new RegExp(
          `^<script src="${BASE}/search\\.[0-9a-f]+\\.js" type="module">$`,
        ),
      ),
    ]);
    const others = [
      "index.html",
      "guide/index.html",
      ...GUIDE.map(([slug]) => `guide/${slug}/index.html`),
      "showcase/index.html",
      "404.html",
    ];
    expect(others.filter((page) => read(page).includes("<script"))).toEqual([]);
  });

  test("marks only the pages to search for Pagefind", () => {
    expect(read("guide/content/index.html")).toContain(
      '<main id="main" data-pagefind-body="">',
    );
    for (const page of ["search/index.html", "404.html"]) {
      expect(read(page)).not.toContain("data-pagefind-body");
    }
  });

  test("lists the guide in its groups, in order", () => {
    const html =
      /<main [^>]*>(.*?)<\/main>/s.exec(read("guide/index.html"))?.[1] ?? "";
    const headings = [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map(
      ([, heading]) => heading,
    );
    expect(headings).toEqual([...SECTIONS]);

    const groups = html.split(/<h2[^>]*>/).slice(1);
    for (const [index, section] of SECTIONS.entries()) {
      const titles = [
        ...(groups[index] ?? "").matchAll(/<a [^>]*>([^<]*)<\/a>/g),
      ].map(([, title]) => title);
      expect(titles).toEqual(
        GUIDE.filter(([, , group]) => group === section).map(
          ([, title]) => title,
        ),
      );
    }
  });

  test("orders the sidebar and the neighbours like the index", () => {
    const sidebar = /<nav class="sidebar"[^>]*>(.*?)<\/nav>/s.exec(
      read("guide/templates/index.html"),
    )?.[1];
    expect(
      [...(sidebar ?? "").matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map(
        ([, title]) => title,
      ),
    ).toEqual(GUIDE.map(([, title]) => title));

    for (const [index, [slug]] of GUIDE.entries()) {
      const html = read(`guide/${slug}/index.html`);
      const previous = GUIDE[index - 1];
      const next = GUIDE[index + 1];
      expect(relHref(html, "prev")).toBe(
        previous && `${BASE}/guide/${previous[0]}/`,
      );
      expect(relHref(html, "next")).toBe(next && `${BASE}/guide/${next[0]}/`);
    }
  });

  test("marks the current page in the sidebar", () => {
    const html = read("guide/templates/index.html");
    const current = [...html.matchAll(/<a [^>]*aria-current="page"[^>]*>/g)];
    expect(current).toHaveLength(1);
    expect(current[0]?.[0]).toContain(`href="${BASE}/guide/templates/"`);
  });

  test(
    "shows contents on long pages only",
    async () => {
      const contents =
        /<nav [^>]*aria-label="On this page"[^>]*>(.*?)<\/nav>/s.exec(
          read("guide/templates/index.html"),
        )?.[1];
      expect(contents).toContain('href="#pages"');
      expect(contents).toContain('href="#routes"');

      const short = await buildDocs({
        "content/guide/short.md": [
          "---",
          "title: Short",
          "section: About",
          "order: 99",
          "description: A page with a single section.",
          "---",
          "",
          "## The only section",
          "",
          "Nothing else.",
          "",
        ].join("\n"),
      });
      try {
        expect(short.result.ok).toBe(true);
        const html = readFileSync(
          join(short.output, "guide/short/index.html"),
          "utf8",
        );
        expect(html).toContain("The only section");
        expect(html).not.toContain('aria-label="On this page"');
      } finally {
        rmSync(short.root, { recursive: true, force: true });
      }
    },
    SLOW,
  );

  test("has the header links", () => {
    const nav = /<nav aria-label="Site">(.*?)<\/nav>/s.exec(
      read("index.html"),
    )?.[1];
    expect(
      [...(nav ?? "").matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map(
        ([, attributes, label]) => [label, attributes],
      ),
    ).toEqual([
      ["Why Sheaf", `href="${BASE}/guide/why/"`],
      ["Guide", `href="${BASE}/guide/"`],
      ["Search", `href="${BASE}/search/"`],
      ["API", `href="${BASE}/guide/api/"`],
      ["Showcase", `href="${BASE}/showcase/"`],
      ["GitHub", `href="${REPOSITORY}"`],
    ]);
  });

  test("says in the footer what built the site, and where each page comes from", () => {
    const { version } = JSON.parse(
      readFileSync(join(REPO, "cli/package.json"), "utf8"),
    );
    const footerOf = (page: string) =>
      /<footer [^>]*>(.*?)<\/footer>/s.exec(read(page))?.[1] ?? "";
    const linkTo = (footer: string, label: string) =>
      new RegExp(`<a href="([^"]*)">${label}</a>`).exec(footer)?.[1];

    // Each page with its file in the repository, and whether that file is
    // the Markdown its text is written in.
    const pages: [string, string, boolean][] = [
      ["index.html", "docs/content/pages/index.md", true],
      ["search/index.html", "docs/content/pages/search.md", true],
      ["showcase/index.html", "docs/content/pages/showcase.md", true],
      ["guide/index.html", "docs/src/Docs/Guide.elm", false],
      ["404.html", "docs/src/Docs/NotFound.elm", false],
      ...GUIDE.map(([slug]): [string, string, boolean] => [
        `guide/${slug}/index.html`,
        `docs/content/guide/${slug}.md`,
        true,
      ]),
    ];
    for (const [page, file, isMarkdown] of pages) {
      expect(existsSync(join(REPO, file))).toBe(true);
      const footer = footerOf(page);
      expect(/Built with Sheaf ([^ <]+)/.exec(footer)?.[1]).toBe(version);
      expect(linkTo(footer, "Source of this page")).toBe(
        `${REPOSITORY}/blob/main/${file}`,
      );
      // A page made by a template alone has nothing to edit.
      expect(linkTo(footer, "Edit this page on GitHub")).toBe(
        isMarkdown ? `${REPOSITORY}/edit/main/${file}` : undefined,
      );
    }
  });

  test("gives link previews an image and a large card", () => {
    expect(existsSync(join(site.output, "social-preview.png"))).toBe(true);
    for (const page of ["index.html", "guide/content/index.html"]) {
      const html = read(page);
      expect(html).toContain(
        '<meta property="og:image" content="https://ianramosc.github.io/elm-sheaf/social-preview.png">',
      );
      expect(html).toContain(
        '<meta name="twitter:card" content="summary_large_image">',
      );
    }
  });

  test("links the not-found page to the home page, the guide and the CLI reference", () => {
    const html = read("404.html");
    const main = /<main [^>]*>(.*?)<\/main>/s.exec(html)?.[1] ?? "";
    for (const [path, label] of [
      ["/", "home page"],
      ["/guide/", "guide"],
      ["/guide/cli/", "CLI reference"],
    ]) {
      expect(main).toContain(`<a href="${BASE}${path}">${label}</a>`);
    }
  });

  test("shows this site's source on the Showcase, and how to add a site", () => {
    const main =
      /<main [^>]*>(.*?)<\/main>/s.exec(read("showcase/index.html"))?.[1] ?? "";
    const links = [...main.matchAll(/<a [^>]*href="([^"]*)"/g)].map(
      ([, href]) => href ?? "",
    );
    expect(links).toContain(`${REPOSITORY}/blob/main/docs/src/Site.elm`);
    expect(links).toContain(`${REPOSITORY}/issues/new`);
    // Every other link stays on this site or in the repository, or is one of
    // the sites listed.
    const listed = ["https://ianr.dev/blog/"];
    expect(
      links.filter(
        (href) =>
          !href.startsWith("#") &&
          !href.startsWith(BASE) &&
          !href.startsWith(REPOSITORY),
      ),
    ).toEqual(listed);
  });

  test(
    "keeps docs.json, which the API reference links, up to date",
    () => {
      const fresh = join(site.root, "docs.json");
      const elm = Bun.spawnSync(["elm", "make", `--docs=${fresh}`], {
        cwd: REPO,
        stdout: "ignore",
        stderr: "pipe",
      });
      expect(elm.stderr.toString()).toBe("");
      expect(elm.exitCode).toBe(0);
      // Regenerate it with `elm make --docs=docs.json` at the root.
      expect(JSON.parse(readFileSync(join(REPO, "docs.json"), "utf8"))).toEqual(
        JSON.parse(readFileSync(fresh, "utf8")),
      );
    },
    SLOW,
  );

  test("shows the screenshots on the landing page", () => {
    const html = read("index.html");
    for (const scheme of ["light", "dark"]) {
      const image = new RegExp(
        `<img [^>]*src="${BASE}/images/home-${scheme}\\.png"[^>]*>`,
      ).exec(html)?.[0];
      expect(image).toMatch(/ alt="[^"]+"/);
      expect(image).toContain(`class="screenshot-${scheme}"`);
    }
    // Each scheme's stylesheet hides the other scheme's screenshot.
    const darkRules = [
      ...read("style.css").matchAll(
        /@media \(prefers-color-scheme: dark\) \{(.*?)\n\}/gs,
      ),
    ].map((match) => match[1]);
    expect(
      darkRules.some((rules) => rules?.includes(".screenshot-light")),
    ).toBe(true);
  });

  test("describes each guide page", () => {
    const index = read("guide/index.html");
    for (const [slug] of GUIDE) {
      const source = readFileSync(
        join(REPO, "docs/content/guide", `${slug}.md`),
        "utf8",
      );
      const description = /^description: (.+)$/m.exec(source)?.[1] ?? "";
      expect(description).not.toBe("");
      const escaped = escapeHtml(description);
      expect(index).toContain(escaped);
      const html = read(`guide/${slug}/index.html`);
      expect(html).toContain(`<meta name="description" content="${escaped}">`);
      expect(html).toContain(
        `<meta property="og:description" content="${escaped}">`,
      );
    }
  });

  test("the landing page links to the guide", () => {
    expect(read("index.html")).toMatch(
      new RegExp(`<a href="${BASE}/guide/"[^>]*>Read the guide</a>`),
    );
  });
});
