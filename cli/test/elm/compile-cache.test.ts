import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BuildOptions, build } from "../../src/build";
import { compileElm, findElm } from "../../src/elm/compile";
import {
  cachedOutput,
  compileSlot,
  fingerprint,
  saveRecord,
} from "../../src/elm/compile-cache";
import { createTimings } from "../../src/timings";
import { copyFixture, removeFixtureCopies } from "../support/fixtures";

// Most tests compile the site twice, and the first compile takes seconds.
const SLOW = 60_000;

const scratchDirectories: string[] = [];

afterEach(() => {
  removeFixtureCopies();
  for (const directory of scratchDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function scratchDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "sheaf-compile-cache-"));
  scratchDirectories.push(directory);
  return directory;
}

/** Builds the site and returns the name of its compile step. */
async function compileStep(
  root: string,
  overrides: Partial<BuildOptions> = {},
): Promise<string | undefined> {
  const timings = createTimings();
  const result = await build(root, {
    mode: "production",
    now: new Date("2026-12-01T00:00:00Z"),
    output: join(root, "dist"),
    optimize: true,
    log: () => {},
    timings,
    ...overrides,
  });
  if (!result.ok) {
    throw new Error(result.error.map(({ title }) => title).join(", "));
  }
  return timings
    .entries()
    .map(({ name }) => name)
    .find((name) => name.startsWith("Compile Elm"));
}

type ElmJson = { "source-directories": string[] };

function editElmJson(root: string, edit: (elmJson: ElmJson) => void): void {
  const path = join(root, "elm.json");
  const elmJson = JSON.parse(readFileSync(path, "utf8"));
  edit(elmJson);
  writeFileSync(path, JSON.stringify(elmJson, null, 2));
}

/** A source directory outside the site, named in `elm.json` by its absolute path. */
function addOutsideModule(root: string): string {
  const directory = scratchDirectory();
  const module = join(directory, "Outside.elm");
  writeFileSync(
    module,
    "module Outside exposing (answer)\n\n\nanswer =\n    42\n",
  );
  editElmJson(root, (elmJson) => {
    elmJson["source-directories"].push(directory);
  });
  return module;
}

const SITE_ELM = "src/Site.elm";

