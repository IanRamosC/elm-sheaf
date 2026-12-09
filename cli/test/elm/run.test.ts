import { afterEach, describe, expect, spyOn, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import packageJson from "../../package.json";
import { parseConfig } from "../../src/config/config";
import { listContentFiles } from "../../src/content/files";
import { loadContent, readContentFiles } from "../../src/content/load";
import { slugTable } from "../../src/content/slug";
import { renderDiagnostic } from "../../src/diagnostics/render";
import { compileElm, type Elm, findElm } from "../../src/elm/compile";
import { generateElm } from "../../src/elm/generate";
import { assignValueNames } from "../../src/elm/names";
import type { ElmPackage } from "../../src/elm/package-version";
import {
  encodeRequest,
  type ParsedDocument,
  PROTOCOL_VERSION,
  type Request,
  type Response,
} from "../../src/elm/protocol";
import { runElm } from "../../src/elm/run";
import { writeGenerated } from "../../src/emit/write";
import { checkLinks, LinkTargets } from "../../src/markdown/links";
import { parseMarkdown } from "../../src/markdown/parse";

const FIXTURES = join(import.meta.dir, "../fixtures");

// The first compile of a site can take several seconds, and elm make runs
// again for each fixture.
const COMPILE_TIMEOUT_MS = 60_000;

// Distinct from every other delay, so the test can find the call it is about.
const AFTER_RESPONSE_DELAY_MS = 4321;

const scratchDirectories: string[] = [];

function scratchDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "sheaf-run-"));
  scratchDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of scratchDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const emptyResponse: Response = {
  site: {
    title: "",
    description: "",
    author: { name: "", email: null },
    language: "en",
  },
  pages: [],
  feeds: [],
  sitemap: [],
  diagnostics: [],
};

/** The same response as source for the fake workers, which are JavaScript text. */
const emptyResponseJs = JSON.stringify({
  protocolVersion: PROTOCOL_VERSION,
  ...emptyResponse,
});

const published: ElmPackage = { kind: "published", version: "1.0.0" };

const emptyRequest: Request = {
  protocolVersion: PROTOCOL_VERSION,
  build: {
    origin: "https://example.com",
    basePath: "/",
  },
  slugs: [],
  stylesheets: [],
  scripts: [],
  files: [],
  uncheckedPaths: [],
  collections: [],
  documents: [],
};

function respondingWorker(body: string): string {
  return `(function (scope) {
    ${body}
    scope.Elm = {
      SheafMain: {
        init: function () {
          var subscriber;
          return {
            ports: {
              sheafResponse: { subscribe: function (callback) { subscriber = callback; } },
              sheafRequest: { send: function () { subscriber(${emptyResponseJs}); } },
            },
          };
        },
      },
    };
  })(this);`;
}

/** A worker that answers any request with `response`, written as JavaScript. */
function workerAnswering(response: string): string {
  return `(function (scope) {
    scope.Elm = {
      SheafMain: {
        init: function () {
          var subscriber;
          return {
            ports: {
              sheafResponse: { subscribe: function (callback) { subscriber = callback; } },
              sheafRequest: { send: function () { subscriber(${response}); } },
            },
          };
        },
      },
    };
  })(this);`;
}

function mismatch(protocolVersion: number | undefined, elmPackage: ElmPackage) {
  const response = JSON.stringify({ ...emptyResponse, protocolVersion });
  return runElm(workerAnswering(response), emptyRequest, () => {}, elmPackage);
}

