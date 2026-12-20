import { describe, expect, test } from "bun:test";

import { rappelPoses, type Drop } from "./rappel";

const DROP: Drop = {
  knot: { x: 10, y: -8 },
  landed: { x: 10, y: 18 },
  above: 40,
  way: 1,
};

const rounded = (value: number): number => Math.round(value * 100) / 100;

describe("Tendy rappels from under its bubble onto its corner", () => {
  test("it starts tucked above the knot with no vine out", () => {
    const first = rappelPoses(DROP, 48, 900)[0]!;
    expect({
      x: first.hand.x,
      y: first.hand.y,
      length: first.length,
      tilt: first.tilt,
    }).toEqual({ x: 10, y: -48, length: 0, tilt: 0 });
  });

  test("it lands on its spot, upright, hanging straight down", () => {
    const last = rappelPoses(DROP, 48, 900).at(-1)!;
    expect({
      x: rounded(last.hand.x),
      y: rounded(last.hand.y),
      tilt: last.tilt,
      angle: last.angle,
      length: rounded(last.length),
    }).toEqual({ x: 10, y: 18, tilt: 0, angle: 0, length: 26 });
  });

  test("on the way down it swings out the way it is told and leans into its vine", () => {
    const sideOf = (way: 1 | -1) =>
      rappelPoses({ ...DROP, landed: { x: 10, y: 120 }, way }, 48, 900).slice(
        1,
        -1,
      );
    expect([
      sideOf(1).some((pose) => pose.hand.x > 10.5),
      sideOf(-1).some((pose) => pose.hand.x < 9.5),
    ]).toEqual([true, true]);
    expect(sideOf(1).some((pose) => pose.tilt > 8)).toBe(true);
  });

  test("the vine is never paid out shorter than nothing", () => {
    expect(rappelPoses(DROP, 48, 900).every((pose) => pose.length >= 0)).toBe(
      true,
    );
  });
});
