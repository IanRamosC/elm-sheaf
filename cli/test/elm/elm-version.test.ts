import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findElm } from "../../src/elm/compile";
import { elmVersion } from "../../src/elm/elm-version";

const scratchDirectories: string[] = [];

afterEach(() => {
  for (const directory of scratchDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function scratchDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "sheaf-elm-version-"));
  scratchDirectories.push(directory);
  return directory;
}

/**
 * A file that starts like an ELF executable but can't run, so a test can
 * tell that its version came from the cache: running it would fail.
 */
function writeNativeLooking(path: string): string {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0]));
  chmodSync(path, 0o755);
  return path;
}

/** An `ask` that answers `version` and counts how often it was asked. */
function asker(version: string) {
  const asked = { times: 0 };
  const ask = async () => {
    asked.times++;
    return version;
  };
  return { asked, ask };
}

describe("elmVersion", () => {
  test("asks a native binary once while it stays the same", async () => {
    const siteRoot = scratchDirectory();
    const elm = writeNativeLooking(join(scratchDirectory(), "elm"));
    const { asked, ask } = asker("0.19.3");

    expect(await elmVersion(siteRoot, elm, ask)).toBe("0.19.3");
    expect(await elmVersion(siteRoot, elm, ask)).toBe("0.19.3");
    expect(asked.times).toBe(1);
  });

  test("asks again once the binary is touched", async () => {
    const siteRoot = scratchDirectory();
    const elm = writeNativeLooking(join(scratchDirectory(), "elm"));
    const { asked, ask } = asker("0.19.3");
    await elmVersion(siteRoot, elm, ask);

    utimesSync(elm, new Date(2020, 0, 1), new Date(2020, 0, 1));
    await elmVersion(siteRoot, elm, ask);

    expect(asked.times).toBe(2);
  });

  test("asks again once the binary is replaced", async () => {
    const siteRoot = scratchDirectory();
    const elm = writeNativeLooking(join(scratchDirectory(), "elm"));
    const { asked, ask } = asker("0.19.3");
    await elmVersion(siteRoot, elm, ask);

    rmSync(elm);
    writeFileSync(elm, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 1, 2, 3, 4, 5]));
    await elmVersion(siteRoot, elm, ask);

    expect(asked.times).toBe(2);
  });

  test("always asks a script, which may run another compiler each time", async () => {
    const siteRoot = scratchDirectory();
    const elm = join(scratchDirectory(), "elm");
    writeFileSync(elm, "#!/bin/sh\necho 0.19.3\n");
    const { asked, ask } = asker("0.19.3");

    await elmVersion(siteRoot, elm, ask);
    await elmVersion(siteRoot, elm, ask);

    expect(asked.times).toBe(2);
  });

  test("always asks a native shim that isn't elm itself, such as a version manager's", async () => {
    const siteRoot = scratchDirectory();
    const shims = scratchDirectory();
    const manager = writeNativeLooking(join(shims, "mise"));
    const elm = join(shims, "elm");
    symlinkSync(manager, elm);
    const { asked, ask } = asker("0.19.3");

    await elmVersion(siteRoot, elm, ask);
    await elmVersion(siteRoot, elm, ask);

    expect(asked.times).toBe(2);
  });

  test("always asks a native shim with a .shim file beside it, as Scoop installs", async () => {
    const siteRoot = scratchDirectory();
    const shims = scratchDirectory();
    const elm = writeNativeLooking(join(shims, "elm.exe"));
    writeFileSync(join(shims, "elm.shim"), 'path = "C:\\elm\\elm.exe"\n');
    const { asked, ask } = asker("0.19.3");

    await elmVersion(siteRoot, elm, ask);
    await elmVersion(siteRoot, elm, ask);

    expect(asked.times).toBe(2);
  });

  test("asks when the binary can't be read", async () => {
    const { asked, ask } = asker("0.19.3");

    await elmVersion(scratchDirectory(), join(scratchDirectory(), "elm"), ask);

    expect(asked.times).toBe(1);
  });
});

describe.skipIf(process.platform === "win32")(
  "findElm with a known binary",
  () => {
    test("uses the remembered version without running Elm", async () => {
      const siteRoot = scratchDirectory();
      const elm = writeNativeLooking(join(siteRoot, "node_modules/.bin/elm"));
      await elmVersion(siteRoot, elm, async () => "0.19.3");

      const found = await findElm(siteRoot, { path: "" });

      expect(found).toEqual({
        ok: true,
        value: { path: elm, version: "0.19.3" },
      });
    });

    test("still rejects a remembered version other than 0.19.3", async () => {
      const siteRoot = scratchDirectory();
      const elm = writeNativeLooking(join(siteRoot, "node_modules/.bin/elm"));
      await elmVersion(siteRoot, elm, async () => "0.19.1");

      const found = await findElm(siteRoot, { path: "" });

      expect(found.ok).toBe(false);
      if (found.ok) return;
      expect(found.error.map(({ title }) => title)).toEqual([
        "WRONG ELM VERSION",
      ]);
    });
  },
);
