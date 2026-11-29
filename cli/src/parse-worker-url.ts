/**
 * Where the Markdown parsing worker's module is: next to this file. Both sit
 * at the top of `src/`, next to `index.ts`, so the same relative path also
 * holds in a standalone binary, which embeds the worker at the root of its
 * files and gives every bundled module that root's `import.meta.url`.
 */
export function parseWorkerUrl(moduleUrl = import.meta.url): URL {
  return new URL("./parse-worker.ts", moduleUrl);
}
