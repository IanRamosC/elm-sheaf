import { execFile } from "node:child_process";
import { access, constants, readFile, rename, rm } from "node:fs/promises";
import { delimiter, join, relative } from "node:path";
import type { Diagnostic, Span } from "../diagnostics/diagnostic";
import { ELM_NPM_VERSION } from "../init/project-files";
import { err, ok, type Result } from "../result";
import {
  type CompileSlot,
  cachedOutput,
  compileSlot,
  fingerprint,
  removeRecord,
  saveRecord,
} from "./compile-cache";
import { elmVersion } from "./elm-version";

const REQUIRED_ELM_VERSION = "0.19.3";
const INSTALL_HINT = `Install Elm ${REQUIRED_ELM_VERSION}: npm install --save-dev elm@${ELM_NPM_VERSION}`;
const ENTRY_POINT = ".sheaf/gen/SheafMain.elm";
// `elm make` names its output by extension, so the temporary name keeps `.js`.
const TEMPORARY_OUTPUT = `.sheaf/site.${process.pid}.tmp.js`;

/** The Elm compiler Sheaf found, and the version it reported. */
export type Elm = { path: string; version: string };

type Execution = { exitCode: number; stdout: string; stderr: string };

/** Sheaf's GHC runtime options for Elm: a 16 MB allocation area on each core. */
const ELM_RTS_OPTIONS = "-A16m";

/**
 * Elm 0.19.3 asks the GHC runtime for a 128 MB allocation area on every core
 * (`-A128m` with `-N`), and on a machine with many cores setting up that
 * memory takes longer than a site's whole compile. A smaller area starts
 * quickly and still leaves a large Elm codebase few collections to run.
 * Options already in `GHCRTS` come after Sheaf's, so they still win.
 */
function elmEnvironment(): NodeJS.ProcessEnv {
  const own = process.env.GHCRTS;
  return {
    ...process.env,
    GHCRTS:
      own === undefined || own === ""
        ? ELM_RTS_OPTIONS
        : `${ELM_RTS_OPTIONS} ${own}`,
  };
}

/**
 * What an Elm built without RTS options writes before anything else when
 * `GHCRTS` is set: a warning, which may follow the program's name, and a
 * second line telling how to link it.
 */
const IGNORED_GHCRTS_WARNING =
  /^(?:[^\n:]*: )?Warning: Ignoring GHCRTS variable as RTS options are disabled\.\r?\n(?:[ \t]+Link with -rtsopts to enable them\.\r?\n)?/;

/**
 * Runs Elm without a shell, except the `cmd.exe` a batch file needs; a
 * non-zero exit is a result, not an exception.
 */
function run(
  program: string,
  args: string[],
  workingDirectory: string,
): Promise<Execution> {
  const [file, fileArgs, verbatim] = isBatchFile(program)
    ? batchCommand(program, args)
    : [program, args, false];
  return new Promise((resolve, reject) => {
    execFile(
      file,
      fileArgs,
      {
        cwd: workingDirectory,
        env: elmEnvironment(),
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        windowsVerbatimArguments: verbatim,
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ exitCode: 0, stdout, stderr });
        } else if (typeof error.code === "number") {
          resolve({ exitCode: error.code, stdout, stderr });
        } else {
          reject(error);
        }
      },
    );
  });
}

function isBatchFile(program: string): boolean {
  return /\.(cmd|bat)$/i.test(program);
}

/**
 * Windows starts a batch file, such as npm's `elm.cmd`, only through
 * `cmd.exe`, and `execFile` quotes arguments by rules `cmd.exe` doesn't
 * follow. So the command line is built here and passed as it is: every part
 * in double quotes, which keeps spaces and `&`, `|`, `<`, `>` and `^`
 * literal, all inside one more pair that `/s` strips. `/d` skips AutoRun
 * commands. A `%` would still expand, but Sheaf's arguments have none.
 */
