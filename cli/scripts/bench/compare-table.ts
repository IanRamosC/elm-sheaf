/**
 * Prints the comparison tables of the Performance page from the results.tsv
 * that run-comparison.sh writes.
 *
 *     bun scripts/bench/compare-table.ts <results.tsv>
 *
 * The first table has the median time of each tool at each size, the second
 * every timed run. Warm-up builds are left out of both, and so is the load,
 * which stays in results.tsv. A tool with no runs in the file has no column.
 * A timed run without a time above zero stops it with an error, so that a
 * failed build can't turn into a number on the page.
 */
import { readFileSync } from "node:fs";

const TOOLS = [
  ["sheaf-first", "Sheaf, first build"],
  ["sheaf-clean", "Sheaf, clean build"],
  ["sheaf-warm", "Sheaf, warm"],
  ["eleventy", "Eleventy"],
  ["astro", "Astro"],
  ["hugo", "Hugo"],
] as const;

type Run = { tool: string; size: number; run: number; seconds: number };

const path = process.argv[2];
if (path === undefined) {
  console.error("Usage: bun scripts/bench/compare-table.ts <results.tsv>");
  process.exit(2);
}

const runs = parseResults(readFileSync(path, "utf8"), path);
const tools = TOOLS.filter(([tool]) => runs.some((run) => run.tool === tool));
const sizes = [...new Set(runs.map(({ size }) => size))].sort((a, b) => a - b);
const timesOf = (tool: string, size: number) =>
  runs
    .filter((run) => run.tool === tool && run.size === size)
    .sort((a, b) => a.run - b.run)
    .map(({ seconds }) => seconds);

console.log(row(["Files", ...tools.map(([, label]) => label)]));
console.log(row(["---:", ...tools.map(() => "---:")]));
for (const size of sizes) {
  const medians = tools.map(([tool]) => median(timesOf(tool, size)));
  console.log(row([count(size), ...medians.map(seconds)]));
}

console.log(`\n${row(["Files", "Tool", "Every run (seconds)"])}`);
console.log(row(["---:", "---", "---"]));
for (const size of sizes) {
  for (const [tool, label] of tools) {
    const times = timesOf(tool, size).map(seconds).join(", ");
    console.log(row([count(size), label, times]));
  }
}

/** The timed runs in the file; the warm-up builds have a run that isn't a number. */
function parseResults(text: string, path: string): Run[] {
  const [header = "", ...lines] = text.trim().split("\n");
  const columns = header.split("\t");
  const column = (name: string) => columns.indexOf(name);
  return lines.flatMap((line, index) => {
    const cells = line.split("\t");
    const run = Number(cells[column("run")]);
    if (!Number.isInteger(run)) return [];
    const time = cells[column("real_s")] ?? "";
    const seconds = time === "" ? Number.NaN : Number(time);
    if (!Number.isFinite(seconds) || seconds <= 0) {
      console.error(
        `${path}:${index + 2}: "${time}" isn't a time in seconds; remove the line or run the build again.`,
      );
      process.exit(1);
    }
    return [
      {
        tool: cells[column("tool")] ?? "",
        size: Number(cells[column("size")]),
        run,
        seconds,
      },
    ];
  });
}

function median(numbers: number[]): number {
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? Number.NaN)
    : ((sorted[middle - 1] ?? Number.NaN) + (sorted[middle] ?? Number.NaN)) / 2;
}

function row(cells: string[]): string {
  return `| ${cells.join(" | ")} |`;
}

function count(size: number): string {
  return size.toLocaleString("en-GB");
}

function seconds(value: number): string {
  return value.toFixed(2);
}
