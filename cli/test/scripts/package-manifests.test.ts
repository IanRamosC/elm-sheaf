import { expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  homebrewFormula,
  parseSums,
  scoopManifest,
} from "../../scripts/package-manifests";

const SCRIPT = join(import.meta.dir, "../../scripts/package-manifests.ts");

const hash = (letter: string) => letter.repeat(64);
const names = [
  "sheaf-darwin-arm64",
  "sheaf-darwin-x64",
  "sheaf-linux-arm64",
  "sheaf-linux-x64",
  "sheaf-windows-x64.exe",
];
const sumsText = `${names.map((name, i) => `${hash("abcde"[i] ?? "f")}  ${name}`).join("\n")}\n`;
const sums = parseSums(sumsText);
const release = { version: "1.1.0", sums };

const download = "https://github.com/IanRamosC/elm-sheaf/releases/download";

const FORMULA = `class Sheaf < Formula
  desc "Static site generator for blogs, with typed Elm templates"
  homepage "https://ianramosc.github.io/elm-sheaf/"
  license "BSD-3-Clause"

  on_macos do
    on_arm do
      url "${download}/v1.1.0/sheaf-darwin-arm64"
      sha256 "${hash("a")}"
    end
    on_intel do
      url "${download}/v1.1.0/sheaf-darwin-x64"
      sha256 "${hash("b")}"
    end
  end

  on_linux do
    on_arm do
      url "${download}/v1.1.0/sheaf-linux-arm64"
      sha256 "${hash("c")}"
    end
    on_intel do
      url "${download}/v1.1.0/sheaf-linux-x64"
      sha256 "${hash("d")}"
    end
  end

  def install
    bin.install Dir["sheaf-*"].first => "sheaf"
  end

  def caveats
    <<~EOS
      Sheaf needs Elm 0.19.3 on your PATH: https://guide.elm-lang.org/install/elm.html
    EOS
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/sheaf --version").strip
  end
end
`;

async function run(args: string[]) {
  const child = Bun.spawn([process.execPath, SCRIPT, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stderr, exitCode] = await Promise.all([
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stderr, exitCode };
}

async function withFolder(body: (folder: string) => Promise<void>) {
  const folder = await mkdtemp(join(tmpdir(), "sheaf-packages-"));
  try {
    await body(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

test("parseSums maps names to hashes, skipping blank lines and binary markers", () => {
  const parsed = parseSums(
    `${hash("a")}  one\n\n${hash("b")} *two\n${hash("c")}  three.exe\n`,
  );
  expect([...parsed]).toEqual([
    ["one", hash("a")],
    ["two", hash("b")],
    ["three.exe", hash("c")],
  ]);
});

test("homebrewFormula writes the formula for a release", () => {
  expect(homebrewFormula(release)).toBe(FORMULA);
});

test("homebrewFormula is valid Ruby", async () => {
  if (Bun.which("ruby") === null) {
    console.warn("skipped: ruby is not on the PATH");
    return;
  }
  await withFolder(async (folder) => {
    const file = join(folder, "sheaf.rb");
    await writeFile(file, homebrewFormula(release));
    const child = Bun.spawn(["ruby", "-c", file], {
      stdout: "pipe",
      stderr: "pipe",
    });
    expect((await new Response(child.stdout).text()).trim()).toBe("Syntax OK");
    expect(await child.exited).toBe(0);
  });
});

test("scoopManifest writes the manifest for a release", () => {
  const text = scoopManifest(release);
  expect(text.endsWith("}\n")).toBe(true);
  expect(text).toContain('\n  "version": "1.1.0",');
  expect(JSON.parse(text)).toEqual({
    version: "1.1.0",
    description: "Static site generator for blogs, with typed Elm templates",
    homepage: "https://ianramosc.github.io/elm-sheaf/",
    license: "BSD-3-Clause",
    notes:
      "Sheaf needs Elm 0.19.3 on your PATH: https://guide.elm-lang.org/install/elm.html",
    architecture: {
      "64bit": {
        url: `${download}/v1.1.0/sheaf-windows-x64.exe#/sheaf.exe`,
        hash: hash("e"),
      },
    },
    bin: "sheaf.exe",
    checkver: { github: "https://github.com/IanRamosC/elm-sheaf" },
    autoupdate: {
      architecture: {
        "64bit": {
          url: `${download}/v$version/sheaf-windows-x64.exe#/sheaf.exe`,
          hash: {
            url: `${download}/v$version/SHA256SUMS`,
            regex: "$sha256\\s+\\*?sheaf-windows-x64\\.exe",
          },
        },
      },
    },
  });
});

test("both writers refuse a release that lacks a binary", () => {
  const partial = new Map(sums);
  partial.delete("sheaf-linux-arm64");
  const incomplete = { version: "1.1.0", sums: partial };
  expect(() => homebrewFormula(incomplete)).toThrow("sheaf-linux-arm64");
  expect(() => scoopManifest(incomplete)).not.toThrow();
  partial.delete("sheaf-windows-x64.exe");
  expect(() => scoopManifest(incomplete)).toThrow("sheaf-windows-x64.exe");
});

test("the script writes the same files for a tag and for a bare version", async () => {
  await withFolder(async (folder) => {
    const sumsFile = join(folder, "SHA256SUMS");
    await writeFile(sumsFile, sumsText);
    const results = [];
    for (const version of ["v1.1.0", "1.1.0"]) {
      const output = join(folder, version);
      expect((await run([version, sumsFile, output])).exitCode).toBe(0);
      results.push([
        await readFile(join(output, "sheaf.rb"), "utf8"),
        await readFile(join(output, "sheaf.json"), "utf8"),
      ]);
    }
    expect(results[0]).toEqual(results[1]);
    expect(results[0]?.[0]).toBe(FORMULA);
  });
});

test("the script names a missing binary and writes nothing", async () => {
  await withFolder(async (folder) => {
    const sumsFile = join(folder, "SHA256SUMS");
    await writeFile(
      sumsFile,
      sumsText
        .split("\n")
        .filter((line) => !line.endsWith("sheaf-linux-arm64"))
        .join("\n"),
    );
    const output = join(folder, "packages");
    const { stderr, exitCode } = await run(["v1.1.0", sumsFile, output]);
    expect(exitCode).toBe(1);
    expect(stderr).toBe(`Missing sheaf-linux-arm64 in ${sumsFile}\n`);
    expect(await readdir(folder)).toEqual(["SHA256SUMS"]);
  });
});