function batchCommand(
  program: string,
  args: string[],
): [string, string[], boolean] {
  const line = [program, ...args].map((part) => `"${part}"`).join(" ");
  return [
    process.env.ComSpec ?? "cmd.exe",
    ["/d", "/s", "/c", `"${line}"`],
    true,
  ];
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function firstExecutable(
  candidates: string[],
): Promise<string | undefined> {
  for (const candidate of candidates) {
    if (await isExecutable(candidate)) return candidate;
  }
  return undefined;
}

/**
 * The names `elm` goes by. On Windows a program needs an extension, and npm
 * puts a shell script for Unix, with none, next to `elm.cmd`.
 */
const ELM_NAMES =
  process.platform === "win32" ? ["elm.exe", "elm.cmd"] : ["elm"];

/**
 * Finds Elm 0.19.3, looking for the site's own copy in `node_modules/.bin`
 * before `PATH` (`options.path` stands in for it, so tests need not change
 * the environment).
 */
export async function findElm(
  siteRoot: string,
  options: { path?: string } = {},
): Promise<Result<Elm, Diagnostic[]>> {
  const searchPath = options.path ?? process.env.PATH ?? "";
  const directories = [
    join(siteRoot, "node_modules/.bin"),
    ...searchPath.split(delimiter).filter((directory) => directory !== ""),
  ];
  const found = await firstExecutable(
    directories.flatMap((directory) =>
      ELM_NAMES.map((name) => join(directory, name)),
    ),
  );
  if (found === undefined) {
    return err([
      {
        severity: "error",
        title: "ELM NOT FOUND",
        message:
          "Sheaf compiles templates with Elm, but there is no `elm` in node_modules/.bin or on your PATH.",
        hint: INSTALL_HINT,
      },
    ]);
  }

  const version = await elmVersion(siteRoot, found, async () => {
    const { stdout } = await run(found, ["--version"], siteRoot);
    return stdout.trim();
  });
  if (version !== REQUIRED_ELM_VERSION) {
    return err([
      {
        severity: "error",
        title: "WRONG ELM VERSION",
        message: `Sheaf needs Elm ${REQUIRED_ELM_VERSION}, but ${found} is version ${version}.`,
        hint: INSTALL_HINT,
      },
    ]);
  }
  return ok({ path: found, version });
}

/** Elm writes messages as plain strings mixed with styled `{ string, … }` objects. */
function messageText(message: unknown): string {
  if (!Array.isArray(message)) return "";
  return message
    .map((part: unknown) =>
      typeof part === "string"
        ? part
        : ((part as { string?: string }).string ?? ""),
    )
    .join("");
}

type ElmPosition = { line: number; column: number };
type ElmProblem = {
  title: string;
  message: unknown;
  region: { start: ElmPosition; end: ElmPosition };
};
type ElmReport =
  | {
      type: "compile-errors";
      errors: { path: string; problems: ElmProblem[] }[];
    }
  | { type: "error"; path: string | null; title: string; message: unknown };

/**
 * Elm's region end is already exclusive (a one-character `}` at column 9 ends
 * at column 10), which is the convention of our `Span`, so it is used as is.
 */
function spanOf({ start, end }: ElmProblem["region"]): Span {
  return { start, end };
}

function diagnosticsOf(report: ElmReport, siteRoot: string): Diagnostic[] {
  const relativePath = (path: string) =>
    relative(siteRoot, path).split("\\").join("/");
  if (report.type === "error") {
    return [
      {
        severity: "error",
        title: report.title,
        message: messageText(report.message),
        ...(report.path !== null && { sourcePath: relativePath(report.path) }),
      },
    ];
  }
  return report.errors.flatMap(({ path, problems }) =>
    problems.map((problem) => ({
      severity: "error" as const,
      title: problem.title,
      message: messageText(problem.message),
      sourcePath: relativePath(path),
      span: spanOf(problem.region),
      excerpt: false as const,
    })),
  );
}

/** Reads the compiled JavaScript and renames it to the slot's output, leaving no temporary file behind. */
async function moveIntoPlace(
  siteRoot: string,
  slot: CompileSlot,
): Promise<string> {
  const temporary = join(siteRoot, TEMPORARY_OUTPUT);
  try {
    const code = await readFile(temporary, "utf8");
    await rename(temporary, join(siteRoot, slot.output));
    return code;
  } finally {
    await rm(temporary, { force: true });
  }
}

/**
 * Records a compile only if the files still have the fingerprint taken before
 * it: one that changed while Elm read them may not match what Elm compiled.
 * Only an edit and its exact revert, both during one compile, go unnoticed.
 * A record that can't be written costs the next build a compile, so it is
 * not an error.
 */
async function recordCompile(
  siteRoot: string,
  slot: CompileSlot,
  before: string,
  options: { elm: Elm; optimize: boolean },
  code: string,
): Promise<void> {
  const after = await fingerprint(siteRoot, {
    elmVersion: options.elm.version,
    optimize: options.optimize,
  });
  if (after !== before) return;
  try {
    await saveRecord(siteRoot, slot, before, code);
  } catch {
    // The next build compiles again.
  }
}

/**
 * Compiles the generated entry point with `elm`, returning the JavaScript.
 * `--optimize` is for `build`; `dev` leaves it off, and each setting keeps
 * its own compiled site. When nothing Elm reads has changed since the last
 * successful compile with the same setting, it returns that compile's output
 * instead, with `cached` set. The code is returned rather than a path so
 * that what runs is what was checked, even if another build replaces the
 * compiled site meanwhile.
 */
export async function compileElm(
  siteRoot: string,
  options: { elm: Elm; optimize: boolean },
): Promise<Result<{ code: string; cached: boolean }, Diagnostic[]>> {
  const slot = compileSlot(options.optimize);
  const currentFingerprint = await fingerprint(siteRoot, {
    elmVersion: options.elm.version,
    optimize: options.optimize,
  });
  if (currentFingerprint !== undefined) {
    const code = await cachedOutput(siteRoot, slot, currentFingerprint);
    if (code !== undefined) return ok({ code, cached: true });
  }

  // `elm make` leaves the old output in place when it fails; remove it, and
  // the record of it, first so nothing can run a site that no longer matches
  // its source. The other setting's slot is not touched.
  await removeRecord(siteRoot, slot);
  await rm(join(siteRoot, slot.output), { force: true });
  const args = [
    "make",
    ENTRY_POINT,
    "--output",
    TEMPORARY_OUTPUT,
    "--report=json",
    ...(options.optimize ? ["--optimize"] : []),
  ];
  const { exitCode, stderr } = await run(options.elm.path, args, siteRoot);
  if (exitCode === 0) {
    const code = await moveIntoPlace(siteRoot, slot);
    if (currentFingerprint !== undefined) {
      await recordCompile(siteRoot, slot, currentFingerprint, options, code);
    }
    return ok({ code, cached: false });
  }
  await rm(join(siteRoot, TEMPORARY_OUTPUT), { force: true });

  const output = stderr.replace(IGNORED_GHCRTS_WARNING, "");
  let report: ElmReport;
  try {
    report = JSON.parse(output);
  } catch {
    return err([
      {
        severity: "error",
        title: "ELM COMPILER FAILED",
        message: output.trim() || `elm make exited with code ${exitCode}.`,
      },
    ]);
  }
  return err(diagnosticsOf(report, siteRoot));
}