describe("runElm", () => {
  test("collects console output and still responds", async () => {
    const code = `(function (scope) {
      scope.Elm = {
        SheafMain: {
          init: function () {
            console.warn("Compiled in DEV mode.");
            console.log("starting");
            var subscriber;
            return {
              ports: {
                sheafResponse: { subscribe: function (callback) { subscriber = callback; } },
                sheafRequest: { send: function () { subscriber(${emptyResponseJs}); } },
              },
            };
          },
        },
      };
    })(this);`;

    const lines: string[] = [];

    const result = await runElm(
      code,
      emptyRequest,
      (line) => lines.push(line),
      published,
    );

    expect(result).toEqual({ ok: true, value: emptyResponse });
    expect(lines).toEqual(["warn: Compiled in DEV mode.", "starting"]);
  });

  test("schedules nothing for a worker that keeps running after it responded", async () => {
    const code = `(function (scope) {
      scope.Elm = {
        SheafMain: {
          init: function () {
            var subscriber;
            return {
              ports: {
                sheafResponse: { subscribe: function (callback) { subscriber = callback; } },
                sheafRequest: {
                  send: function () {
                    subscriber(${emptyResponseJs});
                    setTimeout(function () {}, ${AFTER_RESPONSE_DELAY_MS});
                  },
                },
              },
            };
          },
        },
      };
    })(this);`;
    const hostSetTimeout = spyOn(globalThis, "setTimeout");

    try {
      await runElm(code, emptyRequest, () => {}, published);

      const delays = hostSetTimeout.mock.calls.map(([, delay]) => delay);
      expect(delays).not.toContain(AFTER_RESPONSE_DELAY_MS);
    } finally {
      hostSetTimeout.mockRestore();
    }
  });

  test("gives the worker the timers Elm's scheduler uses", async () => {
    const code = respondingWorker(
      "setTimeout(function () {}, 0); clearTimeout(0);",
    );

    const result = await runElm(code, emptyRequest, () => {}, published);

    expect(result.ok).toBe(true);
  });

  test("reports an exception thrown while sending as a runtime error", async () => {
    const code = `(function (scope) {
      scope.Elm = {
        SheafMain: {
          init: function () {
            return {
              ports: {
                sheafResponse: { subscribe: function () {} },
                sheafRequest: { send: function () { throw new Error("Debug.todo hit"); } },
              },
            };
          },
        },
      };
    })(this);`;

    const result = await runElm(code, emptyRequest, () => {}, published);

    expect(result).toEqual({
      ok: false,
      error: [
        {
          severity: "error",
          title: "ELM RUNTIME ERROR",
          message: "Debug.todo hit",
          hint: "This is a crash in the site's Elm code or in Sheaf. Run with --drafts to check it isn't specific to one document.",
        },
      ],
    });
  });

  test("reports an exception thrown later, from a timer callback", async () => {
    const code = `(function (scope) {
      scope.Elm = {
        SheafMain: {
          init: function () {
            var subscriber;
            return {
              ports: {
                sheafResponse: { subscribe: function (callback) { subscriber = callback; } },
                sheafRequest: {
                  send: function () {
                    setTimeout(function () { throw new Error("late"); }, 0);
                    setTimeout(function () { subscriber(${emptyResponseJs}); }, 20);
                  },
                },
              },
            };
          },
        },
      };
    })(this);`;

    const result = await runElm(code, emptyRequest, () => {}, published);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error[0]?.title).toBe("ELM RUNTIME ERROR");
    expect(result.error[0]?.message).toBe("late");
  });

  test("does not keep the process alive for timers left pending", async () => {
    const code = `(function (scope) {
      scope.Elm = {
        SheafMain: {
          init: function () {
            var subscriber;
            return {
              ports: {
                sheafResponse: { subscribe: function (callback) { subscriber = callback; } },
                sheafRequest: {
                  send: function () {
                    setTimeout(function () {}, 30000);
                    subscriber(${emptyResponseJs});
                  },
                },
              },
            };
          },
        },
      };
    })(this);`;
    const script = `import { runElm } from ${JSON.stringify(join(import.meta.dir, "../../src/elm/run"))};
      await runElm(${JSON.stringify(code)}, ${JSON.stringify(emptyRequest)}, () => {}, ${JSON.stringify(published)});`;
    const started = Date.now();

    const child = Bun.spawn([process.execPath, "-e", script]);
    const exitCode = await child.exited;

    expect(exitCode).toBe(0);
    // A leftover timer would hold the process open until it fired, 30 s later.
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 40_000);

  test("asks for a newer CLI when the worker speaks a newer protocol", async () => {
    const result = await mismatch(PROTOCOL_VERSION + 1, published);

    if (result.ok) throw new Error("expected a version mismatch");
    const [diagnostic] = result.error;
    expect(result.error.map(({ title }) => title)).toEqual([
      "UNSUPPORTED SHEAF VERSION",
    ]);
    expect(diagnostic?.message).toContain(`elm-sheaf ${packageJson.version}`);
    expect(diagnostic?.hint).toContain("newer elm-sheaf CLI");
    expect(diagnostic?.hint).toContain(
      "https://ianramosc.github.io/elm-sheaf/guide/getting-started/",
    );
  });

  test.each([
    ["an older", PROTOCOL_VERSION - 2],
    ["no", undefined],
  ])(
    "names the Elm package to upgrade when the worker speaks %s protocol",
    async (_, version) => {
      const result = await mismatch(version, published);

      if (result.ok) throw new Error("expected a version mismatch");
      const [diagnostic] = result.error;
      expect(result.error.map(({ title }) => title)).toEqual([
        "UNSUPPORTED SHEAF VERSION",
      ]);
      expect(diagnostic?.message).toContain("ianramosc/elm-sheaf 1.0.0");
      expect(diagnostic?.message).toContain(`elm-sheaf ${packageJson.version}`);
      // `elm install` doesn't upgrade a package elm.json already has.
      expect(diagnostic?.hint).toBe(
        "Raise the version of ianramosc/elm-sheaf in elm.json to the newest 1.x release.",
      );
    },
  );

  test("asks for an update of the clone when the Elm package is a local one", async () => {
    const result = await mismatch(PROTOCOL_VERSION - 1, { kind: "local" });

    if (result.ok) throw new Error("expected a version mismatch");
    const [diagnostic] = result.error;
    expect(diagnostic?.message).toContain(`elm-sheaf ${packageJson.version}`);
    expect(diagnostic?.hint).toContain("Update your clone of elm-sheaf");
    expect(diagnostic?.hint).not.toMatch(/\d+\.\d+\.\d+/);
  });

  test("treats a response that is not in the protocol as a bug", async () => {
    const code = `(function (scope) {
      scope.Elm = {
        SheafMain: {
          init: function () {
            var subscriber;
            return {
              ports: {
                sheafResponse: { subscribe: function (callback) { subscriber = callback; } },
                sheafRequest: { send: function () { subscriber({ ...${emptyResponseJs}, pages: "nope" }); } },
              },
            };
          },
        },
      };
    })(this);`;

    await expect(
      runElm(code, emptyRequest, () => {}, published),
    ).rejects.toThrow("pages must be a list");
  });
});

