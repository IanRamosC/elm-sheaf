import { expect, test } from "bun:test";
import { join } from "node:path";

const SLOW = 60_000;
const BENCH = join(import.meta.dir, "../../scripts/bench.ts");

test(
  "bench builds a synthetic site and reports the first, clean and warm timings",
  async () => {
    const child = Bun.spawn(
      [process.execPath, BENCH, "--posts", "5", "--runs", "1"],
      {
        stdout: "pipe",
        stderr: "pipe",
        env: { ...process.env, NO_COLOR: "1" },
      },
    );
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect(stderr).toBe("");
    expect(exitCode).toBe(0);
    expect(stdout).toMatch(/^First build: +\d+ ms$/m);
    expect(stdout).toMatch(/^Clean build: +\d+ ms$/m);
    expect(stdout).toMatch(/^Warm median \(1 run\): +\d+ ms$/m);
    // The warm build reuses the clean one's compiled Elm.
    for (const step of [
      "Read content",
      "Compile Elm \\(cached\\)",
      "Render",
      "Write dist/",
    ]) {
      expect(stdout).toMatch(new RegExp(`^${step} +\\d+ ms$`, "m"));
    }
  },
  SLOW,
);
