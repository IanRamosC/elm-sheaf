import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";

/**
 * A file to write to the output folder, with a path relative to it: either text, or
 * a copy of a file elsewhere on disk, such as a cached image. A redirect page
 * has `aliasOf`, the source path of the document it redirects to.
 */
export type OutputFile =
  | { kind: "text"; path: string; content: string; aliasOf?: string }
  /** Written as these bytes, for a file whose encoding is not UTF-8. */
  | { kind: "bytes"; path: string; content: Uint8Array }
  | { kind: "copy"; path: string; source: string };

/**
 * Replaces `.sheaf/gen/` with the generated Elm sources. Deleting the old ones
 * matters: after a collection folder is renamed, a leftover module would keep
 * compiling for templates that still import it.
 */
export async function writeGenerated(
  siteRoot: string,
  files: Map<string, string>,
): Promise<void> {
  const generated = join(siteRoot, ".sheaf/gen");
  for (const path of files.keys()) assertInside(generated, path);
  await rm(generated, { recursive: true, force: true });
  for (const [path, content] of files) {
    await writeInside(generated, path, content);
  }
}

/**
 * Replaces `folder` with the rendered pages, feeds and images, then copies the
 * files of `static/` (from `listStaticFiles`) over them. Paths are relative
 * to `folder`; the base path is the web server's business, so it is never a
 * folder here.
 */
export async function writeSite(
  folder: string,
  files: OutputFile[],
  staticFiles: OutputFile[],
): Promise<void> {
  // Checked up front so a bad path cannot leave a half-written folder.
  for (const { path } of [...files, ...staticFiles]) assertInside(folder, path);
  assertNoClashes([...files, ...staticFiles].map(({ path }) => path));
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const all = [...files, ...staticFiles];
  for (const level of foldersByDepth(all.map(({ path }) => path))) {
    // `recursive` because folders whose names differ only in case are one
    // folder on a case-insensitive file system.
    await forEachConcurrently(level, async (path) => {
      await mkdir(join(folder, path), { recursive: true });
    });
  }
  // No two outputs share a path, so they can be written in any order.
  await forEachConcurrently(all, (file) => {
    const target = join(folder, file.path);
    return file.kind === "copy"
      ? copyFile(file.source, target)
      : writeFile(target, file.content);
  });
}

/**
 * Every folder that the files at `paths` are in, each once, grouped by depth
 * so that each level can be made after the one that holds it.
 */
function foldersByDepth(paths: string[]): string[][] {
  const levels: Set<string>[] = [];
  for (const path of paths) {
    const parts = path.split("/");
    for (let depth = 1; depth < parts.length; depth++) {
      const level = levels[depth - 1] ?? new Set();
      level.add(parts.slice(0, depth).join("/"));
      levels[depth - 1] = level;
    }
  }
  return levels.map((level) => [...level]);
}

/**
 * How many file operations `writeSite` keeps in flight. A few at once keep
 * the disk busy; many more contend with each other and are slower than one.
 */
const OPERATIONS_AT_ONCE = 4;

/**
 * Once one operation fails, the others start nothing more, so a failed write
 * stops writing. It rejects with the first error only after the operations
 * already running have settled, so nothing is still writing when it returns.
 */
export async function forEachConcurrently<T>(
  items: T[],
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  let failure: { error: unknown } | undefined;
  const worker = async () => {
    while (failure === undefined && next < items.length) {
      const item = items[next] as T;
      next += 1;
      try {
        await work(item);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: OPERATIONS_AT_ONCE }, worker));
  if (failure !== undefined) throw failure.error;
}

/**
 * Elm chooses these paths, and slugs that could escape were rejected while
 * loading, so one that does is a bug worth stopping for.
 */
function assertInside(directory: string, path: string): void {
  if (posix.isAbsolute(path) || path.split("/").includes("..")) {
    throw new Error(`Refusing to write outside ${directory}: ${path}`);
  }
}

/**
 * Elm reports clashing outputs as DUPLICATE PAGE and `staticClashes` the
 * static files that clash, so one that gets here is a bug. Paths are compared
 * lowercased because case-insensitive file systems would silently merge them.
 */
function assertNoClashes(paths: string[]): void {
  const folded = new Map<string, string>();
  for (const path of paths) {
    const key = path.toLowerCase();
    const first = folded.get(key);
    if (first !== undefined) {
      throw new Error(`Two outputs share the path ${first} and ${path}`);
    }
    folded.set(key, path);
  }
  for (const path of paths) {
    const parts = path.toLowerCase().split("/");
    for (let end = 1; end < parts.length; end++) {
      if (folded.has(parts.slice(0, end).join("/"))) {
        throw new Error(
          `${path} would be inside another output that is a file`,
        );
      }
    }
  }
}

async function writeInside(
  directory: string,
  path: string,
  content: string,
): Promise<void> {
  const target = join(directory, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, content);
}
