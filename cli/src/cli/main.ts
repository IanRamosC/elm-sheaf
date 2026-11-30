import { join } from "node:path";
import { parseArgs } from "node:util";
import packageJson from "../../package.json";
import { build } from "../build";
import { DEPLOY_WORKFLOW, initSite } from "../init/init";
import { suggestions } from "../suggest";
import { createTimings, formatTimings } from "../timings";
import { runDev } from "./dev";
import { nextSteps, runtimeOf } from "./next-steps";
import {
  pagesSummary,
  printDiagnostics,
  printErrorCount,
  renderDiagnostics,
  write,
} from "./report";
import { paint, supportsColour } from "./terminal";

const HELP = `Usage: sheaf <command> [options]

Commands:
  sheaf build [--drafts] [--site-url <url>] [--timings]   Render the site into dist/
  sheaf check [--drafts] [--site-url <url>] [--timings]   Run every build stage without writing dist/
  sheaf dev [--port <n>]                                  Serve the site with drafts, rebuilding on every change
  sheaf init <folder> [--local <path>]                    Create a site in an empty or new folder

Options:
  --drafts          Include drafts and documents dated in the future
  --site-url <url>  Use this siteUrl instead of the one in sheaf.json
  --timings         Show how long each build step took
  --port <n>        Serve on this port instead of the first free one from 4000
  --local <path>    Use a checkout of the Sheaf repository instead of the published packages
  -h, --help        Show this help
  -v, --version     Show the version
`;

const COMMANDS = ["build", "check", "dev", "init"];

