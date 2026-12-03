import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

const WORKFLOWS = join(import.meta.dir, "../../.github/workflows");

type Step = {
  uses?: string;
  run?: string;
  "working-directory"?: string;
};

type Workflow = {
  on?: Record<string, unknown>;
  permissions?: Record<string, string>;
  jobs?: Record<
    string,
    {
      "runs-on"?: string;
      defaults?: { run?: { shell?: string } };
      steps?: Step[];
    }
  >;
};

function readWorkflow(name: string): Workflow {
  return parse(readFileSync(join(WORKFLOWS, name), "utf8"));
}

/** The pinned action lines (`uses:` values) for one action. */
function usesOf(workflow: Workflow, action: string): string[] {
  return Object.values(workflow.jobs ?? {}).flatMap((job) =>
    (job.steps ?? []).flatMap(({ uses }) =>
      uses?.startsWith(`${action}@`) ? [uses] : [],
    ),
  );
}

describe("the benchmark workflow", () => {
  const workflow = readWorkflow("bench.yml");
  const jobs = Object.values(workflow.jobs ?? {});
  const steps = jobs[0]?.steps ?? [];
  const runs = steps.map(({ run }) => run ?? "");

  test("runs only when started by hand, with read-only access", () => {
    expect(Object.keys(workflow.on ?? {})).toEqual(["workflow_dispatch"]);
    expect(workflow.permissions).toEqual({ contents: "read" });
  });

  test("has one job, on ubuntu-latest, running bash with pipefail", () => {
    expect(jobs.length).toBe(1);
    expect(jobs[0]?.["runs-on"]).toBe("ubuntu-latest");
    expect(jobs[0]?.defaults?.run?.shell).toBe("bash");
  });

  test("sets up Bun, Node and Elm as the CI workflow does", () => {
    const ci = readWorkflow("ci.yml");
    for (const action of ["oven-sh/setup-bun", "actions/setup-node"]) {
      const expected = new Set(usesOf(ci, action));
      expect(expected.size).toBe(1);
      expect(new Set(usesOf(workflow, action))).toEqual(expected);
    }
    expect(runs).toContain("npm install --global elm@0.19.3-0");
    expect(runs).toContain("bun install --frozen-lockfile --cwd cli");
  });

  test("runs Elm once before benchmarking, to fetch the package registry", () => {
    const warm = runs.indexOf("elm make --docs=/tmp/docs.json");
    const first = runs.findIndex((run) => run.includes("scripts/bench.ts"));
    expect(warm).toBeGreaterThanOrEqual(0);
    expect(steps[warm]?.["working-directory"]).toBeUndefined();
    expect(warm).toBeLessThan(first);
  });

  test("benchmarks 500 and 4000 posts as the Performance page does", () => {
    for (const posts of [500, 4000]) {
      const step = steps.find(({ run }) =>
        run?.includes(
          `bun scripts/bench.ts --posts ${posts} --runs 5 --published`,
        ),
      );
      expect(step?.["working-directory"]).toBe("cli");
      expect(step?.run).toContain("| tee ");
      expect(step?.run).toContain("$GITHUB_STEP_SUMMARY");
      expect(step?.run).toContain("```text");
    }
  });
});
