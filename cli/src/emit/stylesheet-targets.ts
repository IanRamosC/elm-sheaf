import { posix } from "node:path";
import type { ContentFiles } from "../content/files";
import { decode } from "../markdown/links";

export type TargetOptions = {
  /** The files of `static/`, by their paths relative to `dist/`. */
  files: ContentFiles;
  /** The site's base path, which starts and ends with `/`. */
  basePath: string;
  /** Paths of `static/` left out for a problem already reported, files or folders. */
  leftOut: string[];
  /**
   * Paths the build writes besides `static/`, such as the images of
   * `content/`. They are named by the build, so they are left as written.
   */
  generated: Set<string>;
};

/** Where a local `url()` or `@import` target of a stylesheet leads. */
export type Target =
  /**
   * The file it names, as stored. The target that names its hashed copy is
   * `${before}.${hash}${after}`.
   */
  | { found: string; before: string; after: string }
  | { problem: string; hint?: string }
  /**
   * Left as written: it is in a path of `static/` already reported, it is a
   * file the build writes, it is only a `?query`, which names the
   * stylesheet itself, or it has a CSS escape.
   */
  | { unchanged: true };

/**
 * Finds the file of `static/` that `target`, written in the stylesheet at
 * `stylesheet` (relative to `dist/`), names: from the stylesheet's folder, or
 * from `static/` when it starts with `/`. Its `?query` and `#fragment` are
 * not part of the path, and it is decoded and looked up as Markdown links
 * are, so it is found the same way on every file system.
 */
export function resolveTarget(
  stylesheet: string,
  target: string,
  { files, basePath, leftOut, generated }: TargetOptions,
): Target {
  const written = target.replace(/[?#].*$/s, "");
  const suffix = target.slice(written.length);
  // A CSS escape (`a\ b.png`) is valid, but it is not unescaped here, so
  // the file it names can't be told apart from one that is missing.
  if (written === "" || target.includes("\\")) return { unchanged: true };
  const path = decode(written);
  if (path === undefined) {
    return {
      problem: `This stylesheet refers to \`${target}\`, which is not validly percent-encoded.`,
    };
  }

  const rootRelative = path.startsWith("/");
  const from = rootRelative ? "" : posix.dirname(stylesheet);
  const inStatic = posix.join("static", from, path);
  if (!inStatic.startsWith("static/")) {
    return {
      problem: `This stylesheet refers to \`${path}\`, which is outside \`static/\`. Only the files of \`static/\` are published.`,
      hint: "Move the file into `static/`, and refer to it there.",
    };
  }

  // Before 1.1 a stylesheet was copied as it is, so under a base path such
  // as `/blog/` the only working root-relative target was one that already
  // included it. Its segments are compared decoded, as the server would.
  const withoutBasePath = (): Target | undefined => {
    if (!rootRelative || basePath === "/") return undefined;
    const segments = written.split("/");
    const prefix = `${segments.slice(0, basePath.split("/").length - 1).join("/")}/`;
    if (decode(prefix) !== basePath) return undefined;
    const below = written.slice(prefix.length);
    return lookUp(posix.normalize(decode(below) ?? below), below);
  };

  const lookUp = (inDist: string, below: string): Target | undefined => {
    if (isLeftOut(inDist, leftOut) || generated.has(inDist)) {
      return { unchanged: true };
    }
    const lookup = files.find(inDist);
    if (lookup === undefined || !("found" in lookup)) return undefined;
    // The hash goes into the target as written, so its encoding, and whether
    // it is relative, stay as they are.
    const extension = posix.extname(below);
    return {
      found: lookup.found,
      before: `${rootRelative ? basePath : ""}${below.slice(0, below.length - extension.length)}`,
      after: `${extension}${suffix}`,
    };
  };

  const inDist = inStatic.slice("static/".length);
  const found =
    lookUp(inDist, rootRelative ? written.slice(1) : written) ??
    withoutBasePath();
  if (found !== undefined) return found;

  const lookup = files.find(inDist);
  if (lookup !== undefined && "caseOf" in lookup) {
    const named = rootRelative
      ? `/${lookup.caseOf}`
      : posix.relative(from, lookup.caseOf);
    return {
      problem: `This stylesheet refers to \`${path}\`, but there is no such file in \`static/\`.`,
      hint: `There is \`${named}\`, which differs in case. Linux treats them as different files, so refer to it as it is named.`,
    };
  }
  return {
    problem: `This stylesheet refers to \`${path}\`, but there is no such file in \`static/\`.`,
  };
}

function isLeftOut(path: string, leftOut: string[]): boolean {
  const normalized = path.normalize("NFC");
  return leftOut.some((left) => {
    const folder = left.normalize("NFC");
    return normalized === folder || normalized.startsWith(`${folder}/`);
  });
}