const OPTIONS = {
  drafts: { type: "boolean" },
  "site-url": { type: "string" },
  port: { type: "string" },
  local: { type: "string" },
  timings: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

const BUILD_AND_CHECK = {
  commands: ["build", "check"],
  label: "`build` and `check`",
};

/** The commands that take each option that belongs to some, and how to say so. */
const OPTION_OWNERS: Record<string, { commands: string[]; label: string }> = {
  drafts: BUILD_AND_CHECK,
  "site-url": BUILD_AND_CHECK,
  timings: BUILD_AND_CHECK,
  port: { commands: ["dev"], label: "`sheaf dev`" },
  local: { commands: ["init"], label: "`sheaf init`" },
};

/** What a value for an option looks like, for the "needs a value" message. */
const VALUE_EXAMPLES: Record<string, string> = {
  "site-url": "--site-url https://example.com/",
  port: "--port 4000",
  local: "--local ../sheaf",
};

type Command = "build" | "check";

/** A mistake on the command line, in one line that names it. */
type UsageError = { usage: string };

/** What to run, once the options are known to belong to the command. */
type Invocation =
  | ({ command: Command } & CommandOptions)
  | { command: "dev"; port: number | undefined }
  | { command: "init"; folder: string; local: string | undefined };

/**
 * Runs the command line and returns the exit code: 0 success, 1 errors in the
 * site, 2 bad usage or a Bun older than `engines.bun` in package.json.
 */
export async function main(args: string[]): Promise<number> {
  if (args.length === 0) {
    process.stderr.write(HELP);
    return 2;
  }
  const parsed = parseArguments(args);
  if ("usage" in parsed) return usageError(parsed.usage);
  const { values, positionals } = parsed;

  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (values.version) {
    process.stdout.write(`${packageJson.version}\n`);
    return 0;
  }
  const invocation = invocationOf(positionals, values);
  if ("usage" in invocation) return usageError(invocation.usage);

  const unsupported = unsupportedBun(Bun.version, packageJson.engines.bun);
  if (unsupported !== undefined) {
    process.stderr.write(`${unsupported}\n`);
    return 2;
  }
  if (invocation.command === "dev") {
    return runDev(process.cwd(), invocation.port);
  }
  if (invocation.command === "init") {
    return runInit(invocation.folder, invocation.local);
  }
  return runCommand(invocation.command, invocation);
}

type Values = ReturnType<typeof parseStrictly>["values"];

/**
 * Matches the options to the command. `dev` always includes drafts and has
 * no siteUrl of its own to replace, so those options are mistakes there.
 */
function invocationOf(
  positionals: string[],
  values: Values,
): Invocation | UsageError {
  const [command, ...extra] = positionals;
  if (command === undefined) {
    return { usage: `Missing a command. ${commandList()}` };
  }
  if (!COMMANDS.includes(command)) return unknownCommand(command);

  for (const name of Object.keys(values)) {
    if (name === "help" || name === "version") continue;
    const owner = OPTION_OWNERS[name];
    if (owner === undefined || owner.commands.includes(command)) continue;
    return {
      usage:
        command === "dev" && name === "drafts"
          ? "`--drafts` is for `build` and `check`; `sheaf dev` always includes drafts."
          : `\`--${name}\` is for ${owner.label}.`,
    };
  }

  if (command === "init") {
    const [folder, ...more] = extra;
    if (folder === undefined) {
      return {
        usage:
          "`sheaf init` needs the folder to create the site in, such as `sheaf init my-blog`.",
      };
    }
    if (more.length > 0) {
      const given = [folder, ...more].map((name) => `\`${name}\``).join(", ");
      return {
        usage: `\`sheaf init\` takes one folder, but was given ${more.length + 1}: ${given}.`,
      };
    }
    return { command, folder, local: values.local };
  }
  if (extra.length > 0) {
    return {
      usage: `\`sheaf ${command}\` takes no folder; run it inside your site's folder.`,
    };
  }

  if (command === "dev") {
    const { port } = values;
    if (port === undefined) return { command, port };
    const parsed = parsePort(port);
    if (parsed === undefined) {
      return {
        usage: `\`--port\` must be a whole number from 1 to 65535, but was \`${port}\`.`,
      };
    }
    return { command, port: parsed };
  }
  return {
    command: command as Command,
    drafts: values.drafts === true,
    siteUrl: values["site-url"],
    timings: values.timings === true,
  };
}

function commandList(): string {
  const names = [...COMMANDS];
  const last = names.pop();
  return `The commands are ${names.join(", ")} and ${last}.`;
}

function unknownCommand(command: string): UsageError {
  const [closest] = suggestions(command, COMMANDS, 1);
  const hint =
    closest === undefined ? commandList() : `Did you mean \`${closest}\`?`;
  return { usage: `Unknown command \`${command}\`. ${hint}` };
}

function parseStrictly(args: string[]) {
  return parseArgs({ args, allowPositionals: true, options: OPTIONS });
}

function parseArguments(
  args: string[],
): ReturnType<typeof parseStrictly> | UsageError {
  try {
    return parseStrictly(args);
  } catch {
    return { usage: optionMistake(args) };
  }
}

/**
 * Says what is wrong with the options of a command line `parseArgs` refused.
 * Its errors carry only an English sentence, so the options are read again
 * as tokens, which are never refused, and the first bad one is described.
 */
function optionMistake(args: string[]): string {
  const { tokens = [] } = parseArgs({
    args,
    allowPositionals: true,
    options: OPTIONS,
    strict: false,
    tokens: true,
  });
  for (const token of tokens) {
    if (token.kind !== "option") continue;
    const { name, rawName, value, inlineValue } = token;
    const option = OPTIONS[name as keyof typeof OPTIONS];
    if (option === undefined) {
      const [closest] = suggestions(
        rawName,
        Object.keys(OPTIONS).map((known) => `--${known}`),
        1,
      );
      const hint = closest === undefined ? "" : ` Did you mean \`${closest}\`?`;
      return `Unknown option \`${rawName}\`.${hint}`;
    }
    if (option.type === "boolean" && inlineValue === true) {
      return `\`${rawName}\` takes no value.`;
    }
    if (
      option.type === "string" &&
      (value === undefined || (inlineValue === false && value.startsWith("-")))
    ) {
      return `\`${rawName}\` needs a value, such as \`${VALUE_EXAMPLES[name]}\`.`;
    }
  }
  return "The command line could not be read.";
}

/**
 * Explains why this Bun cannot run Sheaf, or gives `undefined` when it can.
 * Bun is a floor rather than an exact version: a newer Bun may encode images
 * differently, but their file names hash the Bun version, so it only renames
 * them.
 */
export function unsupportedBun(
  version: string,
  supported: string,
): string | undefined {
  if (Bun.semver.satisfies(version, supported)) return undefined;
  return `Sheaf needs Bun ${supported}, but this is Bun ${version}. Run \`bun upgrade\` to update it.`;
}

/** Port 0 lets the system pick one; only the tests use it, so the help doesn't mention it. */
function parsePort(text: string): number | undefined {
  const port = Number(text);
  return /^\d+$/.test(text) && port <= 65535 ? port : undefined;
}

function usageError(message: string): number {
  process.stderr.write(
    `${message}\nRun \`sheaf --help\` to see every command and option.\n`,
  );
  return 2;
}

const GUIDE_URL =
  "https://ianramosc.github.io/elm-sheaf/guide/getting-started/";

async function runInit(
  folder: string,
  local: string | undefined,
): Promise<number> {
  const colour = supportsColour();
  const result = await initSite(folder, {
    local,
    today: new Date().toISOString().slice(0, 10),
  });
  if (!result.ok) {
    const rendered = await renderDiagnostics(result.error, process.cwd());
    printDiagnostics(rendered, colour);
    printErrorCount(rendered, colour);
    return 1;
  }

  write(paint("green", `Created a site in ${folder}`, colour));
  if (local !== undefined) {
    write(
      `Left out ${DEPLOY_WORKFLOW}: a site made with --local can't build on a host until the packages are published.`,
    );
  }
  write("\nNext steps:");
  for (const step of nextSteps(folder, process.cwd(), runtimeOf(Bun.main))) {
    write(`  ${step}`);
  }
  write("\nEdit content/posts/welcome.md, then read the guide:");
  write(`  ${GUIDE_URL}`);
  return 0;
}

type CommandOptions = {
  drafts: boolean;
  siteUrl: string | undefined;
  timings: boolean;
};

async function runCommand(
  command: Command,
  { drafts, siteUrl, timings }: CommandOptions,
): Promise<number> {
  const siteRoot = process.cwd();
  const colour = supportsColour();
  const started = performance.now();
  const stepTimings = timings ? createTimings() : undefined;

  const result = await build(siteRoot, {
    mode: drafts ? "drafts" : "production",
    now: new Date(),
    output: command === "build" ? join(siteRoot, "dist") : undefined,
    optimize: true,
    ...(siteUrl === undefined ? {} : { siteUrl }),
    log: write,
    ...(stepTimings === undefined ? {} : { timings: stepTimings }),
  });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  if (result.ok) {
    printDiagnostics(
      await renderDiagnostics(result.value.warnings, siteRoot),
      colour,
    );
    const verb = command === "build" ? "Built" : "Checked";
    const { pages, redirects } = result.value;
    const summary = pagesSummary(pages, redirects);
    write(paint("green", `${verb} ${summary} in ${seconds}s`, colour));
    if (stepTimings) {
      write("");
      for (const line of formatTimings(stepTimings.entries())) write(line);
    }
    return 0;
  }

  const rendered = await renderDiagnostics(result.error, siteRoot);
  printDiagnostics(rendered, colour);
  printErrorCount(rendered, colour);
  return 1;
}
