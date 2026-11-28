/**
 * Times the build of a synthetic blog with this checkout's CLI.
 *
 *     bun scripts/bench.ts [--posts N] [--runs R] [--keep]
 *
 * Creates a starter site in a temporary folder, adds N posts (default 100),
 * runs one cold build, then R warm builds (default 5) with `--timings`, and
 * prints the cold total, the warm median and the median of each step. `--keep`
 * leaves the site in place and prints where.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const REPO = resolve(import.meta.dir, "../..");
const ENTRY = join(REPO, "cli/src/index.ts");

type Step = { name: string; ms: number };

const { values } = parseArgs({
  options: {
    posts: { type: "string", default: "100" },
    runs: { type: "string", default: "5" },
    keep: { type: "boolean" },
  },
});
const posts = positiveInteger(values.posts, "--posts");
const runs = positiveInteger(values.runs, "--runs");

const work = mkdtempSync(join(tmpdir(), "sheaf-bench-"));
const site = join(work, "site");
try {
  await sheaf(["init", site, "--local", REPO], work);
  writePosts(site, posts);
  const cold = await timedBuild(site);
  const warm = [];
  for (let run = 0; run < runs; run++) warm.push(await timedBuild(site));
  report(cold, warm);
  if (values.keep) console.log(`\nSite kept in ${site}`);
} finally {
  if (!values.keep) rmSync(work, { recursive: true, force: true });
}

function positiveInteger(text: string | undefined, flag: string): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) {
    console.error(`${flag} needs a positive whole number.`);
    process.exit(2);
  }
  return value;
}

async function sheaf(args: string[], cwd: string): Promise<string> {
  const child = Bun.spawn([process.execPath, ENTRY, ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, NO_COLOR: "1" },
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`sheaf ${args.join(" ")} failed:\n${stdout}${stderr}`);
  }
  return stdout;
}

/** Runs `sheaf build --timings` and reads the steps back from its output. */
async function timedBuild(cwd: string): Promise<Step[]> {
  const stdout = await sheaf(["build", "--timings"], cwd);
  return stdout.split("\n").flatMap((line) => {
    const match = /^(.+?) +(\d+) ms$/.exec(line);
    return match?.[1] && match[2]
      ? [{ name: match[1], ms: Number(match[2]) }]
      : [];
  });
}

function writePosts(root: string, count: number): void {
  const folder = join(root, "content/posts");
  mkdirSync(folder, { recursive: true });
  for (let n = 1; n <= count; n++) {
    const day = String((n % 28) + 1).padStart(2, "0");
    const month = String((n % 12) + 1).padStart(2, "0");
    writeFileSync(
      join(folder, `post-${n}.md`),
      `---
title: Post ${n}
date: 2024-${month}-${day}
tags: [tag-${n % 10}, tag-${(n % 7) + 10}]
---

This is the first paragraph of post ${n}. It has some words in it so that excerpts and word counts have something to count.

::more

A second paragraph follows, with *emphasis*, **strong text** and a [link](https://example.com/${n}).

## A heading for post ${n}

\`\`\`elm
greet : String -> String
greet name =
    "Hello, " ++ name ++ "! This is post ${n}."
\`\`\`

- The first item
- The second item
- The third item of post ${n}

A last paragraph closes post ${n}.
`,
    );
  }
}

function median(numbers: number[]): number {
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

function report(cold: Step[], warm: Step[][]): void {
  const total = (steps: Step[]) =>
    steps.find(({ name }) => name === "Total")?.ms ?? 0;
  const rows: [string, number][] = [
    ["Cold build:", total(cold)],
    [
      `Warm median (${warm.length} ${warm.length === 1 ? "run" : "runs"}):`,
      median(warm.map(total)),
    ],
  ];
  // From the warm runs, whose step names can differ from the cold one's, such
  // as `Compile Elm (cached)`.
  const names = [...new Set(warm.flat().map(({ name }) => name))].filter(
    (name) => name !== "Total",
  );
  const steps: [string, number][] = names.map((name) => [
    name,
    median(warm.map((run) => run.find((step) => step.name === name)?.ms ?? 0)),
  ]);
  const width = Math.max(...[...rows, ...steps].map(([label]) => label.length));
  const line = ([label, ms]: [string, number]) =>
    `${label.padEnd(width)}  ${String(ms).padStart(6)} ms`;
  console.log(rows.map(line).join("\n"));
  console.log("\nWarm median by step:");
  console.log(steps.map(line).join("\n"));
}
