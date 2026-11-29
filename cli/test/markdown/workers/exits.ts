// A parse worker that exits with an error code on the first batch, and never
// answers the others.
self.onmessage = ({ data }: MessageEvent<{ batch: number }>) => {
  if (data.batch === 0) process.exit(3);
};
