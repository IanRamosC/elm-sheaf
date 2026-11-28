/** How long one stage of a build took. */
export type TimingEntry = { name: string; ms: number };

/** Records the steps of a build, each lasting until the next `step` call. */
export type Timings = {
  /** Closes the step that began at the previous call, or at creation, and names it. */
  step(name: string): void;
  entries(): TimingEntry[];
};

export function createTimings(
  now: () => number = () => performance.now(),
): Timings {
  const entries: TimingEntry[] = [];
  let started = now();
  return {
    step(name) {
      const ended = now();
      entries.push({ name, ms: ended - started });
      started = ended;
    },
    entries: () => [...entries],
  };
}

/** One line per step and a `Total`, with the names padded and the times right-aligned. */
export function formatTimings(entries: TimingEntry[]): string[] {
  const rows = [
    ...entries.map(({ name, ms }) => [name, Math.round(ms)] as const),
    [
      "Total",
      Math.round(entries.reduce((sum, { ms }) => sum + ms, 0)),
    ] as const,
  ];
  const nameWidth = Math.max(...rows.map(([name]) => name.length));
  const timeWidth = Math.max(...rows.map(([, ms]) => String(ms).length));
  return rows.map(
    ([name, ms]) =>
      `${name.padEnd(nameWidth)}  ${String(ms).padStart(timeWidth)} ms`,
  );
}
