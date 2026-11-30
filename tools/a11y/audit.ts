/**
 * Runs axe on every page of a built site, once in the light colour scheme and
 * once in the dark one, and exits with 1 when it finds a violation.
 *
 *     bun audit.ts [--base /path/] [--width 375] <dist folder>
 *
 * The pages are the ones `sitemap.xml` lists, plus the 404 page. The folder is
 * served on a free local port, whatever host the sitemap names: at the root,
 * or under `--base` for a site built to live under a path, such as a GitHub
 * Pages project site. The window is 1280 pixels wide unless `--width` says
 * otherwise. Chrome is looked for in its usual place on macOS and Linux; set
 * `CHROME` to the path of its executable to use another.
 */
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Browser, Page } from "puppeteer-core";
import {
  axeSource,
  checkBase,
  Failure,
  launchChrome,
  open,
  report,
  run,
  runAxe,
  SCHEMES,
  serve,
  type Violation,
} from "./browser";

const USAGE = "Usage: bun audit.ts [--base /path/] [--width 375] <dist folder>";
const DEFAULT_WIDTH = 1280;
const HEIGHT = 800;

type Options = { dist: string; base: string; width: number };

function readArgs(args: string[]) {
  try {
    return parseArgs({
      args,
      options: { base: { type: "string" }, width: { type: "string" } },
      allowPositionals: true,
    });
  } catch (error) {
    throw new Failure(`${(error as Error).message}\n${USAGE}`);
  }
}

function parseOptions(args: string[]): Options {
  const { values, positionals } = readArgs(args);
  const [folder] = positionals;
  if (folder === undefined || positionals.length > 1) {
    throw new Failure(USAGE);
  }
  const base = checkBase(values.base ?? "/");
  const width =
    values.width === undefined ? DEFAULT_WIDTH : Number(values.width);
  if (!Number.isInteger(width) || width <= 0) {
    throw new Failure(
      `--width must be a whole number of pixels, not ${values.width}`,
    );
  }
  return { dist: resolve(folder), base, width };
}

/** The path of every `<loc>` in the sitemap, then the 404 page's. */
async function pagePaths(dist: string, base: string): Promise<string[]> {
  const sitemap = await Bun.file(join(dist, "sitemap.xml")).text();
  const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    ([, loc = ""]) => new URL(loc).pathname,
  );
  if (paths.length === 0) {
    throw new Failure("sitemap.xml lists no pages");
  }
  return [...paths, `${base}404.html`];
}

function bodyBackground(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

/**
 * Fails when both schemes give the home page the same background, which
 * would mean the emulation did nothing and light was audited twice.
 */
async function checkEmulation(page: Page, home: string): Promise<void> {
  await open(page, home, "light");
  const light = await bodyBackground(page);
  await open(page, home, "dark");
  const dark = await bodyBackground(page);
  if (light === dark) {
    throw new Failure(
      `The home page's background is ${light} in both colour schemes, so the dark scheme isn't being emulated`,
    );
  }
}

async function main(): Promise<number> {
  const { dist, base, width } = parseOptions(process.argv.slice(2));
  const axe = await axeSource();
  const paths = await pagePaths(dist, base);

  const server = serve(dist, base);
  let browser: Browser | undefined;
  try {
    browser = await launchChrome();
    const page = await browser.newPage();
    await page.setViewport({ width, height: HEIGHT });
    await checkEmulation(page, new URL(base, server.url).href);

    const violations: Violation[] = [];
    for (const path of paths) {
      for (const scheme of SCHEMES) {
        await open(page, new URL(path, server.url).href, scheme);
        for (const result of await runAxe(page, axe)) {
          violations.push({ path, scheme, result });
        }
      }
    }

    const audited = `${paths.length} pages in ${SCHEMES.length} colour schemes, ${width} pixels wide`;
    if (violations.length > 0) {
      console.error(report(violations));
      console.error(`\n${violations.length} violations across ${audited}`);
      return 1;
    }
    console.log(`No violations across ${audited}`);
    return 0;
  } finally {
    await browser?.close();
    server.stop(true);
  }
}

await run(main);
