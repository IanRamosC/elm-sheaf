// A parse worker that answers the first batch with something `postMessage`
// cannot copy, and never answers the others.
self.onmessage = ({ data }: MessageEvent<{ batch: number }>) => {
  if (data.batch === 0)
    postMessage({ batch: 0, results: [() => "a function"] });
};
