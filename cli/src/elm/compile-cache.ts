import { createHash, type Hash } from "node:crypto";
import {
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import packageJson from "../../package.json";
import { PROTOCOL_VERSION } from "./protocol";

const GENERATED_DIRECTORY = ".sheaf/gen";
const SKIPPED_DIRECTORIES = new Set(["node_modules", "elm-stuff"]);

/** What a compile depends on besides the files. */
export type CompileSettings = { elmVersion: string; optimize: boolean };

/** Where a compile writes its JavaScript, and the record of what it was compiled from. */
export type CompileSlot = { output: string; record: string };

/**
 * The files of one `--optimize` setting. Each setting keeps its own, so
 * `dev` and `build` don't replace each other's compile. The unoptimized slot
 * keeps the names a cache from before there were two slots used.
 */
export function compileSlot(optimize: boolean): CompileSlot {
  return optimize
    ? {
        output: ".sheaf/site.optimized.js",
        record: ".sheaf/compile.optimized.json",
      }
    : { output: ".sheaf/site.js", record: ".sheaf/compile.json" };
}

/** The last successful compile: what it read, and the hash of what it wrote. */
type CompileRecord = { fingerprint: string; output: string };

/**
 * A SHA-256 of everything `elm make` reads for the site, so an equal one
 * means the compiled JavaScript would be the same: `elm.json`, the path and
 * contents of each `.elm` file under its `source-directories` and
 * `.sheaf/gen/` (listed or not), the Elm and Sheaf versions, the protocol
 * version and `--optimize`. Packages need no hashing: `elm.json` pins their
 * versions and a published version never changes. A package edited by hand
 * under `ELM_HOME` therefore goes unnoticed; deleting `.sheaf/` compiles
 * afresh.
 *
 * Inside a source directory, dotfiles, dot-directories, `node_modules` and
 * `elm-stuff` are skipped. It is `undefined` when something can't be read,
 * such as a missing source directory, which leaves the problem for Elm to
 * report.
 */
export async function fingerprint(
  siteRoot: string,
  settings: CompileSettings,
): Promise<string | undefined> {
  try {
    const elmJson = await readFile(join(siteRoot, "elm.json"));
    const directories = sourceDirectories(JSON.parse(elmJson.toString()));
    if (directories === undefined) return undefined;

    const hash = createHash("sha256");
    for (const value of [
      packageJson.version,
      String(PROTOCOL_VERSION),
      settings.elmVersion,
      String(settings.optimize),
    ]) {
      addField(hash, value);
    }
    addField(hash, elmJson);
    for (const [path, absolute] of await elmFiles(siteRoot, directories)) {
      addField(hash, path);
      addField(hash, await readFile(absolute));
    }
    return hash.digest("hex");
  } catch {
    return undefined;
  }
}

/** The JavaScript of the slot's last compile, if it was compiled from `fingerprint` and is still unchanged. */
export async function cachedOutput(
  siteRoot: string,
  slot: CompileSlot,
  currentFingerprint: string,
): Promise<string | undefined> {
  const record = await readRecord(siteRoot, slot);
  if (record?.fingerprint !== currentFingerprint) return undefined;
  try {
    const code = await readFile(join(siteRoot, slot.output), "utf8");
    return sha256(code) === record.output ? code : undefined;
  } catch {
    return undefined;
  }
}

/** Records a successful compile, written under another name and renamed so it is never half written. */
export async function saveRecord(
  siteRoot: string,
  slot: CompileSlot,
  currentFingerprint: string,
  code: string,
): Promise<void> {
  const record: CompileRecord = {
    fingerprint: currentFingerprint,
    output: sha256(code),
  };
  const path = join(siteRoot, slot.record);
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(record)}\n`);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

/** Forgets the slot's last compile, before one that may fail. */
export async function removeRecord(
  siteRoot: string,
  slot: CompileSlot,
): Promise<void> {
  await rm(join(siteRoot, slot.record), { force: true });
}

async function readRecord(
  siteRoot: string,
  slot: CompileSlot,
): Promise<CompileRecord | undefined> {
  try {
    const parsed: unknown = JSON.parse(
      await readFile(join(siteRoot, slot.record), "utf8"),
    );
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "fingerprint" in parsed &&
      "output" in parsed &&
      typeof parsed.fingerprint === "string" &&
      typeof parsed.output === "string"
    ) {
      return { fingerprint: parsed.fingerprint, output: parsed.output };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function sourceDirectories(elmJson: unknown): string[] | undefined {
  if (typeof elmJson !== "object" || elmJson === null) return undefined;
  const directories = (elmJson as Record<string, unknown>)[
    "source-directories"
  ];
  if (
    !Array.isArray(directories) ||
    !directories.every((directory) => typeof directory === "string")
  ) {
    return undefined;
  }
  return [...directories, GENERATED_DIRECTORY];
}

/**
 * Each `.elm` file as `[path, absolute path]`, sorted by path, which is the
 * file's path inside its source directory joined to the directory as
 * `elm.json` writes it. A directory listed twice is read once.
 */
async function elmFiles(
  siteRoot: string,
  directories: string[],
): Promise<[string, string][]> {
  const seen = new Set<string>();
  const files: [string, string][] = [];
  for (const directory of directories) {
    const absolute = resolve(siteRoot, directory);
    if (seen.has(absolute)) continue;
    seen.add(absolute);
    for (const path of await elmFilesUnder(absolute)) {
      files.push([`${directory}/${path}`, join(absolute, path)]);
    }
  }
  return files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The `.elm` files under `directory`, as paths relative to it with `/` separators. */
async function elmFilesUnder(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const path = join(directory, entry.name);
    // Elm follows a symbolic link to a folder, so the fingerprint does too.
    const isDirectory =
      entry.isDirectory() ||
      (entry.isSymbolicLink() && (await stat(path)).isDirectory());
    if (isDirectory) {
      if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
      const inner = await elmFilesUnder(path);
      found.push(...inner.map((file) => `${entry.name}/${file}`));
    } else if (entry.name.endsWith(".elm")) {
      found.push(entry.name);
    }
  }
  return found;
}

/**
 * Adds a value with its length in front, so no two different sequences of
 * values hash alike, as `ab` + `c` and `a` + `bc` would.
 */
function addField(hash: Hash, value: string | Buffer): void {
  const bytes = typeof value === "string" ? Buffer.from(value) : value;
  hash.update(`${bytes.length}:`);
  hash.update(bytes);
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
