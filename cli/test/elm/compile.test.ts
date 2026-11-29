import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileElm, findElm } from "../../src/elm/compile";

const scratchDirectories: string[] = [];
const originalGhcrts = process.env.GHCRTS;

afterEach(() => {
  for (const directory of scratchDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
  if (originalGhcrts === undefined) delete process.env.GHCRTS;
  else process.env.GHCRTS = originalGhcrts;
});

function scratchDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "sheaf-compile-"));
  scratchDirectories.push(directory);
  return directory;
}

/** Finds a stand-in `elm` that answers 0.19.3, and returns the `GHCRTS` it was started with. */
async function ghcrtsSeenByElm(): Promise<string> {
  const bin = scratchDirectory();
  const seen = join(bin, "ghcrts.txt");
  writeFileSync(
    join(bin, "elm"),
    `#!/bin/sh\nprintf '%s' "$GHCRTS" > "${seen}"\necho 0.19.3\n`,
  );
  chmodSync(join(bin, "elm"), 0o755);

  const found = await findElm(scratchDirectory(), { path: bin });

  expect(found.ok).toBe(true);
  return readFileSync(seen, "utf8");
}

describe.skipIf(process.platform === "win32")("the Elm runtime options", () => {
  test("give Elm a smaller allocation area", async () => {
    delete process.env.GHCRTS;

    expect(await ghcrtsSeenByElm()).toBe("-A16m");
  });

  test("are Sheaf's alone when GHCRTS is empty", async () => {
    process.env.GHCRTS = "";

    expect(await ghcrtsSeenByElm()).toBe("-A16m");
  });

  test("keep the options already in GHCRTS, after Sheaf's", async () => {
    process.env.GHCRTS = "-A64m -N2";

    expect(await ghcrtsSeenByElm()).toBe("-A16m -A64m -N2");
  });

  test.each([
    ["LF", "\\n"],
    ["CRLF", "\\r\\n"],
  ])(
    "leave Elm's errors readable when Elm ignores them, with %s line endings",
    async (_, eol) => {
      const bin = scratchDirectory();
      const report = JSON.stringify({
        type: "error",
        path: null,
        title: "NO ELM.JSON",
        message: ["There is no elm.json here."],
      });
      writeFileSync(
        join(bin, "elm"),
        `#!/bin/sh
printf 'elm: Warning: Ignoring GHCRTS variable as RTS options are disabled.${eol}         Link with -rtsopts to enable them.${eol}' >&2
printf '%s' '${report}' >&2
exit 1
`,
      );
      chmodSync(join(bin, "elm"), 0o755);

      const compiled = await compileElm(scratchDirectory(), {
        elm: { path: join(bin, "elm"), version: "0.19.3" },
        optimize: true,
      });

      expect(compiled).toEqual({
        ok: false,
        error: [
          {
            severity: "error",
            title: "NO ELM.JSON",
            message: "There is no elm.json here.",
          },
        ],
      });
    },
  );
});
