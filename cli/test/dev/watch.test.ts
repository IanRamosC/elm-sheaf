import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { rebuildQueue, watchedPaths, watchSite } from "../../src/dev/watch";

/** Longer than the debounce, so every change made before it has been reported. */
const SETTLE = 300;

let root: string;
const watchers: { close(): void }[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sheaf-watch-"));
  mkdirSync(join(root, "content"));
  mkdirSync(join(root, "src"));
});

afterEach(() => {
  for (const watcher of watchers.splice(0)) {
    watcher.close();
  }
  rmSync(root, { recursive: true, force: true });
});

function elmJson(sourceDirectories: string[]): string {
  return JSON.stringify({ "source-directories": sourceDirectories });
}

function sheafJson(
  grammars: Record<string, string>,
  themes: Record<string, string> = {},
): string {
  return JSON.stringify({
    siteUrl: "https://example.com/",
    highlight: { grammars, themes },
  });
}

/**
 * Starts watching the site once its watchers report changes. macOS reports
 * changes made a few milliseconds before a watcher starts, so the setup is
 * given time to fall out of that window first. A watcher also misses changes
 * until it is running, which can take a while on a busy machine, so the site
 * root and `content/` are each written to until a change is reported, and the
 * count starts after that. The start-up change every new watcher reports is
 * consumed first.
 */
async function watchCounting(): Promise<{ calls: () => number }> {
  await Bun.sleep(50);
  let calls = 0;
  watchers.push(watchSite(root, () => calls++));
  await waitUntil(() => calls === 1);
  await Bun.sleep(SETTLE);
  const elmJsonPath = join(root, "elm.json");
  const probes = [
    { path: elmJsonPath, text: readFileSync(elmJsonPath, "utf8") },
    { path: join(root, "content/.probe"), text: "" },
  ];
  for (const { path, text } of probes) {
    const before = calls;
    await writeUntilReported(path, text, () => calls > before);
    await Bun.sleep(SETTLE);
  }
  calls = 0;
  return { calls: () => calls };
}

async function waitUntil(condition: () => boolean): Promise<void> {
  const deadline = performance.now() + 2000;
  while (!condition()) {
    if (performance.now() > deadline) {
      throw new Error("Timed out waiting for a change to be reported");
    }
    await Bun.sleep(10);
  }
}

/**
 * Writes `text` to `path` until `reported` holds, for a watcher that may not be
 * running yet: one just started, or one opened for a folder that an earlier
 * change made the site read. A path that isn't watched at all is never
 * reported, and times out like `waitUntil`.
 */
async function writeUntilReported(
  path: string,
  text: string,
  reported: () => boolean,
): Promise<void> {
  const deadline = performance.now() + 2000;
  while (performance.now() < deadline) {
    writeFileSync(path, text);
    const retry = performance.now() + SETTLE;
    while (performance.now() < retry) {
      if (reported()) return;
      await Bun.sleep(10);
    }
  }
  throw new Error("Timed out waiting for a change to be reported");
}

describe("watchedPaths", () => {
  test("lists the site's inputs, without generated folders or duplicates", () => {
    const paths = watchedPaths(
      "/site",
      elmJson(["src", ".sheaf/gen", "../shared/src", "src"]),
      "{}",
    );

    expect(paths).toEqual([
      resolve("/site/content"),
      resolve("/site/static"),
      resolve("/site/sheaf.json"),
      resolve("/site/elm.json"),
      resolve("/site/src"),
      resolve("/shared/src"),
    ]);
  });

  test("keeps the site root as a source directory", () => {
    expect(watchedPaths("/site", elmJson(["."]), "{}")).toContain(
      resolve("/site"),
    );
  });

  test("lists the grammars and themes sheaf.json names", () => {
    const paths = watchedPaths(
      "/site",
      elmJson(["src"]),
      sheafJson({ nginx: "highlight/nginx.json" }, { mine: "mine.json" }),
    );

    expect(paths).toContain(resolve("/site/highlight/nginx.json"));
    expect(paths).toContain(resolve("/site/mine.json"));
  });
});

