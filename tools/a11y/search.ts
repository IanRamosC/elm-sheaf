/**
 * Searches a built site's search page with Pagefind's UI, in the light colour
 * scheme and in the dark one, checks that a result links the expected page,
 * and runs axe with the results showing. Exits with 1 when the page isn't
 * found or axe finds a violation.
 *
 *     bun search.ts [--base /path/] --query <words> --expect <path> <dist folder>
 *
 * The site must have been indexed with `pagefind --site <dist folder>`, and
 * its search page must live at `search/` under the base path. `--expect` is
 * the path a result should link, base path included, such as
 * `/elm-sheaf/guide/content/`. The folder is served as `audit.ts` serves it,
 * so a bundle path that forgets the base path finds nothing.
 */
import { resolve } from "node:path";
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

const USAGE =
  "Usage: bun search.ts [--base /path/] --query <words> --expect <path> <dist folder>";
const WAIT = 15_000;

type Options = { dist: string; base: string; query: string; expected: string };

function parseOptions(args: string[]): Options {
  let parsed: ReturnType<typeof readArgs>;
  try {
    parsed = readArgs(args);
  } catch (error) {
    throw new Failure(`${(error as Error).message}\n${USAGE}`);
  }
  const { values, positionals } = parsed;
  const [folder] = positionals;
  if (
    folder === undefined ||
    positionals.length > 1 ||
    values.query === undefined ||
    values.expect === undefined
  ) {
    throw new Failure(USAGE);
  }
  return {
    dist: resolve(folder),
    base: checkBase(values.base ?? "/"),
    query: values.query,
    expected: values.expect,
  };
}

function readArgs(args: string[]) {
  return parseArgs({
    args,
    options: {
      base: { type: "string" },
      query: { type: "string" },
      expect: { type: "string" },
    },
    allowPositionals: true,
  });
}

/** The paths the results on the page link to so far. */
function resultPaths(page: Page): Promise<string[]> {
  return page.$$eval(".pagefind-ui__result-link", (links) =>
    links.map((link) => new URL((link as HTMLAnchorElement).href).pathname),
  );
}

/**
 * Types the query into the search box and waits for a result linking
 * `expected`. Pagefind shows results one by one as it loads them, so the
 * first one to appear needn't be it. Returns the results' links either way.
 */
async function search(
  page: Page,
  query: string,
  expected: string,
): Promise<string[]> {
  const input = await page.waitForSelector(".pagefind-ui__search-input", {
    timeout: WAIT,
  });
  await input?.type(query);
  try {
    await page.waitForFunction(
      (path) =>
        [...document.querySelectorAll(".pagefind-ui__result-link")].some(
          (link) => new URL((link as HTMLAnchorElement).href).pathname === path,
        ),
      { timeout: WAIT },
      expected,
    );
  } catch {
    // Reported by the caller, with the results that did show.
  }
  return resultPaths(page);
}

async function main(): Promise<number> {
  const { dist, base, query, expected } = parseOptions(process.argv.slice(2));
  const axe = await axeSource();
  const path = `${base}search/`;

  const server = serve(dist, base);
  let browser: Browser | undefined;
  try {
    browser = await launchChrome();
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));

    const violations: Violation[] = [];
    for (const scheme of SCHEMES) {
      errors.length = 0;
      await open(page, new URL(path, server.url).href, scheme);
      let results: string[];
      try {
        results = await search(page, query, expected);
      } catch {
        results = [];
      }
      if (results.length === 0) {
        throw new Failure(
          `Searching ${path} for "${query}" (${scheme}) showed no results${
            errors.length > 0 ? `; the page threw:\n${errors.join("\n")}` : ""
          }`,
        );
      }
      if (!results.includes(expected)) {
        throw new Failure(
          `Searching ${path} for "${query}" (${scheme}) found ${results.join(", ")}, not ${expected}`,
        );
      }
      console.log(
        `Searching for "${query}" (${scheme}) found ${expected} among ${results.length} results`,
      );
      for (const result of await runAxe(page, axe)) {
        violations.push({ path, scheme, result });
      }
    }

    if (violations.length > 0) {
      console.error(report(violations));
      console.error(
        `\n${violations.length} violations on ${path} with results showing`,
      );
      return 1;
    }
    console.log(
      `No violations on ${path} with results showing, in ${SCHEMES.length} colour schemes`,
    );
    return 0;
  } finally {
    await browser?.close();
    server.stop(true);
  }
}

await run(main);