/** An `elm` that prints `version`: a batch file on Windows, a shell script elsewhere. */
function installFakeElm(directory: string, version: string): string {
  mkdirSync(directory, { recursive: true });
  if (process.platform === "win32") {
    const path = join(directory, "elm.cmd");
    writeFileSync(path, `@echo ${version}\r\n`);
    return path;
  }
  const path = join(directory, "elm");
  writeFileSync(path, `#!/bin/sh\necho ${version}\n`);
  chmodSync(path, 0o755);
  return path;
}

describe("findElm", () => {
  test("prefers the site's own copy over PATH", async () => {
    const siteRoot = scratchDirectory();
    const projectElm = installFakeElm(
      join(siteRoot, "node_modules/.bin"),
      "0.19.3",
    );
    const pathDirectory = join(scratchDirectory(), "bin");
    installFakeElm(pathDirectory, "0.19.3");

    const found = await findElm(siteRoot, { path: pathDirectory });

    expect(found).toEqual({
      ok: true,
      value: { path: projectElm, version: "0.19.3" },
    });
  });

  test("falls back to PATH", async () => {
    const pathDirectory = join(scratchDirectory(), "bin");
    const globalElm = installFakeElm(pathDirectory, "0.19.3");

    const found = await findElm(scratchDirectory(), { path: pathDirectory });

    expect(found).toEqual({
      ok: true,
      value: { path: globalElm, version: "0.19.3" },
    });
  });

  test.skipIf(process.platform !== "win32")(
    "finds npm's elm.cmd, not the shell script beside it (Windows only)",
    async () => {
      const siteRoot = join(scratchDirectory(), "my site");
      const bin = join(siteRoot, "node_modules/.bin");
      const elmCmd = installFakeElm(bin, "0.19.3");
      writeFileSync(join(bin, "elm"), "#!/bin/sh\necho 0.19.1\n");

      const found = await findElm(siteRoot, { path: "" });

      expect(found).toEqual({
        ok: true,
        value: { path: elmCmd, version: "0.19.3" },
      });
    },
  );

  test("reports a missing Elm with how to install it", async () => {
    const found = await findElm(scratchDirectory(), {
      path: scratchDirectory(),
    });

    expect(found).toEqual({
      ok: false,
      error: [
        {
          severity: "error",
          title: "ELM NOT FOUND",
          message:
            "Sheaf compiles templates with Elm, but there is no `elm` in node_modules/.bin or on your PATH.",
          hint: "Install Elm 0.19.3: npm install --save-dev elm@0.19.3-0",
        },
      ],
    });
  });

  test("reports an Elm of another version, naming it and its path", async () => {
    const pathDirectory = join(scratchDirectory(), "bin");
    const oldElm = installFakeElm(pathDirectory, "0.19.1");

    const found = await findElm(scratchDirectory(), { path: pathDirectory });

    expect(found).toEqual({
      ok: false,
      error: [
        {
          severity: "error",
          title: "WRONG ELM VERSION",
          message: `Sheaf needs Elm 0.19.3, but ${oldElm} is version 0.19.1.`,
          hint: "Install Elm 0.19.3: npm install --save-dev elm@0.19.3-0",
        },
      ],
    });
  });
});

