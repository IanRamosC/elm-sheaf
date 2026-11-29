import {
  mkdir,
  open,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

const CACHE_FILE = ".sheaf/cache/elm-version.json";

/**
 * The first bytes of a native executable: ELF, Mach-O (both byte orders, 32
 * and 64 bits, and universal) and Windows PE.
 */
const EXECUTABLE_MAGIC = [
  [0x7f, 0x45, 0x4c, 0x46],
  [0xfe, 0xed, 0xfa, 0xce],
  [0xfe, 0xed, 0xfa, 0xcf],
  [0xce, 0xfa, 0xed, 0xfe],
  [0xcf, 0xfa, 0xed, 0xfe],
  [0xca, 0xfe, 0xba, 0xbe],
  [0x4d, 0x5a],
];

/**
 * The version `elm` reports, remembered in `.sheaf/cache/` because asking a
 * compiler can take half a second. The answer is kept for one native
 * executable, keyed by its real path and its file's identity (device, inode,
 * size and change times), so a replaced or updated binary is asked again.
 * A shim that picks a compiler may run a different one each time without
 * changing itself, so it is always asked: a script, a native binary not
 * named `elm`, such as a version manager that `elm` links to, or an `elm.exe`
 * with an `elm.shim` beside it, the native shim Scoop installs on Windows.
 * So is a binary that can't be inspected. `ask` runs the compiler.
 */
export async function elmVersion(
  siteRoot: string,
  elm: string,
  ask: () => Promise<string>,
): Promise<string> {
  const key = await binaryKey(elm);
  if (key === undefined) return ask();

  const cachePath = join(siteRoot, CACHE_FILE);
  const cached = await readCache(cachePath);
  if (cached?.key === key) return cached.version;

  const version = await ask();
  await writeCache(cachePath, { key, version });
  return version;
}

type CachedVersion = { key: string; version: string };

async function binaryKey(elm: string): Promise<string | undefined> {
  try {
    const binary = await realpath(elm);
    if (
      !isNamedElm(binary) ||
      (await hasShimFile(binary)) ||
      !(await isNativeExecutable(binary))
    ) {
      return undefined;
    }
    const { dev, ino, size, mtimeMs, ctimeMs } = await stat(binary);
    return JSON.stringify([binary, dev, ino, size, mtimeMs, ctimeMs]);
  } catch {
    return undefined;
  }
}

function isNamedElm(path: string): boolean {
  const name = basename(path).toLowerCase();
  return name === "elm" || name === "elm.exe";
}

/** Scoop's shim `elm.exe` reads the compiler's path from `elm.shim`. */
async function hasShimFile(path: string): Promise<boolean> {
  const shim = join(dirname(path), `${basename(path, extname(path))}.shim`);
  return (await stat(shim).catch(() => undefined)) !== undefined;
}

async function isNativeExecutable(path: string): Promise<boolean> {
  const file = await open(path);
  try {
    const head = Buffer.alloc(4);
    const { bytesRead } = await file.read(head, 0, 4, 0);
    return EXECUTABLE_MAGIC.some(
      (magic) =>
        bytesRead >= magic.length &&
        magic.every((byte, index) => head[index] === byte),
    );
  } finally {
    await file.close();
  }
}

async function readCache(path: string): Promise<CachedVersion | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "key" in parsed &&
      "version" in parsed &&
      typeof parsed.key === "string" &&
      typeof parsed.version === "string"
    ) {
      return { key: parsed.key, version: parsed.version };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** Written under another name and renamed; a failure only means asking again next time. */
async function writeCache(path: string, cached: CachedVersion): Promise<void> {
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(temporary, `${JSON.stringify(cached)}\n`);
    await rename(temporary, path);
  } catch {
    // The folder may not be one, such as a `.sheaf/cache` that is a file.
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}
