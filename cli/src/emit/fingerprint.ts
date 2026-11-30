import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import type { OutputFile } from "./write";

/** A file of `static/` and the copy of it named by its contents, both relative to `dist/`. */
export type Fingerprinted = { path: string; hashed: string };

/** The stylesheets and scripts of `static/`, each with its hashed copy. */
export type Fingerprints = {
  stylesheets: Fingerprinted[];
  scripts: Fingerprinted[];
};

const STYLESHEET_EXTENSIONS = new Set([".css"]);
const SCRIPT_EXTENSIONS = new Set([".js", ".mjs"]);

const HASH_LENGTH = 8;

/**
 * Names a file by its contents: the first eight hex digits of their SHA-256
 * go before the extension, in the same folder, so `css/style.css` becomes
 * `css/style.3f2a9c1e.css`. Paths are relative to `dist/`.
 */
export function hashedPath(path: string, bytes: Uint8Array): string {
  const hash = createHash("sha256")
    .update(bytes)
    .digest("hex")
    .slice(0, HASH_LENGTH);
  const extension = extname(path);
  return `${path.slice(0, path.length - extension.length)}.${hash}${extension}`;
}

/**
 * The stylesheets and scripts among the files of `static/`, and a copy of each
 * under its hashed name, so a page can link a name that changes with the
 * contents and be cached for as long as a server allows. The original stays
 * where it is, for anything that fetches it by its own name.
 */
export async function fingerprintedCopies(
  staticFiles: OutputFile[],
): Promise<Fingerprints & { copies: OutputFile[] }> {
  const fingerprints: Fingerprints = { stylesheets: [], scripts: [] };
  const copies: OutputFile[] = [];
  for (const file of staticFiles) {
    if (file.kind !== "copy") continue;
    const kind = kindOf(file.path);
    if (kind === undefined) continue;
    const hashed = hashedPath(file.path, await readFile(file.source));
    fingerprints[kind].push({ path: file.path, hashed });
    copies.push({ kind: "copy", path: hashed, source: file.source });
  }
  return { ...fingerprints, copies };
}

/**
 * The stylesheets and scripts among the paths of `static/` left out for a
 * problem already reported, each standing for itself, so a page that links
 * one is not reported again.
 */
export function standIns(paths: string[]): Fingerprints {
  const fingerprints: Fingerprints = { stylesheets: [], scripts: [] };
  for (const path of paths) {
    const kind = kindOf(path);
    if (kind !== undefined) fingerprints[kind].push({ path, hashed: path });
  }
  return fingerprints;
}

function kindOf(path: string): keyof Fingerprints | undefined {
  const extension = extname(path).toLowerCase();
  if (STYLESHEET_EXTENSIONS.has(extension)) return "stylesheets";
  if (SCRIPT_EXTENSIONS.has(extension)) return "scripts";
  return undefined;
}
