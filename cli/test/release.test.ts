import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

const WORKFLOW = join(import.meta.dir, "../../.github/workflows/release.yml");

type Step = {
  name?: string;
  if?: string;
  env?: Record<string, string>;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  "working-directory"?: string;
};

type Job = {
  uses?: string;
  with?: Record<string, unknown>;
  if?: string;
  outputs?: Record<string, string>;
  "runs-on"?: string;
  needs?: string | string[];
  permissions?: Record<string, string>;
  defaults?: { run?: { "working-directory"?: string } };
  steps?: Step[];
};

type Workflow = {
  on?: {
    push?: { tags?: string[]; branches?: string[] };
    workflow_dispatch?: unknown;
  };
  jobs?: Record<string, Job>;
};

function readWorkflow(): Workflow {
  return existsSync(WORKFLOW) ? parse(readFileSync(WORKFLOW, "utf8")) : {};
}

function needsOf(job: Job | undefined): string[] {
  const needs = job?.needs ?? [];
  return typeof needs === "string" ? [needs] : needs;
}

function stepsOf(job: Job | undefined): Step[] {
  return job?.steps ?? [];
}

/** The folder a step runs in: its own `working-directory`, or the job's default. */
function folderOf(job: Job | undefined, step: Step): string | undefined {
  return step["working-directory"] ?? job?.defaults?.run?.["working-directory"];
}

