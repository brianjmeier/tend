import { describe, expect, test } from "bun:test";

import {
  downTo,
  loweredTo,
  poseAt,
  rappelPoses,
  ropeAt,
  swayingAt,
  upFrom,
  type Drop,
  type Leg,
} from "./rappel";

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
      x: first.root.x,
      y: first.root.y,
      length: first.length,
      tilt: first.tilt,
    }).toEqual({ x: 10, y: -48, length: 0, tilt: 0 });
  });

  test("it lands on its spot, upright, hanging straight down", () => {
    const last = rappelPoses(DROP, 48, 900).at(-1)!;
    expect({
      x: rounded(last.root.x),
      y: rounded(last.root.y),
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
      sideOf(1).some((pose) => pose.root.x > 10.5),
      sideOf(-1).some((pose) => pose.root.x < 9.5),
    ]).toEqual([true, true]);
    expect(sideOf(1).some((pose) => pose.tilt > 8)).toBe(true);
  });

  test("the vine is never paid out shorter than nothing", () => {
    expect(rappelPoses(DROP, 48, 900).every((pose) => pose.length >= 0)).toBe(
      true,
    );
  });

  test("the leaves stay at the knot during a short diagonal drop without a last-frame jump", () => {
    const landed = { x: 29, y: 18 };
    const poses = rappelPoses({ ...DROP, landed }, 48, 900);
    for (const { root, length, angle } of poses) {
      if (length === 0) continue;
      expect(root.x - Math.sin(angle) * length).toBeCloseTo(DROP.knot.x);
      expect(root.y - Math.cos(angle) * length).toBeCloseTo(DROP.knot.y);
    }
    const before = poses.at(-2)!.root;
    expect(Math.hypot(landed.x - before.x, landed.y - before.y)).toBeLessThan(
      1,
    );
  });
});

const TOP = { x: 700, y: 0 };
const FLOOR = { x: 719, y: 840 };
const HANGS = 260;

const apart = (one: Leg, oneMs: number, two: Leg, twoMs: number) => {
  const before = poseAt(one, oneMs);
  const after = poseAt(two, twoMs);
  return {
    moved: Math.hypot(
      after.root.x - before.root.x,
      after.root.y - before.root.y,
    ),
    leant: Math.abs(after.tilt - before.tilt),
  };
};

describe("Tendy comes down from the top of the window on one rope", () => {
  const lowered = loweredTo(TOP, 60, HANGS, 800);
  const swaying = swayingAt(TOP, HANGS);

  test("it starts out of sight and slows to a stop where it hangs", () => {
    expect(lowered.poses[0]!.root).toEqual({ x: 700, y: -60 });
    expect(ropeAt(lowered, 799).length).toBeCloseTo(HANGS, 1);
    expect(ropeAt(lowered, 798).paying).toBeLessThan(0.01);
  });

  test("the sway takes over from the way down, and from itself, without a step", () => {
    for (const seam of [
      apart(lowered, 800, swaying, 0),
      apart(swaying, swaying.ms - 0.01, swaying, 0),
    ]) {
      expect(seam.moved).toBeLessThan(0.1);
      expect(seam.leant).toBeLessThan(0.1);
    }
    expect(
      Math.abs(ropeAt(lowered, 795).turning - ropeAt(swaying, 5).turning),
    ).toBeLessThan(0.00001);
  });

  test.each([
    ["before it is in sight", lowered, 20],
    ["in the middle of the way down", lowered, 300],
    ["while it sways", swaying, 1_900],
  ])(
    "called down %s, it goes on from where it is, as fast as it was going, and stands upright on the spot",
    (_, leg, at) => {
      const from = ropeAt(leg, at);
      const down = downTo(TOP, from, FLOOR, 420);
      expect(apart(leg, at, down, 0).moved).toBeLessThan(0.01);
      expect(ropeAt(down, 0).paying).toBeCloseTo(from.paying, 0);
      const last = down.poses.at(-1)!;
      expect(last.root.x).toBeCloseTo(FLOOR.x);
      expect(last.root.y).toBeCloseTo(FLOOR.y);
      expect(last.tilt).toBe(0);
      expect(
        down.poses.every(
          (pose, at) =>
            at === 0 || pose.root.y >= down.poses[at - 1]!.root.y - 0.01,
        ),
      ).toBe(true);
    },
  );

  test("with nowhere to stand it goes back up out of sight", () => {
    const up = upFrom(TOP, ropeAt(swaying, 700), 60, 300);
    expect(apart(swaying, 700, up, 0).moved).toBeLessThan(0.01);
    expect(up.poses.at(-1)!.root.y).toBeCloseTo(-60);
  });
});
