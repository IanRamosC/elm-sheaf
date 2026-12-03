import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { ContentFiles } from "../content/files";
import type { Diagnostic, Span } from "../diagnostics/diagnostic";
import { isLocal, references } from "./stylesheet-references";
import { resolveTarget } from "./stylesheet-targets";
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
  return withHash(path, contentHash(bytes));
}

function contentHash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, HASH_LENGTH);
}

function withHash(path: string, hash: string): string {
  const extension = extname(path);
  return `${path.slice(0, path.length - extension.length)}.${hash}${extension}`;
}

/**
 * The stylesheets and scripts among the files of `static/`, and a copy of each
 * under its hashed name, so a page can link a name that changes with the
 * contents and be cached for as long as a server allows. The original stays
 * where it is, for anything that fetches it by its own name.
 *
 * A stylesheet's hashed copy names the hashed copies of the files its `url()`
 * and `@import` targets refer to, so a cached stylesheet never gets a stale
 * font or image. Those files, `referenced`, are copied under their hashed
 * names too, and a stylesheet is hashed after the ones it imports, so a
 * change anywhere below it changes its name.
 */
export async function fingerprintedCopies(
  staticFiles: OutputFile[],
  options: { basePath: string; leftOut: string[]; generated: string[] },
): Promise<
  Fingerprints & {
    copies: OutputFile[];
    referenced: Fingerprinted[];
    problems: Diagnostic[];
  }
> {
  const sources = new Map<string, string>();
  for (const file of staticFiles) {
    if (file.kind === "copy") sources.set(file.path, file.source);
  }
  const targetOptions = {
    ...options,
    generated: new Set(options.generated),
    files: new ContentFiles([...sources.keys()]),
  };
  const copies: OutputFile[] = [];
  const referenced: Fingerprinted[] = [];
  const problems: Diagnostic[] = [];
  // Each file's hash once it is copied, so a file reached from several
  // stylesheets is read and copied once.
  const hashes = new Map<string, string>();
  // The stylesheets being visited, outermost first, and those found in a
  // cycle, whose hashed names are not used, since one of them would have to
  // be hashed before the other.
  const visiting: string[] = [];
  const inCycle = new Set<string>();

  const fingerprint = async (path: string): Promise<string> => {
    const known = hashes.get(path);
    if (known !== undefined) return known;
    const source = sources.get(path) as string;
    let copy: OutputFile;
    let hash: string;
    if (kindOf(path) === "stylesheets") {
      visiting.push(path);
      ({ copy, hash } = await stylesheetCopy(path, source));
      visiting.pop();
    } else {
      hash = contentHash(await readFile(source));
      copy = { kind: "copy", path: withHash(path, hash), source };
      if (kindOf(path) === undefined) {
        referenced.push({ path, hashed: copy.path });
      }
    }
    hashes.set(path, hash);
    copies.push(copy);
    return hash;
  };

  const stylesheetCopy = async (
    path: string,
    source: string,
  ): Promise<{ copy: OutputFile; hash: string }> => {
    const bytes = await readFile(source);
    const utf8 = decodedUtf8(bytes);
    // A stylesheet in another encoding is read one character per byte, so
    // every byte but the targets' is written back as it was.
    const css = utf8 ?? Buffer.from(bytes).toString("latin1");
    const asWritten = utf8 === undefined ? fromUtf8 : (text: string) => text;
    const replacements: { start: number; end: number; text: string }[] = [];
    for (const reference of references(css)) {
      if (!isLocal(reference.target)) continue;
      const target = resolveTarget(
        path,
        utf8 === undefined ? toUtf8(reference.target) : reference.target,
        targetOptions,
      );
      if ("unchanged" in target) continue;
      // Missing files are warned about, not failed on, and left as written,
      // as before 1.1: vendored font stylesheets often name formats a site
      // doesn't copy.
      if ("problem" in target) {
        problems.push({
          severity: "warning",
          title: "BROKEN LINK",
          message: target.problem,
          sourcePath: `static/${path}`,
          span: reference.span,
          ...(target.hint === undefined ? {} : { hint: target.hint }),
        });
        continue;
      }
      const cycleStart = visiting.indexOf(target.found);
      if (cycleStart !== -1) {
        const cycle = [...visiting.slice(cycleStart), target.found];
        for (const member of cycle) inCycle.add(member);
        problems.push(importCycle(path, reference.span, cycle));
        continue;
      }
      const hash = await fingerprint(target.found);
      if (inCycle.has(target.found)) continue;
      replacements.push({
        start: reference.start,
        end: reference.end,
        text: asWritten(`${target.before}.${hash}${target.after}`),
      });
    }
    // Nothing to rewrite: copied as it is, so its bytes, in whatever
    // encoding, are never decoded and written again.
    if (replacements.length === 0) {
      const hash = contentHash(bytes);
      return {
        copy: { kind: "copy", path: withHash(path, hash), source },
        hash,
      };
    }
    // From the end backward, so the offsets still to replace stay valid.
    let text = css;
    for (const { start, end, text: replacement } of replacements.reverse()) {
      text = text.slice(0, start) + replacement + text.slice(end);
    }
    if (utf8 === undefined) {
      const content = Buffer.from(text, "latin1");
      const hash = contentHash(content);
      return {
        copy: { kind: "bytes", path: withHash(path, hash), content },
        hash,
      };
    }
    const hash = contentHash(new TextEncoder().encode(text));
    return {
      copy: { kind: "text", path: withHash(path, hash), content: text },
      hash,
    };
  };

  const fingerprints: Fingerprints = { stylesheets: [], scripts: [] };
  for (const [path] of sources) {
    const kind = kindOf(path);
    if (kind === undefined) continue;
    const hash = await fingerprint(path);
    fingerprints[kind].push({ path, hashed: withHash(path, hash) });
  }
  return { ...fingerprints, copies, referenced, problems };
}

/**
 * The text of a UTF-8 stylesheet, the encoding CSS assumes, or `undefined`
 * for one in another encoding. `ignoreBOM` keeps a byte order mark in the
 * text, so a rewritten copy starts as the original does.
 */
function decodedUtf8(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return undefined;
  }
}

/** A target read one character per byte, as the UTF-8 its path is in. */
function toUtf8(target: string): string {
  return new TextDecoder().decode(Buffer.from(target, "latin1"));
}

/** The reverse of {@link toUtf8}, to write a target back among those bytes. */
function fromUtf8(target: string): string {
  return Buffer.from(target, "utf8").toString("latin1");
}

function importCycle(path: string, span: Span, cycle: string[]): Diagnostic {
  return {
    severity: "warning",
    title: "BAD STYLESHEET",
    message: `This stylesheet imports itself, through ${cycle.map((member) => `\`${member}\``).join(" → ")}, so none of them can be named by its contents.`,
    sourcePath: `static/${path}`,
    span,
    hint: "Remove one of these imports, so the stylesheets no longer import each other in a loop.",
  };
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
