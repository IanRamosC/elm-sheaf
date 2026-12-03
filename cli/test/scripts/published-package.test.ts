import { afterEach, describe, expect, test } from "bun:test";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  installPublishedPackage,
  register,
} from "../../scripts/bench/published-package";

const scratchDirectories: string[] = [];
const originalElmHome = process.env.ELM_HOME;

afterEach(() => {
  for (const directory of scratchDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
  if (originalElmHome === undefined) delete process.env.ELM_HOME;
  else process.env.ELM_HOME = originalElmHome;
});

function scratchDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "sheaf-published-"));
  scratchDirectories.push(directory);
  return directory;
}

/** A file's bytes, or the bytes given, in hexadecimal, so that a test failure shows where they differ. */
function hexOf(file: string | Buffer): string {
  return (typeof file === "string" ? readFileSync(file) : file).toString("hex");
}

type Entry = { author: string; project: string; versions: number[][] };

/** A `registry.dat` in Elm 0.19.3's format, newest version first. */
function registry(entries: Entry[]): Buffer {
  const header = Buffer.alloc(12);
  const versions = entries.reduce((sum, e) => sum + e.versions.length, 0);
  header.writeBigUInt64LE(BigInt(versions), 0);
  header.writeUInt32LE(entries.length, 8);
  const body = entries.map(
    ({ author, project, versions: [newest, ...older] }) => {
      const olderCount = Buffer.alloc(4);
      olderCount.writeUInt32LE(older.length);
      return Buffer.concat([
        Buffer.from([author.length]),
        Buffer.from(author),
        Buffer.from([project.length]),
        Buffer.from(project),
        Buffer.from(newest ?? []),
        olderCount,
        ...older.map((version) => Buffer.from(version)),
      ]);
    },
  );
  return Buffer.concat([header, ...body]);
}

const ELM_CORE = {
  author: "elm",
  project: "core",
  versions: [
    [1, 0, 5],
    [1, 0, 4],
  ],
};
const ZWILIAS = {
  author: "zwilias",
  project: "elm-json",
  versions: [[1, 0, 0]],
};
const SHEAF = {
  author: "ianramosc",
  project: "elm-sheaf",
  versions: [[1, 0, 0]],
};

describe("register", () => {
  test("adds the package in order of author and project", () => {
    const path = join(scratchDirectory(), "registry.dat");
    writeFileSync(path, registry([ELM_CORE, ZWILIAS]));

    register(path, "1.0.0");

    expect(hexOf(path)).toBe(hexOf(registry([ELM_CORE, SHEAF, ZWILIAS])));
  });

  test("leaves a registry that has the package as it is", () => {
    const path = join(scratchDirectory(), "registry.dat");
    const known = registry([ELM_CORE, SHEAF, ZWILIAS]);
    writeFileSync(path, known);

    register(path, "1.0.0");

    expect(hexOf(path)).toBe(hexOf(known));
  });

  test("makes a newer version the newest of a known package", () => {
    const path = join(scratchDirectory(), "registry.dat");
    const older = {
      ...SHEAF,
      versions: [
        [0, 9, 0],
        [0, 8, 1],
      ],
    };
    writeFileSync(path, registry([ELM_CORE, older, ZWILIAS]));

    register(path, "1.0.0");

    const both = {
      ...SHEAF,
      versions: [
        [1, 0, 0],
        [0, 9, 0],
        [0, 8, 1],
      ],
    };
    expect(hexOf(path)).toBe(hexOf(registry([ELM_CORE, both, ZWILIAS])));
  });

  test("refuses a version older than the one the registry knows", () => {
    const path = join(scratchDirectory(), "registry.dat");
    const newer = { ...SHEAF, versions: [[1, 1, 0]] };
    writeFileSync(path, registry([ELM_CORE, newer]));

    expect(() => register(path, "1.0.0")).toThrow("use a fresh ELM_HOME");
  });

  test("refuses a version with a part above 254", () => {
    const path = join(scratchDirectory(), "registry.dat");
    writeFileSync(path, registry([ELM_CORE]));

    expect(() => register(path, "1.0.300")).toThrow("can't register");
  });

  test("refuses a file in another format", () => {
    const path = join(scratchDirectory(), "registry.dat");
    writeFileSync(
      path,
      Buffer.concat([registry([ELM_CORE]), Buffer.from([0])]),
    );

    expect(() => register(path, "1.0.0")).toThrow("not in the format");
  });
});

describe("installPublishedPackage", () => {
  /** The version the script installs: the one in the repository's `elm.json`. */
  const version: string = JSON.parse(
    readFileSync(join(import.meta.dir, "../../../elm.json"), "utf8"),
  ).version;
  const installedSheaf = {
    ...SHEAF,
    versions: [version.split(".").map(Number)],
  };

  function elmHomes(): { own: string; scratch: string } {
    const own = scratchDirectory();
    mkdirSync(join(own, "0.19.3/packages"), { recursive: true });
    writeFileSync(
      join(own, "0.19.3/packages/registry.dat"),
      registry([ELM_CORE]),
    );
    process.env.ELM_HOME = own;
    return { own, scratch: join(scratchDirectory(), "elm-home") };
  }

  test("seeds a new ELM_HOME from yours and installs the package", () => {
    const { own, scratch } = elmHomes();

    expect(installPublishedPackage(scratch)).toEqual({ copied: true });

    const installed = join(
      scratch,
      `0.19.3/packages/ianramosc/elm-sheaf/${version}`,
    );
    expect(existsSync(join(installed, "src/Sheaf.elm"))).toBe(true);
    expect(existsSync(join(installed, "elm.json"))).toBe(true);
    expect(hexOf(join(scratch, "0.19.3/packages/registry.dat"))).toBe(
      hexOf(registry([ELM_CORE, installedSheaf])),
    );
    expect(hexOf(join(own, "0.19.3/packages/registry.dat"))).toBe(
      hexOf(registry([ELM_CORE])),
    );
  });

  test("keeps an up-to-date copy and what Elm built from it", () => {
    const { scratch } = elmHomes();
    installPublishedPackage(scratch);
    const artifacts = join(
      scratch,
      `0.19.3/packages/ianramosc/elm-sheaf/${version}/artifacts.dat`,
    );
    writeFileSync(artifacts, "compiled");

    expect(installPublishedPackage(scratch)).toEqual({ copied: false });
    expect(existsSync(artifacts)).toBe(true);
  });

  test("copies the package again when the copy differs", () => {
    const { scratch } = elmHomes();
    installPublishedPackage(scratch);
    const installed = join(
      scratch,
      `0.19.3/packages/ianramosc/elm-sheaf/${version}`,
    );
    writeFileSync(join(installed, "artifacts.dat"), "compiled");
    appendFileSync(join(installed, "src/Sheaf.elm"), "\n-- edited\n");

    expect(installPublishedPackage(scratch)).toEqual({ copied: true });
    expect(existsSync(join(installed, "artifacts.dat"))).toBe(false);
    expect(
      readFileSync(join(installed, "src/Sheaf.elm"), "utf8"),
    ).not.toContain("-- edited");
  });
});
