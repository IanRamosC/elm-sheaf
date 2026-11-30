import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type MarkdownSource, parseMarkdown } from "../../src/markdown/parse";
import { defaultPoolSize, parseAll } from "../../src/markdown/pool";
import { parseWorkerUrl } from "../../src/parse-worker-url";

const WORKERS = join(import.meta.dir, "workers");

function workerAt(name: string): URL {
  return pathToFileURL(join(WORKERS, name));
}

function source(n: number, body: string): MarkdownSource {
  return {
    sourcePath: `content/posts/post-${n}.md`,
    bodyStartLine: 5,
    body,
  };
}

/** 50 documents with a little of everything, two of them with errors at known places. */
function documents(): MarkdownSource[] {
  return Array.from({ length: 50 }, (_, n) => {
    if (n === 17) return source(n, "Fine so far.\n\n<div>raw</div>\n");
    if (n === 41) return source(n, "# Title\n\n::youtube[label]{id=1 id=2}\n");
    return source(
      n,
      `# Post ${n}\n\nSome *words* and a [link](https://example.com/${n}).\n\n` +
        `:::note{.wide}\nInside.\n:::\n\n| a | b |\n|---|--:|\n| ${n} | x |\n\n` +
        '```elm {1}\nmain = text "hi"\n```\n\n- [x] done\n- [ ] not yet[^1]\n\n[^1]: A note.\n',
    );
  });
}

/** Every `Worker` started while a test runs, so it can check they were all stopped. */
const started: Worker[] = [];
const closed = new Set<Worker>();
const RealWorker = globalThis.Worker;

/** When set, starting the worker after this many fails. */
let failAfter: number | undefined;

globalThis.Worker = class extends RealWorker {
  constructor(...args: ConstructorParameters<typeof Worker>) {
    if (started.length === failAfter) {
      throw new Error("no more workers, on purpose");
    }
    super(...args);
    started.push(this);
    this.addEventListener("close", () => closed.add(this));
  }
};

afterEach(() => {
  started.length = 0;
  closed.clear();
  failAfter = undefined;
});

afterAll(() => {
  globalThis.Worker = RealWorker;
});

/** Resolves once every worker started so far has closed, or fails after a second. */
async function allClosed(): Promise<void> {
  const deadline = Date.now() + 1000;
  while (started.some((worker) => !closed.has(worker))) {
    if (Date.now() > deadline) throw new Error("a worker is still running");
    await Bun.sleep(5);
  }
}

describe("parseAll", () => {
  test("gives the results of parsing each document in turn, through the pool", async () => {
    const all = documents();
    const pooled = await parseAll(all, {
      threshold: 0,
      size: 4,
      worker: parseWorkerUrl(),
    });
    expect(started).toHaveLength(4);
    expect(pooled).toStrictEqual(all.map(parseMarkdown));
    const failures = pooled.flatMap((result, n) =>
      result.problems.length === 0 ? [] : [n],
    );
    expect(failures).toEqual([17, 41]);
    await allClosed();
  });

  test("parses with a pool again after one has finished, as each rebuild of `sheaf dev` does", async () => {
    const all = documents();
    const options = { threshold: 0, size: 3, worker: parseWorkerUrl() };
    const first = await parseAll(all, options);
    await allClosed();
    const second = await parseAll(all, options);
    await allClosed();
    expect(started).toHaveLength(6);
    expect(second).toStrictEqual(first);
  });

  test("parses a small site on this thread", async () => {
    const all = documents().slice(0, 3);
    expect(await parseAll(all)).toStrictEqual(all.map(parseMarkdown));
    expect(started).toEqual([]);
  });

  test("parses on this thread when the pool would have one worker", async () => {
    const all = documents();
    const parsed = await parseAll(all, {
      threshold: 0,
      size: 1,
      worker: parseWorkerUrl(),
    });
    expect(parsed).toStrictEqual(all.map(parseMarkdown));
    expect(started).toEqual([]);
  });

  test("gives an empty site no workers", async () => {
    expect(
      await parseAll([], { threshold: 0, size: 4, worker: parseWorkerUrl() }),
    ).toEqual([]);
    expect(started).toEqual([]);
  });

  const failures = [
    [
      "throws",
      "throws.ts",
      /A Markdown parsing worker failed:[\s\S]*thrown on purpose/,
    ],
    [
      "sends something it cannot copy",
      "unclonable.ts",
      /A Markdown parsing worker failed:[\s\S]*DataCloneError/,
    ],
    [
      "exits with an error code",
      "exits.ts",
      /A Markdown parsing worker stopped \(exit code 3\) before it had finished/,
    ],
    [
      "exits with code 0 before answering",
      "exits-cleanly.ts",
      /A Markdown parsing worker stopped \(exit code 0\) before it had finished/,
    ],
  ] as const;

  for (const [what, file, message] of failures) {
    test(`fails the parse and stops every worker when one ${what}`, async () => {
      const parsing = parseAll(documents(), {
        threshold: 0,
        size: 4,
        worker: workerAt(file),
      });
      await expect(parsing).rejects.toThrow(message);
      expect(started).toHaveLength(4);
      await allClosed();
    });
  }

  test("stops the workers already started when the next one can't start", async () => {
    failAfter = 2;
    const parsing = parseAll(documents(), {
      threshold: 0,
      size: 4,
      worker: parseWorkerUrl(),
    });
    await expect(parsing).rejects.toThrow("no more workers, on purpose");
    expect(started).toHaveLength(2);
    await allClosed();
  });
});

describe("parseWorkerUrl", () => {
  test("from source, is the worker next to it, which exists", () => {
    expect(
      parseWorkerUrl("file:///home/me/sheaf/cli/src/parse-worker-url.ts").href,
    ).toBe("file:///home/me/sheaf/cli/src/parse-worker.ts");
    expect(existsSync(fileURLToPath(parseWorkerUrl()))).toBe(true);
  });

  test("in a standalone binary, is at the root of the embedded files", () => {
    expect(parseWorkerUrl("file:///$bunfs/root/sheaf-darwin-arm64").href).toBe(
      "file:///$bunfs/root/parse-worker.ts",
    );
    expect(
      parseWorkerUrl("file:///B:/~BUN/root/sheaf-windows-x64.exe").href,
    ).toBe("file:///B:/~BUN/root/parse-worker.ts");
  });
});

describe("defaultPoolSize", () => {
  test("leaves a core for the main thread, and uses at most 4", () => {
    expect(defaultPoolSize(1)).toBe(1);
    expect(defaultPoolSize(2)).toBe(1);
    expect(defaultPoolSize(4)).toBe(3);
    expect(defaultPoolSize(5)).toBe(4);
    expect(defaultPoolSize(16)).toBe(4);
  });
});
