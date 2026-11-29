// A parse worker that exits successfully on the first batch, without
// answering it, and never answers the others.
self.onmessage = ({ data }: MessageEvent<{ batch: number }>) => {
  if (data.batch === 0) process.exit(0);
};
