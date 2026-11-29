// A parse worker with a bug: it throws on the first batch, and never answers
// the others, so only stopping it ends them.
self.onmessage = ({ data }: MessageEvent<{ batch: number }>) => {
  if (data.batch === 0) throw new Error("thrown on purpose");
};