function writeFiles(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

function editFile(root: string, path: string, edit: (text: string) => string) {
  const absolute = join(root, path);
  writeFileSync(absolute, edit(readFileSync(absolute, "utf8")));
}

describe("the Elm compile cache", () => {
  test(
    "skips the compiler when nothing has changed",
    async () => {
      const root = copyFixture("minimal");

      expect(await compileStep(root)).toBe("Compile Elm");
      expect(await compileStep(root)).toBe("Compile Elm (cached)");
    },
    SLOW,
  );

  const invalidations: [string, (root: string, optimize: boolean) => void][] = [
    [
      "an Elm file in src/",
      (root) =>
        editFile(root, SITE_ELM, (text) =>
          text.replace("Test site", "Another site"),
        ),
    ],
    ["elm.json", (root) => editFile(root, "elm.json", (text) => `${text}\n`)],
    [
      "content that changes .sheaf/gen/",
      (root) =>
        writeFileSync(
          join(root, "content/posts/2026-11-24-second.md"),
          "---\ntitle: Second\n---\n\nMore.\n",
        ),
    ],
    [
      "the deleted compiled site",
      (root, optimize) => rmSync(join(root, compileSlot(optimize).output)),
    ],
    [
      "a replaced compiled site",
      (root, optimize) =>
        editFile(root, compileSlot(optimize).output, (text) => `${text}\n`),
    ],
    [
      "a truncated record",
      (root, optimize) =>
        editFile(root, compileSlot(optimize).record, (text) =>
          text.slice(0, 5),
        ),
    ],
  ];

  for (const optimize of [true, false]) {
    for (const [what, change] of invalidations) {
      test(
        `compiles again after a change to ${what} (optimize: ${optimize})`,
        async () => {
          const root = copyFixture("minimal");
          await compileStep(root, { optimize });
          change(root, optimize);

          expect(await compileStep(root, { optimize })).toBe("Compile Elm");
        },
        SLOW,
      );
    }
  }

  /** Compiles the minimal site with `optimize`, and returns whether it came from the cache with the code. */
  async function compileWith(
    root: string,
    optimize: boolean,
  ): Promise<{ cached: boolean; code: string }> {
    const found = await findElm(root);
    if (!found.ok) throw new Error("these tests need Elm 0.19.3 on PATH");
    const compiled = await compileElm(root, { elm: found.value, optimize });
    if (!compiled.ok) throw new Error("the compile failed");
    return compiled.value;
  }

  test(
    "keeps one compiled site for each --optimize setting",
    async () => {
      const root = copyFixture("minimal");
      await compileStep(root);
      await compileStep(root, { optimize: false });

      const plain = await compileWith(root, false);
      const optimized = await compileWith(root, true);

      expect(plain.cached).toBe(true);
      expect(optimized.cached).toBe(true);
      expect(plain.code).not.toBe(optimized.code);
      expect(readFileSync(join(root, ".sheaf/site.js"), "utf8")).toBe(
        plain.code,
      );
      expect(readFileSync(join(root, ".sheaf/site.optimized.js"), "utf8")).toBe(
        optimized.code,
      );
    },
    SLOW,
  );

  test(
    "compiles each setting once more after an edit to a template",
    async () => {
      const root = copyFixture("minimal");
      await compileStep(root, { optimize: true });
      await compileStep(root, { optimize: false });
      editFile(root, SITE_ELM, (text) =>
        text.replace("Test site", "Another site"),
      );

      expect(await compileStep(root, { optimize: true })).toBe("Compile Elm");
      expect(await compileStep(root, { optimize: false })).toBe("Compile Elm");
      expect(await compileStep(root, { optimize: true })).toBe(
        "Compile Elm (cached)",
      );
      expect(await compileStep(root, { optimize: false })).toBe(
        "Compile Elm (cached)",
      );
    },
    SLOW,
  );

  test(
    "leaves a compiled site from 1.0 to the setting that wrote it",
    async () => {
      const root = copyFixture("minimal");
      await compileStep(root, { optimize: true });
      // A 1.0 cache: the optimized compile in the only slot there was.
      renameSync(
        join(root, ".sheaf/site.optimized.js"),
        join(root, ".sheaf/site.js"),
      );
      renameSync(
        join(root, ".sheaf/compile.optimized.json"),
        join(root, ".sheaf/compile.json"),
      );

      expect(await compileStep(root, { optimize: false })).toBe("Compile Elm");
      expect(await compileStep(root, { optimize: true })).toBe("Compile Elm");
      expect(await compileStep(root, { optimize: true })).toBe(
        "Compile Elm (cached)",
      );
    },
    SLOW,
  );

  test(
    "keeps the other setting's compiled site when a compile fails",
    async () => {
      const root = copyFixture("minimal");
      await compileStep(root, { optimize: true });
      const optimized = readFileSync(
        join(root, ".sheaf/site.optimized.js"),
        "utf8",
      );
      editFile(root, SITE_ELM, (text) => text.replace('"en"', "1"));

      await expect(compileStep(root, { optimize: false })).rejects.toThrow(
        "TYPE MISMATCH",
      );

      expect(readFileSync(join(root, ".sheaf/site.optimized.js"), "utf8")).toBe(
        optimized,
      );
      expect(existsSync(join(root, ".sheaf/compile.optimized.json"))).toBe(
        true,
      );
    },
    SLOW,
  );

  test(
    "compiles again when a module in an absolute source directory changes",
    async () => {
      const root = copyFixture("minimal");
      const module = addOutsideModule(root);
      await compileStep(root);
      writeFileSync(module, readFileSync(module, "utf8").replace("42", "43"));

      expect(await compileStep(root)).toBe("Compile Elm");
    },
    SLOW,
  );

  test(
    "compiles again with another Elm version",
    async () => {
      const root = copyFixture("minimal");
      await compileStep(root);
      const found = await findElm(root);
      if (!found.ok) throw new Error("these tests need Elm 0.19.3 on PATH");

      const compiled = await compileElm(root, {
        elm: { ...found.value, version: "0.19.4" },
        optimize: true,
      });

      expect(compiled.ok && compiled.value.cached).toBe(false);
    },
    SLOW,
  );

  test(
    "never caches a compile error",
    async () => {
      const root = copyFixture("minimal");
      await compileStep(root);
      const original = readFileSync(join(root, SITE_ELM), "utf8");
      editFile(root, SITE_ELM, (text) => text.replace('"en"', "1"));
      await expect(compileStep(root)).rejects.toThrow("TYPE MISMATCH");
      writeFileSync(join(root, SITE_ELM), original);

      expect(await compileStep(root)).toBe("Compile Elm");
    },
    SLOW,
  );

  test(
    "leaves a missing source directory to Elm",
    async () => {
      const root = copyFixture("minimal");
      await compileStep(root);
      editElmJson(root, (elmJson) => {
        elmJson["source-directories"].push("missing");
      });

      await expect(compileStep(root)).rejects.toThrow(
        "MISSING SOURCE DIRECTORY",
      );
    },
    SLOW,
  );

  test.skipIf(process.platform === "win32")(
    "records nothing when a source file changes during the compile",
    async () => {
      const root = copyFixture("minimal");
      await compileStep(root);
      editFile(root, SITE_ELM, (text) =>
        text.replace("Test site", "Another site"),
      );
      const found = await findElm(root);
      if (!found.ok) throw new Error("these tests need Elm 0.19.3 on PATH");
      const editingElm = join(scratchDirectory(), "elm");
      writeFileSync(
        editingElm,
        `#!/bin/sh\n"${found.value.path}" "$@"\nstatus=$?\nprintf '\\n-- saved during the compile\\n' >> ${SITE_ELM}\nexit $status\n`,
      );
      chmodSync(editingElm, 0o755);

      const compiled = await compileElm(root, {
        elm: { ...found.value, path: editingElm },
        optimize: true,
      });

      expect(compiled.ok && compiled.value.cached).toBe(false);
      expect(existsSync(join(root, ".sheaf/compile.optimized.json"))).toBe(
        false,
      );
      expect(existsSync(join(root, ".sheaf/site.optimized.js"))).toBe(true);
      expect(await compileStep(root)).toBe("Compile Elm");
    },
    SLOW,
  );
});

describe("compileSlot", () => {
  test("names the files of each setting", () => {
    expect(compileSlot(false)).toEqual({
      output: ".sheaf/site.js",
      record: ".sheaf/compile.json",
    });
    expect(compileSlot(true)).toEqual({
      output: ".sheaf/site.optimized.js",
      record: ".sheaf/compile.optimized.json",
    });
  });

  test("a slot's record never validates the other slot's output", async () => {
    const root = scratchDirectory();
    mkdirSync(join(root, ".sheaf"));
    const code = "console.log(1);";
    writeFileSync(join(root, compileSlot(true).output), code);
    writeFileSync(join(root, compileSlot(false).output), code);
    await saveRecord(root, compileSlot(true), "abc", code);

    expect(await cachedOutput(root, compileSlot(true), "abc")).toBe(code);
    expect(await cachedOutput(root, compileSlot(false), "abc")).toBeUndefined();
  });
});

describe("fingerprint", () => {
  const settings = { elmVersion: "0.19.3", optimize: true };

  function siteWith(files: Record<string, string>): string {
    const root = scratchDirectory();
    writeFileSync(
      join(root, "elm.json"),
      JSON.stringify({ "source-directories": ["src"] }),
    );
    mkdirSync(join(root, "src"));
    mkdirSync(join(root, ".sheaf/gen"), { recursive: true });
    writeFiles(root, files);
    return root;
  }

  test("is the same for the same files and settings", async () => {
    const root = siteWith({ "src/Main.elm": "module Main exposing (..)" });

    const first = await fingerprint(root, settings);

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await fingerprint(root, settings)).toBe(first);
  });

  test("differs with the Elm version and with --optimize", async () => {
    const root = siteWith({ "src/Main.elm": "module Main exposing (..)" });
    const base = await fingerprint(root, settings);

    expect(
      await fingerprint(root, { ...settings, elmVersion: "0.19.4" }),
    ).not.toBe(base);
    expect(await fingerprint(root, { ...settings, optimize: false })).not.toBe(
      base,
    );
  });

  test("covers .sheaf/gen even when elm.json leaves it out", async () => {
    const root = siteWith({ ".sheaf/gen/Content.elm": "module Content" });
    const base = await fingerprint(root, settings);
    writeFileSync(join(root, ".sheaf/gen/Content.elm"), "module Content2");

    expect(await fingerprint(root, settings)).not.toBe(base);
  });

  test("keeps a path and its contents apart", async () => {
    const one = siteWith({ "src/AB.elm": "C" });
    const other = siteWith({ "src/A.elm": "BC" });

    expect(await fingerprint(one, settings)).not.toBe(
      await fingerprint(other, settings),
    );
  });

  test("ignores dotfiles, node_modules, elm-stuff and other files", async () => {
    const root = siteWith({ "src/Main.elm": "module Main" });
    const base = await fingerprint(root, settings);
    writeFiles(root, {
      "src/.Hidden.elm": "x",
      "src/.git/Old.elm": "x",
      "src/node_modules/Dep.elm": "x",
      "src/elm-stuff/Cache.elm": "x",
      "src/notes.txt": "x",
    });

    expect(await fingerprint(root, settings)).toBe(base);
  });

  test("is undefined when a source directory is missing", async () => {
    const root = siteWith({});
    writeFileSync(
      join(root, "elm.json"),
      JSON.stringify({ "source-directories": ["src", "missing"] }),
    );

    expect(await fingerprint(root, settings)).toBeUndefined();
  });

  test("is undefined without a readable elm.json", async () => {
    const root = siteWith({});
    writeFileSync(join(root, "elm.json"), "{");

    expect(await fingerprint(root, settings)).toBeUndefined();
  });
});
