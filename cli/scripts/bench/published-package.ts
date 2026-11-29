/**
 * Installs this checkout's Elm package into an `ELM_HOME` as if it had been
 * published, so that a benchmark can build a site that depends on
 * `ianramosc/elm-sheaf` the way the users of a released Sheaf do, instead of
 * compiling the package's modules as the site's own with `init --local`.
 *
 *     bun scripts/bench/published-package.ts <ELM_HOME>
 *
 * The first time, the folder is seeded with a copy of the packages Elm 0.19.3
 * has downloaded for you (from your `ELM_HOME`, or `~/.elm`), and the package
 * is added to the copy's list of known packages, `registry.dat`. Every time,
 * the package's files are compared with the checkout's and copied again if
 * they differ: Elm compiles a package once and never notices a change to its
 * source, so a stale copy would go on running old Elm.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dir, "../../..");
const ELM_VERSION = "0.19.3";
const AUTHOR = "ianramosc";
const PROJECT = "elm-sheaf";
/** What Elm keeps of a package besides its source, and builds on first use. */
const BUILT_BY_ELM = new Set(["artifacts.dat", "docs.json"]);

/** Makes `elmHome` hold this checkout's package, and says whether it had to copy it. */
export function installPublishedPackage(elmHome: string): {
  copied: boolean;
} {
  const packages = join(elmHome, ELM_VERSION, "packages");
  if (!existsSync(join(packages, "registry.dat"))) seed(packages);
  const version = packageVersion();
  register(join(packages, "registry.dat"), version);

  const installed = join(packages, AUTHOR, PROJECT, version);
  if (existsSync(installed) && sameFiles(installed)) return { copied: false };
  rmSync(installed, { recursive: true, force: true });
  mkdirSync(installed, { recursive: true });
  for (const path of packageFiles()) {
    cpSync(join(REPO, path), join(installed, path));
  }
  return { copied: true };
}

function seed(packages: string): void {
  const own = join(
    process.env.ELM_HOME ?? join(homedir(), ".elm"),
    ELM_VERSION,
    "packages",
  );
  if (!existsSync(join(own, "registry.dat"))) {
    throw new Error(
      `${own} has no registry.dat: build any Elm ${ELM_VERSION} project once, so that Elm downloads its list of packages.`,
    );
  }
  mkdirSync(packages, { recursive: true });
  cpSync(own, packages, { recursive: true });
  rmSync(join(packages, "lock"), { force: true });
}

function packageVersion(): string {
  const elmJson = JSON.parse(readFileSync(join(REPO, "elm.json"), "utf8"));
  return elmJson.version;
}

/** The files of the published package, `elm.json`, `LICENSE` and `src/`, as paths relative to the checkout. */
function packageFiles(): string[] {
  const sources = readdirSync(join(REPO, "src"), { recursive: true })
    .map(String)
    .filter((path) => path.endsWith(".elm"))
    .map((path) => join("src", path));
  return ["elm.json", "LICENSE", ...sources].sort();
}

