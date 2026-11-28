import { describe, expect, test } from "bun:test";
import { createTimings, formatTimings } from "../src/timings";

describe("createTimings", () => {
  test("measures each step from the end of the previous one", () => {
    const clock = [0, 40, 100, 107];
    const timings = createTimings(() => clock.shift() ?? 0);
    timings.step("Read");
    timings.step("Compile");
    timings.step("Render");
    expect(timings.entries()).toEqual([
      { name: "Read", ms: 40 },
      { name: "Compile", ms: 60 },
      { name: "Render", ms: 7 },
    ]);
  });

  test("has no entries before the first step", () => {
    expect(createTimings(() => 0).entries()).toEqual([]);
  });
});

describe("formatTimings", () => {
  test("pads names, right-aligns times and adds the total", () => {
    expect(
      formatTimings([
        { name: "Read content", ms: 12.4 },
        { name: "Compile Elm", ms: 765.2 },
        { name: "Render", ms: 3.6 },
      ]),
    ).toEqual([
      "Read content   12 ms",
      "Compile Elm   765 ms",
      "Render          4 ms",
      "Total         781 ms",
    ]);
  });
});