/**
 * Loads the site, checks it and writes `.sheaf/gen/`, returning the request
 * the worker will be given. Unlike `build`, it leaves compiling to the test,
 * which compiles without `--optimize`.
 */
async function generateSite(siteRoot: string): Promise<Request> {
  const configText = readFileSync(join(siteRoot, "sheaf.json"), "utf8");
  const config = parseConfig(configText, "sheaf.json");
  if (!config.ok) throw new Error("fixture config must be valid");

  const files = await readContentFiles(siteRoot);
  const loaded = loadContent(
    files,
    config.value,
    new Date("2026-12-01T00:00:00Z"),
    "production",
  );
  if (!loaded.ok) throw new Error("fixture content must load");
  const documents = loaded.value;
  const contentFiles = await listContentFiles(siteRoot);

  const targets = new LinkTargets(documents, contentFiles);
  const parsed: ParsedDocument[] = documents.map((source) => {
    const tree = parseMarkdown(source);
    if (tree.problems.length > 0)
      throw new Error("fixture Markdown must parse");
    const checked = checkLinks(tree.value, source, targets);
    if (checked.problems.length > 0)
      throw new Error("fixture links must resolve");
    return { source, tree: checked.value, recovered: false };
  });

  const names = assignValueNames(documents);
  if (!names.ok) throw new Error("fixture slugs must have valid names");
  const collections = [...new Set(documents.map((d) => d.collection))];
  await writeGenerated(
    siteRoot,
    generateElm(collections, documents, names.value),
  );

  return encodeRequest(
    {
      origin: config.value.siteUrl.origin,
      basePath: config.value.basePath,
    },
    collections,
    parsed,
    slugTable(documents),
    { stylesheets: [], scripts: [] },
    { files: [], uncheckedPaths: [] },
  );
}