describe("watchSite", () => {
  test("reports one change after it starts, with nothing written", async () => {
    writeFileSync(join(root, "elm.json"), elmJson(["src"]));
    let calls = 0;
    watchers.push(watchSite(root, () => calls++));

    await waitUntil(() => calls === 1);
    await Bun.sleep(SETTLE);
    expect(calls).toBe(1);
  });

  test("reports one more change after elm.json reopens the watchers", async () => {
    writeFileSync(join(root, "elm.json"), elmJson(["src"]));
    mkdirSync(join(root, "lib"));
    const watcher = await watchCounting();

    writeFileSync(join(root, "elm.json"), elmJson(["src", "lib"]));
    await waitUntil(() => watcher.calls() === 2);
    await Bun.sleep(1000);
    expect(watcher.calls()).toBe(2);
  });

  test("reports nothing when closed before the start-up change", async () => {
    writeFileSync(join(root, "elm.json"), elmJson(["src"]));
    let calls = 0;
    const watcher = watchSite(root, () => calls++);
    watchers.push(watcher);

    await Bun.sleep(100);
    watcher.close();
    await Bun.sleep(700);
    expect(calls).toBe(0);
  });

  test("reports nothing after a folder comes and goes right after start", async () => {
    writeFileSync(join(root, "elm.json"), elmJson(["src"]));
    let calls = 0;
    const watcher = watchSite(root, () => calls++, {
      startupMilliseconds: 300,
    });
    watchers.push(watcher);

    mkdirSync(join(root, "static"));
    rmSync(join(root, "static"), { recursive: true });
    await Bun.sleep(50);
    watcher.close();
    await Bun.sleep(600);
    expect(calls).toBe(0);
  });

  test("reports two quick writes as one change", async () => {
    writeFileSync(join(root, "elm.json"), elmJson(["src"]));
    const watcher = await watchCounting();

    writeFileSync(join(root, "content/a.md"), "one");
    await Bun.sleep(10);
    writeFileSync(join(root, "content/a.md"), "two");
    await Bun.sleep(SETTLE);

    expect(watcher.calls()).toBe(1);
  });

  test("watches a folder created after it started", async () => {
    writeFileSync(join(root, "elm.json"), elmJson(["src"]));
    const watcher = await watchCounting();

    mkdirSync(join(root, "static"));
    await waitUntil(() => watcher.calls() === 2);
    await Bun.sleep(SETTLE);
    await writeUntilReported(
      join(root, "static/style.css"),
      "body{}",
      () => watcher.calls() >= 3,
    );
  });

  test("ignores generated folders when the site root is a source directory", async () => {
    writeFileSync(join(root, "elm.json"), elmJson(["."]));
    mkdirSync(join(root, ".sheaf/gen"), { recursive: true });
    mkdirSync(join(root, "elm-stuff"));
    const watcher = await watchCounting();

    writeFileSync(join(root, ".sheaf/gen/Content.elm"), "module Content");
    writeFileSync(join(root, "elm-stuff/lock"), "");
    await Bun.sleep(SETTLE);
    expect(watcher.calls()).toBe(0);

    writeFileSync(join(root, "Main.elm"), "module Main");
    await waitUntil(() => watcher.calls() === 1);
  });

  test("follows the source directories when elm.json changes", async () => {
    writeFileSync(join(root, "elm.json"), elmJson(["src"]));
    mkdirSync(join(root, "lib"));
    const watcher = await watchCounting();

    writeFileSync(join(root, "elm.json"), elmJson(["src", "lib"]));
    await waitUntil(() => watcher.calls() === 2);
    await Bun.sleep(SETTLE);
    await writeUntilReported(
      join(root, "lib/Extra.elm"),
      "module Extra",
      () => watcher.calls() >= 3,
    );
  });
});

describe("watchSite and the site's highlighting", () => {
  test("follows the grammar files that sheaf.json names", async () => {
    writeFileSync(join(root, "elm.json"), elmJson(["src"]));
    mkdirSync(join(root, "highlight"));
    writeFileSync(join(root, "highlight/toy.json"), "{}");
    writeFileSync(join(root, "sheaf.json"), sheafJson({}));
    const watcher = await watchCounting();

    writeFileSync(
      join(root, "sheaf.json"),
      sheafJson({ toy: "highlight/toy.json" }),
    );
    await waitUntil(() => watcher.calls() === 2);
    await Bun.sleep(SETTLE);
    await writeUntilReported(
      join(root, "highlight/toy.json"),
      '{"scopeName":"x"}',
      () => watcher.calls() >= 3,
    );
  });
});

describe("rebuildQueue", () => {
  test("runs at once when idle, and queues one run however many requests arrive during one", async () => {
    const finishers: (() => void)[] = [];
    let running = 0;
    let overlapped = false;
    const queue = rebuildQueue(
      async () => {
        running++;
        overlapped ||= running > 1;
        await new Promise<void>((done) => finishers.push(done));
        running--;
      },
      (error) => {
        throw error;
      },
    );

    queue.request();
    expect(finishers).toHaveLength(1);

    queue.request();
    queue.request();
    queue.request();
    expect(finishers).toHaveLength(1);

    finishers[0]?.();
    await waitUntil(() => finishers.length === 2);
    finishers[1]?.();
    await Bun.sleep(10);

    expect(finishers).toHaveLength(2);

    queue.request();
    expect(finishers).toHaveLength(3);
    finishers[2]?.();
    expect(overlapped).toBe(false);
  });

  test("reports a run that rejects and keeps running later requests", async () => {
    const errors: unknown[] = [];
    let runs = 0;
    const queue = rebuildQueue(
      async () => {
        runs++;
        if (runs === 1) throw new Error("disk full");
      },
      (error) => errors.push(error),
    );

    queue.request();
    await waitUntil(() => errors.length === 1);
    queue.request();
    await waitUntil(() => runs === 2);

    expect(errors).toEqual([new Error("disk full")]);
  });
});
