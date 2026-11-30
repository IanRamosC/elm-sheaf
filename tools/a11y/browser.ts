/**
 * What the accessibility audit and the search check share: Chrome, a local
 * server for a built site, the colour schemes, and running axe on a page.
 */
import { join } from "node:path";
import type { AxeResults, Result } from "axe-core";
import puppeteer, { type Browser, type Page } from "puppeteer-core";

const TAGS = ["wcag2a", "wcag21a", "wcag2aa", "wcag21aa"];

export const SCHEMES = ["light", "dark"] as const;

export type Scheme = (typeof SCHEMES)[number];

export type Violation = { path: string; scheme: Scheme; result: Result };

const DEFAULT_CHROME: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  linux: "/usr/bin/google-chrome",
};

/** A failure to report as a message, without a stack trace. */
export class Failure extends Error {}

function chromePath(): string {
  const path = process.env.CHROME ?? DEFAULT_CHROME[process.platform];
  if (path === undefined) {
    throw new Failure(
      `No default Chrome location on ${process.platform}; set CHROME`,
    );
  }
  return path;
}

/** Headless Chrome, from its usual place or from `CHROME`. */
export function launchChrome(): Promise<Browser> {
  return puppeteer.launch({ executablePath: chromePath(), headless: true });
}

/** Checks that `base` starts and ends with a slash, and returns it. */
export function checkBase(base: string): string {
  if (!base.startsWith("/") || !base.endsWith("/")) {
    throw new Failure(`--base must start and end with /, not ${base}`);
  }
  return base;
}

/** Serves the folder under `base`, and nothing outside it. */
export function serve(
  dist: string,
  base: string,
): ReturnType<typeof Bun.serve> {
  return Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (!pathname.startsWith(base)) {
        return new Response("Not found", { status: 404 });
      }
      const inside = pathname.slice(base.length - 1);
      const path = inside.endsWith("/") ? `${inside}index.html` : inside;
      const file = Bun.file(join(dist, decodeURIComponent(path)));
      return (await file.exists())
        ? new Response(file)
        : new Response("Not found", { status: 404 });
    },
  });
}

/** Opens the page in the colour scheme, once it has loaded. */
export async function open(
  page: Page,
  url: string,
  scheme: Scheme,
): Promise<void> {
  await page.emulateMediaFeatures([
    { name: "prefers-color-scheme", value: scheme },
  ]);
  const response = await page.goto(url, { waitUntil: "load" });
  if (response === null || !response.ok()) {
    throw new Failure(`${url} answered ${response?.status() ?? "nothing"}`);
  }
}

/** axe-core's script, to add to each page it runs on. */
export function axeSource(): Promise<string> {
  return Bun.file(
    Bun.resolveSync("axe-core/axe.min.js", import.meta.dir),
  ).text();
}

/** Runs axe on the page as it is now. */
export async function runAxe(page: Page, source: string): Promise<Result[]> {
  await page.addScriptTag({ content: source });
  const results = await page.evaluate(
    (tags) =>
      (
        window as unknown as {
          axe: { run: (options: object) => Promise<AxeResults> };
        }
      ).axe.run({ runOnly: { type: "tag", values: tags } }),
    TAGS,
  );
  return results.violations;
}

export function report(violations: Violation[]): string {
  return violations
    .map(({ path, scheme, result }) => {
      const nodes = result.nodes
        .map((node) =>
          `    ${node.target.join(" ")}\n      ${node.failureSummary ?? ""}`.trimEnd(),
        )
        .join("\n");
      return `${path} (${scheme}): ${result.id}, ${result.help}\n  ${result.helpUrl}\n${nodes}`;
    })
    .join("\n\n");
}

/** Runs `main`, setting the exit code, and prints a `Failure`'s message. */
export async function run(main: () => Promise<number>): Promise<void> {
  try {
    process.exitCode = await main();
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
