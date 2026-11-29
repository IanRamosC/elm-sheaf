/**
 * A worker of the parsing pool in `pool.ts`: it parses each batch of
 * documents it is sent and answers with their results, in the same order.
 */
import { parseMarkdown } from "./parse";
import type { ParseBatch, ParsedBatch } from "./pool";

declare const self: Worker;

self.onmessage = ({ data }: MessageEvent<ParseBatch>) => {
  const answer: ParsedBatch = {
    batch: data.batch,
    results: data.documents.map(parseMarkdown),
  };
  self.postMessage(answer);
};