async function realElm(siteRoot: string): Promise<Elm> {
  const found = await findElm(siteRoot);
  if (!found.ok) throw new Error("these tests need Elm 0.19.3 on PATH");
  return found.value;
}

describe("a Sheaf site", () => {
  test(
    "compiles without --optimize and renders its pages",
    async () => {
      const siteRoot = join(FIXTURES, "minimal");
      const request = await generateSite(siteRoot);
      const elm = await realElm(siteRoot);

      const compiled = await compileElm(siteRoot, { elm, optimize: false });
      expect(compiled.ok).toBe(true);
      if (!compiled.ok) return;
      const lines: string[] = [];
      const ran = await runElm(
        compiled.value.code,
        request,
        (line) => lines.push(line),
        published,
      );

      expect(ran.ok).toBe(true);
      if (!ran.ok) return;
      expect(ran.value.diagnostics).toEqual([]);
      const page = ran.value.pages.find(
        ({ path }) => path === "posts/hello-world/index.html",
      );
      expect(page?.html).toContain('href="/posts/hello-world/#top"');
      expect(lines.some((line) => line.startsWith("warn:"))).toBe(true);
    },
    COMPILE_TIMEOUT_MS,
  );

  test(
    "turns a compiler error into a diagnostic with the compiler's title",
    async () => {
      const siteRoot = join(FIXTURES, "compile-error");
      await writeGenerated(siteRoot, generateElm([], [], new Map()));
      const elm = await realElm(siteRoot);

      const compiled = await compileElm(siteRoot, { elm, optimize: false });

      expect(compiled.ok).toBe(false);
      if (compiled.ok) return;
      expect(compiled.error).toHaveLength(1);
      const [diagnostic] = compiled.error;
      expect(diagnostic?.title).toBe("TYPE MISMATCH");
      expect(diagnostic?.severity).toBe("error");
      expect(diagnostic?.sourcePath).toBe("src/Site.elm");
      expect(diagnostic?.span).toEqual({
        start: { line: 9, column: 9 },
        end: { line: 18, column: 10 },
      });
      expect(diagnostic?.message).toContain(
        "The 1st argument to `site` is not what I expect:",
      );
      expect(diagnostic?.message).toContain(
        "But `site` needs the 1st argument",
      );
    },
    COMPILE_TIMEOUT_MS,
  );

  test(
    "leaves no compiled site behind when compiling fails",
    async () => {
      const siteRoot = join(FIXTURES, "compile-error");
      await writeGenerated(siteRoot, generateElm([], [], new Map()));
      const compiledJs = join(siteRoot, ".sheaf/site.js");
      writeFileSync(compiledJs, "// from an earlier, successful compile");
      const elm = await realElm(siteRoot);

      const compiled = await compileElm(siteRoot, { elm, optimize: false });

      expect(compiled.ok).toBe(false);
      expect(existsSync(compiledJs)).toBe(false);
    },
    COMPILE_TIMEOUT_MS,
  );

  test(
    "renders a compiler error with the compiler's excerpt only",
    async () => {
      const siteRoot = join(FIXTURES, "compile-error");
      await writeGenerated(siteRoot, generateElm([], [], new Map()));
      const elm = await realElm(siteRoot);

      const compiled = await compileElm(siteRoot, { elm, optimize: false });

      expect(compiled.ok).toBe(false);
      if (compiled.ok) return;
      const [diagnostic] = compiled.error;
      if (diagnostic === undefined) throw new Error("expected a diagnostic");
      const source = readFileSync(join(siteRoot, "src/Site.elm"), "utf8");
      const rendered = renderDiagnostic(diagnostic, source);
      expect(rendered.split("\n")[0]).toEndWith(" src/Site.elm:9:9");
      expect(rendered.split("language = 1")).toHaveLength(2);
    },
    COMPILE_TIMEOUT_MS,
  );
});
