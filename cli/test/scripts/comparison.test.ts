import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPTS = join(import.meta.dir, "../../scripts/bench");
const HEADER =
  "tool\tsize\trun\treal_s\tload1_before\tload1_after\twaited_s\tstarted";

const scratchDirectories: string[] = [];

afterEach(() => {
  for (const directory of scratchDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function scratchDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "sheaf-comparison-"));
  scratchDirectories.push(directory);
  return directory;
}

async function run(command: string[], cwd: string, env: object = {}) {
  const child = Bun.spawn(command, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, ...env },
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

describe.skipIf(process.platform === "win32")("run-comparison.sh", () => {
  test("leaves out the builds that fail or print no time, and exits with 1", async () => {
    const harness = scratchDirectory();
    const tools = {
      fast: 'printf "real\\t0m0.250s\\n"',
      broken: 'echo "Error: no such size" >&2; exit 1',
      silent: 'echo "built, but untimed"',
    };
    for (const [tool, body] of Object.entries(tools)) {
      writeFileSync(join(harness, `bench-${tool}.sh`), `${body}\n`);
    }

    const { stderr, exitCode } = await run(
      [join(SCRIPTS, "run-comparison.sh"), "out"],
      harness,
      {
        TOOLS: "fast broken silent",
        SIZES: "250",
        RUNS: "1",
        QUIET_UNTIL: "0",
      },
    );

    expect(exitCode).toBe(1);
    expect(stderr).toContain(
      "broken 250 #1: skipped, the build failed with status 1",
    );
    expect(stderr).toContain(
      "silent 250 #1: skipped, the build printed no time",
    );
    const rows = readFileSync(join(harness, "out/results.tsv"), "utf8")
      .trim()
      .split("\n")
      .map((line) => line.split("\t").slice(0, 4).join(" "));
    expect(rows).toEqual([
      "tool size run real_s",
      "fast 250 warmup 0.25",
      "fast 250 1 0.25",
    ]);
  });
});

describe("compare-table.ts", () => {
  function results(lines: string[]): string {
    const directory = scratchDirectory();
    const path = join(directory, "results.tsv");
    writeFileSync(path, `${[HEADER, ...lines].join("\n")}\n`);
    return path;
  }

  test("prints the medians and every run, labelling Sheaf's cold builds", async () => {
    const path = results([
      "sheaf-first\t250\twarmup\t9.00\t1\t1\t0\t-",
      "sheaf-first\t250\t1\t1.30\t1\t1\t0\t-",
      "sheaf-first\t250\t2\t1.10\t1\t1\t0\t-",
      "sheaf-first\t250\t3\t1.20\t1\t1\t0\t-",
      "sheaf-clean\t250\t1\t0.40\t1\t1\t0\t-",
      "hugo\t250\t1\t0.09\t1\t1\t0\t-",
    ]);

    const { stdout, exitCode } = await run(
      [process.execPath, join(SCRIPTS, "compare-table.ts"), path],
      SCRIPTS,
    );

    expect(exitCode).toBe(0);
    expect(stdout).toBe(
      [
        "| Files | Sheaf, first build | Sheaf, clean build | Hugo |",
        "| ---: | ---: | ---: | ---: |",
        "| 250 | 1.20 | 0.40 | 0.09 |",
        "",
        "| Files | Tool | Every run (seconds) |",
        "| ---: | --- | --- |",
        "| 250 | Sheaf, first build | 1.30, 1.10, 1.20 |",
        "| 250 | Sheaf, clean build | 0.40 |",
        "| 250 | Hugo | 0.09 |",
        "",
      ].join("\n"),
    );
  });

  test("refuses a timed run without a time", async () => {
    const path = results([
      "hugo\t250\t1\t0.09\t1\t1\t0\t-",
      "hugo\t250\t2\t\t1\t1\t0\t-",
    ]);

    const { stdout, stderr, exitCode } = await run(
      [process.execPath, join(SCRIPTS, "compare-table.ts"), path],
      SCRIPTS,
    );

    expect(exitCode).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain(`${path}:3: "" isn't a time in seconds`);
  });
});
