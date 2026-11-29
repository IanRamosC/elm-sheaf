import type { Diagnostic } from "../diagnostics/diagnostic";
import type { Result } from "../result";
import { type MarkdownSource, parseMarkdown } from "./parse";
import type { Node } from "./tree";

type Parsed = Result<Node, Diagnostic[]>;

/** What the pool sends a worker: some consecutive documents, numbered from 0 in document order. */
export type ParseBatch = { batch: number; documents: MarkdownSource[] };

/** What a worker answers: the result of each document of the batch, in order. */
export type ParsedBatch = { batch: number; results: Parsed[] };

export type ParsePool = {
  /** A site with fewer documents is parsed on the main thread. */
  threshold: number;
  /** How many workers parse at once; with fewer than 2, the main thread parses. */
  size: number;
  /** The worker's module. */
  worker: URL;
};

/**
 * Below this many documents, starting the workers costs more than parsing in
 * parallel saves.
 */
export const PARSE_WORKER_THRESHOLD = 200;

/** Each worker is sent this many batches, so one that is given longer documents holds up the rest less. */
const BATCHES_PER_WORKER = 4;

/**
 * One core for each worker, less the main thread's, and at most 4: more
 * parse a 4000-document site little faster, and make a 300-document build
 * slower.
 */
export function defaultPoolSize(cores = navigator.hardwareConcurrency): number {
  return Math.max(1, Math.min(4, cores - 1));
}

/**
 * Where the worker's module is. From source, it is next to this file. A
 * standalone binary bundles every module into one, whose `import.meta.url`
 * is the root of the binary's embedded files (`/$bunfs/root/` and, on
 * Windows, `B:/~BUN/root/`), and embeds the worker under that root as
 * `markdown/parse-worker`, the path it has in `src/`.
 */
export function parseWorkerUrl(moduleUrl = import.meta.url): URL {
  const embedded = /^file:\/\/\/(\$bunfs|[A-Za-z]:\/~BUN)\//.test(moduleUrl);
  return new URL(
    embedded ? "./markdown/parse-worker.ts" : "./parse-worker.ts",
    moduleUrl,
  );
}

/**
 * `SHEAF_PARSE_WORKERS` sets the pool size, so that the binaries' smoke test
 * uses the pool even on a machine with two cores. It is for testing only.
 */
function poolSizeFromEnvironment(): number | undefined {
  const size = Number(process.env.SHEAF_PARSE_WORKERS);
  return Number.isInteger(size) && size > 0 ? size : undefined;
}

function defaultPool(): ParsePool {
  return {
    threshold: PARSE_WORKER_THRESHOLD,
    size: poolSizeFromEnvironment() ?? defaultPoolSize(),
    worker: parseWorkerUrl(),
  };
}

/**
 * Parses every document, giving the results in document order. A large site
 * is parsed by a pool of workers, started for this call and stopped before it
 * returns; the results are the same either way.
 */
export async function parseAll(
  documents: MarkdownSource[],
  pool: ParsePool = defaultPool(),
): Promise<Parsed[]> {
  if (
    documents.length === 0 ||
    documents.length < pool.threshold ||
    pool.size < 2
  ) {
    return documents.map(parseMarkdown);
  }
  return parseInWorkers(documents, pool);
}

/**
 * Hands the batches out one at a time, each to the next worker that is free.
 * A worker that fails, sends a message that can't be read, or stops before
 * every batch is parsed rejects the whole parse.
 */
async function parseInWorkers(
  documents: MarkdownSource[],
  { size, worker: module }: ParsePool,
): Promise<Parsed[]> {
  const batchSize = Math.ceil(documents.length / (size * BATCHES_PER_WORKER));
  const batches: MarkdownSource[][] = [];
  for (let start = 0; start < documents.length; start += batchSize) {
    // Only what the parse reads is copied to a worker.
    batches.push(
      documents
        .slice(start, start + batchSize)
        .map(({ body, bodyStartLine, sourcePath }) => ({
          body,
          bodyStartLine,
          sourcePath,
        })),
    );
  }
  const workers: Worker[] = [];
  const results: Parsed[][] = [];
  let sent = 0;
  let received = 0;

  try {
    // Started one at a time inside `try`, so the ones already started are
    // stopped if starting the next one throws.
    while (workers.length < Math.min(size, batches.length)) {
      workers.push(new Worker(module));
    }
    return await new Promise<Parsed[]>((resolve, reject) => {
      const sendNext = (worker: Worker) => {
        if (sent === batches.length) return;
        const message: ParseBatch = {
          batch: sent,
          documents: batches[sent] ?? [],
        };
        sent += 1;
        worker.postMessage(message);
      };
      for (const worker of workers) {
        worker.addEventListener(
          "message",
          ({ data }: MessageEvent<ParsedBatch>) => {
            results[data.batch] = data.results;
            received += 1;
            if (received === batches.length) resolve(results.flat());
            else sendNext(worker);
          },
        );
        worker.addEventListener("error", (event) =>
          reject(
            new Error(`A Markdown parsing worker failed: ${event.message}`),
          ),
        );
        worker.addEventListener("messageerror", () =>
          reject(
            new Error(
              "A Markdown parsing worker sent a message that could not be read",
            ),
          ),
        );
        // Bun gives `close` a `CloseEvent`, which its types leave out.
        worker.addEventListener("close", (event) =>
          reject(
            new Error(
              `A Markdown parsing worker stopped (exit code ${(event as CloseEvent).code}) before it had finished`,
            ),
          ),
        );
        sendNext(worker);
      }
    });
  } finally {
    for (const worker of workers) worker.terminate();
  }
}