function sameFiles(installed: string): boolean {
  const present = readdirSync(installed, {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && !BUILT_BY_ELM.has(entry.name))
    .map((entry) =>
      join(entry.parentPath, entry.name).slice(installed.length + 1),
    )
    .sort();
  const wanted = packageFiles();
  return (
    present.join("\n") === wanted.join("\n") &&
    wanted.every((path) =>
      readFileSync(join(installed, path)).equals(
        readFileSync(join(REPO, path)),
      ),
    )
  );
}

/**
 * Adds the package's version to `registry.dat` unless Elm already knows it.
 * In Elm 0.19.3 the file holds the number of versions as a little-endian
 * 64-bit integer, then the number of packages as a 32-bit one, then the
 * packages in order of author and project: each name as a length byte and its
 * bytes, the newest version, and the number of older versions followed by
 * them, newest first. A version is three bytes, or 255 and three 16-bit
 * numbers when a part is above 254.
 *
 * A version older than the newest the file knows would have to go among the
 * older ones, which this script doesn't do: it asks for a fresh `ELM_HOME`.
 */
export function register(path: string, version: string): void {
  const added = versionBytes(version);
  const registry = readFileSync(path);
  const versions = registry.readBigUInt64LE(0);
  const count = registry.readUInt32LE(8);
  const author = Buffer.from(AUTHOR);
  const project = Buffer.from(PROJECT);

  let offset = 12;
  let insertAt: number | undefined;
  let known: { start: number; end: number; versions: Buffer[] } | undefined;
  for (let index = 0; index < count; index++) {
    const start = offset;
    const entryAuthor = readName(registry, offset);
    offset += 1 + entryAuthor.length;
    const entryProject = readName(registry, offset);
    offset += 1 + entryProject.length;
    const entryVersions = [readVersion(registry, offset)];
    offset += entryVersions[0]?.length ?? 0;
    const older = registry.readUInt32LE(offset);
    offset += 4;
    for (let n = 0; n < older; n++) {
      const olderVersion = readVersion(registry, offset);
      entryVersions.push(olderVersion);
      offset += olderVersion.length;
    }
    const order =
      Buffer.compare(entryAuthor, author) ||
      Buffer.compare(entryProject, project);
    if (order === 0) known = { start, end: offset, versions: entryVersions };
    if (order > 0 && insertAt === undefined) insertAt = start;
  }
  if (offset !== registry.length) {
    throw new Error(`${path} is not in the format this script knows.`);
  }

  if (known?.versions.some((bytes) => bytes.equals(added))) return;
  const [newest, ...older] = known?.versions ?? [];
  if (newest !== undefined && !isNewer(added, newest)) {
    throw new Error(
      `${path} knows a newer ${AUTHOR}/${PROJECT} than ${version}: use a fresh ELM_HOME.`,
    );
  }
  const entry = encodeEntry(author, project, [
    added,
    ...(newest === undefined ? [] : [newest, ...older]),
  ]);
  const header = Buffer.alloc(12);
  header.writeBigUInt64LE(versions + 1n, 0);
  header.writeUInt32LE(known === undefined ? count + 1 : count, 8);
  const [before, after] =
    known === undefined
      ? [insertAt ?? registry.length, insertAt ?? registry.length]
      : [known.start, known.end];
  writeFileSync(
    path,
    Buffer.concat([
      header,
      registry.subarray(12, before),
      entry,
      registry.subarray(after),
    ]),
  );
}

function encodeEntry(
  author: Buffer,
  project: Buffer,
  [newest, ...older]: Buffer[],
): Buffer {
  const olderCount = Buffer.alloc(4);
  olderCount.writeUInt32LE(older.length);
  return Buffer.concat([
    Buffer.from([author.length]),
    author,
    Buffer.from([project.length]),
    project,
    newest ?? Buffer.alloc(0),
    olderCount,
    ...older,
  ]);
}

/** The three-byte form of a version; a part above 254 needs the long form, which this script doesn't write. */
function versionBytes(version: string): Buffer {
  const parts = version.split(".").map(Number);
  if (
    parts.length !== 3 ||
    !parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 254)
  ) {
    throw new Error(`This script can't register version ${version}.`);
  }
  return Buffer.from(parts);
}

/** Whether three-byte `version` is newer than `than`; one in the long form can't be compared here, so it isn't. */
function isNewer(version: Buffer, than: Buffer): boolean {
  return than.length === 3 && Buffer.compare(version, than) > 0;
}

function readName(registry: Buffer, offset: number): Buffer {
  const length = registry.readUInt8(offset);
  return registry.subarray(offset + 1, offset + 1 + length);
}

function readVersion(registry: Buffer, offset: number): Buffer {
  const length = registry.readUInt8(offset) === 255 ? 7 : 3;
  return registry.subarray(offset, offset + length);
}

if (import.meta.main) {
  const elmHome = process.argv[2];
  if (elmHome === undefined) {
    console.error("Usage: bun scripts/bench/published-package.ts <ELM_HOME>");
    process.exit(2);
  }
  const { copied } = installPublishedPackage(resolve(elmHome));
  console.log(
    copied
      ? `Installed ${AUTHOR}/${PROJECT} from ${REPO} into ${elmHome}`
      : `${AUTHOR}/${PROJECT} in ${elmHome} is up to date`,
  );
}
