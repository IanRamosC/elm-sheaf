import packageJson from "../../package.json";
import type { Diagnostic } from "../diagnostics/diagnostic";
import { err, ok, type Result } from "../result";
import { PROTOCOL_VERSION } from "./protocol";

const SUPPORTED_MAJOR = 1;

/**
 * The oldest version of the Elm package that speaks `PROTOCOL_VERSION`. Raise
 * it, to the version of the Elm package that ships the new protocol, whenever
 * the protocol changes.
 */
export const OLDEST_ELM_PACKAGE = "1.0.0";

/**
 * The Elm package every site needs, and the versions this CLI works with: from
 * the oldest one that speaks its protocol up to the next major. The range text
 * is built from those two, so it cannot differ from the check.
 */
export const SUPPORTED_ELM_PACKAGE = {
  name: "ianramosc/elm-sheaf",
  range: `${OLDEST_ELM_PACKAGE} <= v < ${SUPPORTED_MAJOR + 1}.0.0`,
};

export const GETTING_STARTED_URL =
  "https://ianramosc.github.io/elm-sheaf/guide/getting-started/";

/** Where a site gets the Elm package: a published version, or a clone of the repository. */
export type ElmPackage =
  | { kind: "published"; version: string }
  | { kind: "local" };

/**
 * Checks that a site gets the Sheaf Elm package exactly once, at a version
 * this CLI supports: either as a dependency or, for a clone of the repository,
 * as a source directory holding `Sheaf.elm`. `hasLocalSheaf` receives a
 * source directory as written in `elm.json`.
 */
export function checkElmPackage(
  elmJson: string,
  hasLocalSheaf: (sourceDirectory: string) => boolean,
): Result<ElmPackage, Diagnostic[]> {
  const parsed = parseElmJson(elmJson);
  if (!parsed.ok) return parsed;
  const { version, sourceDirectories } = parsed.value;
  const isLocal = sourceDirectories.some(hasLocalSheaf);

  if (version === undefined) {
    return isLocal ? ok({ kind: "local" }) : err([missing()]);
  }
  if (isLocal) return err([twice()]);
  return isSupported(version, OLDEST_ELM_PACKAGE)
    ? ok({ kind: "published", version })
    : err([unsupported(version)]);
}

type ElmJson = { version: string | undefined; sourceDirectories: string[] };

function parseElmJson(text: string): Result<ElmJson, Diagnostic[]> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return err([badElmJson(`This file is not valid JSON: ${reason}`)]);
  }
  if (!isRecord(json)) {
    return err([
      badElmJson("The top level of this file must be a JSON object."),
    ]);
  }
  const dependencies = isRecord(json.dependencies) ? json.dependencies : {};
  const direct = isRecord(dependencies.direct) ? dependencies.direct : {};
  const version = direct[SUPPORTED_ELM_PACKAGE.name];
  if (version !== undefined && typeof version !== "string") {
    return err([
      badElmJson(
        `The version of ${SUPPORTED_ELM_PACKAGE.name} must be a string.`,
      ),
    ]);
  }
  const directories = json["source-directories"];
  return ok({
    version,
    sourceDirectories: Array.isArray(directories)
      ? directories.filter((entry) => typeof entry === "string")
      : [],
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type Version = [major: number, minor: number, patch: number];

function parseVersion(version: string): Version | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match
    ? [Number(match[1]), Number(match[2]), Number(match[3])]
    : undefined;
}

/**
 * Whether `version` is of the supported major and not older than `oldest`.
 * Compares `MAJOR.MINOR.PATCH` numerically, so `1.10.0` is not below `1.9.0`.
 */
export function isSupported(version: string, oldest: string): boolean {
  const parsed = parseVersion(version);
  const floor = parseVersion(oldest);
  if (parsed === undefined || floor === undefined) return false;
  if (parsed[0] !== SUPPORTED_MAJOR) return false;
  const [major, minor, patch] = parsed;
  const [floorMajor, floorMinor, floorPatch] = floor;
  if (major !== floorMajor) return major > floorMajor;
  if (minor !== floorMinor) return minor > floorMinor;
  return patch >= floorPatch;
}

function badElmJson(message: string): Diagnostic {
  return { severity: "error", title: "BAD ELM JSON", message };
}

function unsupported(version: string): Diagnostic {
  return {
    severity: "error",
    title: "UNSUPPORTED SHEAF VERSION",
    message: `elm.json depends on ${SUPPORTED_ELM_PACKAGE.name} ${version}, but this CLI supports ${SUPPORTED_ELM_PACKAGE.range}.`,
    hint: `Run \`elm install ${SUPPORTED_ELM_PACKAGE.name}\` after editing elm.json, or install a CLI that supports ${version}.`,
  };
}

function missing(): Diagnostic {
  return {
    severity: "error",
    title: "SHEAF PACKAGE MISSING",
    message: `elm.json has no ${SUPPORTED_ELM_PACKAGE.name} dependency, and none of its source-directories holds Sheaf.elm.`,
    hint: `Run \`elm install ${SUPPORTED_ELM_PACKAGE.name}\`.`,
  };
}

function twice(): Diagnostic {
  return {
    severity: "error",
    title: "SHEAF PACKAGE TWICE",
    message: `elm.json depends on ${SUPPORTED_ELM_PACKAGE.name} and also lists a source directory that holds Sheaf.elm, so Elm would find every Sheaf module twice.`,
    hint: `Remove the Sheaf repository's \`src\` from \`source-directories\`, or remove the \`${SUPPORTED_ELM_PACKAGE.name}\` dependency.`,
  };
}

/**
 * The Elm worker and this CLI speak different protocols. Which one to upgrade
 * follows from the worker's version: a newer one means the CLI is the old
 * side. A worker with no version predates the field, so it is the old one.
 */
export function versionMismatch(
  workerProtocol: unknown,
  elmPackage: ElmPackage,
): Diagnostic {
  const title = "UNSUPPORTED SHEAF VERSION";
  const cli = `elm-sheaf ${packageJson.version}`;
  if (typeof workerProtocol === "number" && workerProtocol > PROTOCOL_VERSION) {
    return {
      severity: "error",
      title,
      message: `This site's ${SUPPORTED_ELM_PACKAGE.name} is newer than this CLI, ${cli}.`,
      hint: `Install a newer elm-sheaf CLI, as ${GETTING_STARTED_URL} describes.`,
    };
  }
  if (elmPackage.kind === "local") {
    return {
      severity: "error",
      title,
      message: `The clone of elm-sheaf in this site's elm.json is older than this CLI, ${cli}.`,
      hint: "Update your clone of elm-sheaf.",
    };
  }
  return {
    severity: "error",
    title,
    message: `elm.json depends on ${SUPPORTED_ELM_PACKAGE.name} ${elmPackage.version}, which is too old for this CLI, ${cli}.`,
    // `elm install` leaves a package elm.json already has at its version.
    hint: `Raise the version of ${SUPPORTED_ELM_PACKAGE.name} in elm.json to the newest ${SUPPORTED_MAJOR}.x release.`,
  };
}
