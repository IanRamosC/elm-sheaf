/**
 * Writes the Homebrew formula and the Scoop manifest for a release, from the
 * release's `SHA256SUMS`.
 *
 *     bun scripts/package-manifests.ts <version> <SHA256SUMS> <output folder>
 *
 * `<version>` is the tag, with or without its `v`. The files are
 * `<output folder>/sheaf.rb` and `<output folder>/sheaf.json`.
 *
 * Imports only `node:` modules, so it runs where nothing is installed.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type Release = {
  /** Without the `v` of the tag. */
  version: string;
  /** File name to SHA-256. */
  sums: Map<string, string>;
};

const REPOSITORY = "https://github.com/IanRamosC/elm-sheaf";
const HOMEPAGE = "https://ianramosc.github.io/elm-sheaf/";
const LICENSE = "BSD-3-Clause";
// Homebrew's audit rejects a description that starts with an article.
const DESCRIPTION = "Static site generator for blogs, with typed Elm templates";
const ELM_NOTE =
  "Sheaf needs Elm 0.19.3 on your PATH: https://guide.elm-lang.org/install/elm.html";

const HOMEBREW_BINARIES = [
  "sheaf-darwin-arm64",
  "sheaf-darwin-x64",
  "sheaf-linux-arm64",
  "sheaf-linux-x64",
] as const;
const SCOOP_BINARY = "sheaf-windows-x64.exe";

/** The lines of a `sha256sum` file: `<hash>  <name>`, or `<hash> *<name>` in binary mode. */
export function parseSums(text: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = /^([0-9a-f]+)\s+\*?(.+)$/.exec(line.trim());
    if (match?.[1] !== undefined && match[2] !== undefined) {
      sums.set(match[2], match[1]);
    }
  }
  return sums;
}

function sumOf({ sums }: Release, name: string): string {
  const sum = sums.get(name);
  if (sum === undefined) throw new Error(`Missing ${name}`);
  return sum;
}

function downloadUrl(version: string, name: string): string {
  return `${REPOSITORY}/releases/download/v${version}/${name}`;
}

export function homebrewFormula(release: Release): string {
  const source = (name: (typeof HOMEBREW_BINARIES)[number]) =>
    `url "${downloadUrl(release.version, name)}"\n      sha256 "${sumOf(release, name)}"`;
  return `class Sheaf < Formula
  desc "${DESCRIPTION}"
  homepage "${HOMEPAGE}"
  license "${LICENSE}"

  on_macos do
    on_arm do
      ${source("sheaf-darwin-arm64")}
    end
    on_intel do
      ${source("sheaf-darwin-x64")}
    end
  end

  on_linux do
    on_arm do
      ${source("sheaf-linux-arm64")}
    end
    on_intel do
      ${source("sheaf-linux-x64")}
    end
  end

  def install
    bin.install Dir["sheaf-*"].first => "sheaf"
  end

  def caveats
    <<~EOS
      ${ELM_NOTE}
    EOS
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/sheaf --version").strip
  end
end
`;
}

export function scoopManifest(release: Release): string {
  // `#/sheaf.exe` makes Scoop save the download under the name `bin` refers to.
  const manifest = {
    version: release.version,
    description: DESCRIPTION,
    homepage: HOMEPAGE,
    license: LICENSE,
    notes: ELM_NOTE,
    architecture: {
      "64bit": {
        url: `${downloadUrl(release.version, SCOOP_BINARY)}#/sheaf.exe`,
        hash: sumOf(release, SCOOP_BINARY),
      },
    },
    bin: "sheaf.exe",
    checkver: { github: REPOSITORY },
    autoupdate: {
      architecture: {
        "64bit": {
          url: `${downloadUrl("$version", SCOOP_BINARY)}#/sheaf.exe`,
          hash: {
            url: `${downloadUrl("$version", "SHA256SUMS")}`,
            regex: "$sha256\\s+\\*?sheaf-windows-x64\\.exe",
          },
        },
      },
    },
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

async function main([tag, sumsPath, outputFolder]: string[]): Promise<void> {
  if (
    tag === undefined ||
    sumsPath === undefined ||
    outputFolder === undefined
  ) {
    process.stderr.write(
      "Usage: bun scripts/package-manifests.ts <version> <SHA256SUMS> <output folder>\n",
    );
    process.exit(2);
  }
  const release: Release = {
    version: tag.replace(/^v/, ""),
    sums: parseSums(await readFile(sumsPath, "utf8")),
  };
  // Checked here, where the path is known, so nothing is written for a bad file.
  for (const name of [...HOMEBREW_BINARIES, SCOOP_BINARY]) {
    if (!release.sums.has(name)) {
      process.stderr.write(`Missing ${name} in ${sumsPath}\n`);
      process.exit(1);
    }
  }
  await mkdir(outputFolder, { recursive: true });
  await writeFile(join(outputFolder, "sheaf.rb"), homebrewFormula(release));
  await writeFile(join(outputFolder, "sheaf.json"), scoopManifest(release));
}

if (import.meta.main) await main(process.argv.slice(2));