describe("the release workflow", () => {
  const workflow = readWorkflow();
  const jobs = workflow.jobs ?? {};

  test("runs on version tags, and on no branch", () => {
    expect(workflow.on?.push?.tags).toEqual(["v*"]);
    expect(workflow.on?.push?.branches).toBeUndefined();
  });

  describe("a rehearsal, run by hand without a tag", () => {
    const onTagsOnly = "startsWith(github.ref, 'refs/tags/')";

    test("can be started from the Actions tab", () => {
      expect(Object.keys(workflow.on ?? {})).toContain("workflow_dispatch");
    });

    test.each(["tag-check", "npm", "release", "packages", "docs"])(
      "skips %s, which needs a tag",
      (name) => {
        expect(jobs[name]?.if).toBe(onTagsOnly);
      },
    );

    test("still builds the binaries once tag-check is skipped, but never after it fails on a tag", () => {
      const condition = jobs.binaries?.if ?? "";
      expect(condition).toContain("!cancelled()");
      expect(condition).toContain("needs.ci.result == 'success'");
      expect(condition).toContain("needs.tag-check.result == 'success'");
      expect(condition).toContain("needs.tag-check.result == 'skipped'");
      expect(condition).toContain(`!${onTagsOnly}`);
    });

    test("still runs the Intel binary, whose need binaries waited on the skipped tag-check", () => {
      expect(jobs["intel-binary"]?.if).toContain(
        "needs.binaries.result == 'success'",
      );
    });

    test("prints the Homebrew formula and the Scoop manifest, without pushing them", () => {
      const print = stepsOf(jobs.binaries).find(({ run }) =>
        run?.includes("bun scripts/package-manifests.ts"),
      );
      expect(print?.if).toContain(`!${onTagsOnly}`);
      expect(print?.run).toContain("$RUNNER_TEMP/packages");
      expect(print?.run).toContain("cat ");
      expect(print?.run).toContain("sheaf.rb");
      expect(print?.run).toContain("sheaf.json");
      expect(print?.run).not.toContain("git push");
    });

    test("checks the Intel binary's version against cli/package.json", () => {
      const version = stepsOf(jobs.binaries).find(({ run }) =>
        run?.includes("cli/package.json"),
      );
      expect(version?.run).toContain("GITHUB_OUTPUT");
      expect(jobs.binaries?.outputs?.version).toContain("steps.");
      const run = stepsOf(jobs["intel-binary"]).find(({ run }) =>
        run?.includes("--version"),
      );
      expect(run?.env?.PACKAGE_VERSION).toContain(
        "needs.binaries.outputs.version",
      );
      expect(run?.run).toContain("refs/tags/");
      expect(run?.run).toContain("$PACKAGE_VERSION");
    });
  });

  test("runs the CI workflow", () => {
    expect(jobs.ci?.uses).toBe("./.github/workflows/ci.yml");
  });

  test("checks that the tag matches the CLI's version", () => {
    const runs = stepsOf(jobs["tag-check"]).map(({ run }) => run ?? "");
    expect(runs.some((run) => run.includes("cli/package.json"))).toBe(true);
    expect(runs.some((run) => run.includes("GITHUB_REF_NAME"))).toBe(true);
  });

  test("runs its jobs in order: ci and tag-check, binaries, intel-binary, npm, release, then packages and docs", () => {
    expect(Object.keys(jobs).sort()).toEqual(
      [
        "binaries",
        "ci",
        "docs",
        "intel-binary",
        "npm",
        "packages",
        "release",
        "tag-check",
      ].sort(),
    );
    expect(needsOf(jobs.ci)).toEqual([]);
    expect(needsOf(jobs["tag-check"])).toEqual([]);
    expect(needsOf(jobs.binaries).sort()).toEqual(["ci", "tag-check"]);
    expect(needsOf(jobs["intel-binary"])).toEqual(["binaries"]);
    expect(needsOf(jobs.npm)).toEqual(["intel-binary"]);
    expect(needsOf(jobs.release)).toEqual(["npm"]);
    expect(needsOf(jobs.packages)).toEqual(["release"]);
    expect(needsOf(jobs.docs)).toEqual(["release"]);
  });

  test("publishes the website from the tag, with the docs workflow", () => {
    expect(jobs.docs?.uses).toBe("./.github/workflows/docs.yml");
    expect(jobs.docs?.with?.ref).toContain("github.ref_name");
  });

  describe("the binaries job", () => {
    const binaries = jobs.binaries;
    const steps = stepsOf(binaries);
    const indexOf = (found: (step: Step) => boolean) => steps.findIndex(found);
    const build = indexOf(
      ({ run }) => !!run?.includes("bun run build-binaries"),
    );
    const sign = indexOf(
      ({ run }) => !!run?.includes("codesign --force --sign -"),
    );
    const checksums = indexOf(({ run }) => !!run?.includes("SHA256SUMS"));

    test("builds the binaries", () => {
      expect(build).toBeGreaterThanOrEqual(0);
    });

    test("signs both macOS binaries ad hoc and verifies them, after the build", () => {
      const run = steps[sign]?.run ?? "";
      expect(sign).toBeGreaterThan(build);
      for (const binary of ["sheaf-darwin-x64", "sheaf-darwin-arm64"]) {
        expect(run).toMatch(
          new RegExp(`codesign --force --sign - [^\\n]*out/${binary}`),
        );
        expect(run).toMatch(
          new RegExp(`codesign --verify --strict [^\\n]*out/${binary}`),
        );
      }
    });

    test("writes the checksums of every file in cli/out/, after signing", () => {
      const step = steps[checksums];
      expect(checksums).toBeGreaterThan(sign);
      expect(step && folderOf(binaries, step)).toBe("cli/out");
      expect(step?.run).toMatch(
        /\b(shasum --algorithm 256|shasum -a 256|sha256sum) -- \*/,
      );
    });
  });

  test("runs the Intel macOS binary on an Intel Mac", () => {
    const intel = jobs["intel-binary"];
    expect(intel?.["runs-on"]).toBe("macos-15-intel");
    const steps = stepsOf(intel);
    expect(
      steps.some(({ uses }) => uses?.startsWith("actions/download-artifact@")),
    ).toBe(true);
    expect(
      steps.some(({ run }) => run?.includes("./sheaf-darwin-x64 --version")),
    ).toBe(true);
  });

  test("publishes to npm from cli/ with provenance, through OIDC", () => {
    const npm = jobs.npm;
    expect(npm?.permissions?.["id-token"]).toBe("write");
    const publish = stepsOf(npm).find(({ run }) =>
      run?.includes("npm publish"),
    );
    expect(publish?.run).toContain("npm publish --provenance --access public");
    expect(publish && folderOf(npm, publish)).toBe("cli");
    expect(JSON.stringify(npm)).not.toContain("NODE_AUTH_TOKEN");
  });

  test("publishes with an npm that supports trusted publishing", () => {
    const setupNode = stepsOf(jobs.npm).find(({ uses }) =>
      uses?.startsWith("actions/setup-node@"),
    );
    const nodeVersion = String(setupNode?.with?.["node-version"] ?? "");
    const upgradesNpm = stepsOf(jobs.npm).some(({ run }) =>
      run?.includes("npm@^11.5.1"),
    );
    expect(nodeVersion === "24" || upgradesNpm).toBe(true);
  });

  test("skips a version npm already has", () => {
    const publish = stepsOf(jobs.npm).find(({ run }) =>
      run?.includes("npm publish"),
    );
    expect(publish?.run).toContain("npm view");
  });

  test("attaches every file in cli/out/ to the GitHub release", () => {
    const release = jobs.release;
    expect(release?.permissions?.contents).toBe("write");
    const runs = stepsOf(release).map(({ run }) => run ?? "");
    expect(
      runs.some((run) => run.includes("gh release") && run.includes("out/*")),
    ).toBe(true);
  });

  describe("the packages job", () => {
    const packages = jobs.packages;
    const steps = stepsOf(packages);
    const push = steps.find(({ env }) => env?.PACKAGES_TOKEN !== undefined);
    const run = push?.run ?? "";

    test("only reads this repository: the token is what writes to the tap and the bucket", () => {
      expect(packages?.permissions).toEqual({ contents: "read" });
    });

    test("writes the formula and the manifest with the script, from cli/", () => {
      const write = steps.find(({ run }) =>
        run?.includes("bun scripts/package-manifests.ts"),
      );
      expect(write && folderOf(packages, write)).toBe("cli");
      expect(write?.run).toContain("out/SHA256SUMS");
    });

    test("passes the token through the environment, never in a script", () => {
      expect(push?.env?.PACKAGES_TOKEN).toContain("secrets.PACKAGES_TOKEN");
      for (const step of steps) {
        expect(step.run ?? "").not.toContain("secrets.");
      }
    });

    test("fails with a message naming the secret when it is missing", () => {
      expect(run).toMatch(/::error::.*PACKAGES_TOKEN/);
      expect(run).toContain("exit 1");
    });

    test("pushes to the tap and the bucket, creating their folders", () => {
      expect(run).toContain("IanRamosC/homebrew-tap");
      expect(run).toContain("Formula/sheaf.rb");
      expect(run).toContain("IanRamosC/scoop-bucket");
      expect(run).toContain("bucket/sheaf.json");
      expect(run.indexOf("mkdir -p")).toBeGreaterThanOrEqual(0);
      expect(run.indexOf("mkdir -p")).toBeLessThan(run.indexOf("cp "));
    });

    test("commits only when something changed, so a re-run pushes nothing", () => {
      expect(run).toContain("git status --porcelain");
      expect(run.indexOf("git status --porcelain")).toBeLessThan(
        run.indexOf("commit --message"),
      );
    });
  });

  test("grants each job only what it needs", () => {
    const writers = Object.entries(jobs).flatMap(([name, job]) =>
      Object.entries(job.permissions ?? {})
        .filter(([, access]) => access === "write")
        .map(([scope]) => `${name}: ${scope}`),
    );
    expect(writers.sort()).toEqual([
      "docs: id-token",
      "docs: pages",
      "npm: id-token",
      "release: contents",
    ]);
  });
});
