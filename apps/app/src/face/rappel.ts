import { clamp } from "../kit/measure";
import type { Point } from "../kit/pointer-drag";

export type Drop = {
  readonly knot: Point;
  readonly landed: Point;
  readonly above: number;
  readonly way: 1 | -1;
};

export type Pose = {
  readonly root: Point;
  readonly tilt: number;
  readonly angle: number;
  readonly length: number;
};

const HANG = 16;
const LEAN = 0.55;
const MOST_LEAN = 26;
const SLACK = 50;
const FRAME_MS = 1000 / 60;
const TILT_PULL = 0.28;
const UPRIGHT_FROM = 0.8;
const SWAY = 0.045;
const SWAY_MS = 2_800;
const TOUCHDOWN_SPEED = 0.1;

export const degrees = (radians: number): number => (radians * 180) / Math.PI;
const outCubic = (k: number): number => 1 - (1 - k) ** 3;

const paidOut = (k: number): number =>
  outCubic(k) * 0.85 + k * 0.15 - 0.025 * Math.sin(k * Math.PI * 6) * (1 - k);

const swayOf = (k: number, most: number, way: 1 | -1): number =>
  way * most * Math.exp(-3 * k) * Math.cos(2 * Math.PI * 1.5 * k) * (1 - k);

type Path = {
  readonly knot: Point;
  readonly ms: number;
  readonly steps: number;
  readonly tilt: number;
  readonly length: (k: number) => number;
  readonly angle: (k: number, length: number) => number;
  readonly held: (k: number) => number;
};

const leant = (angle: number): number =>
  HANG + clamp(-degrees(angle) * LEAN, -MOST_LEAN, MOST_LEAN);

const posesOn = (path: Path): readonly Pose[] => {
  const pull = 1 - (1 - TILT_PULL) ** (path.ms / path.steps / FRAME_MS);
  let tilt = path.tilt;
  return Array.from({ length: path.steps + 1 }, (_, step) => {
    const k = step / path.steps;
    const length = path.length(k);
    const angle = path.angle(k, length);
    const held = path.held(k);
    if (step > 0)
      tilt = held === 0 ? 0 : tilt + (leant(angle) * held - tilt) * pull;
    const root =
      length > 0
        ? {
            x: path.knot.x + Math.sin(angle) * length,
            y: path.knot.y + Math.cos(angle) * length,
          }
        : { x: path.knot.x, y: path.knot.y + length };
    return { root, tilt, angle, length: Math.max(0, length) };
  });
};

const towardsUpright = (k: number): number =>
  k < UPRIGHT_FROM ? 1 : (1 - k) / (1 - UPRIGHT_FROM);

const ALWAYS_HELD = (): number => 1;

export const rappelPoses = (
  { knot, landed, above, way }: Drop,
  steps: number,
  durationMs: number,
): readonly Pose[] => {
  const end = Math.hypot(landed.x - knot.x, landed.y - knot.y);
  const settled = Math.atan2(landed.x - knot.x, landed.y - knot.y);
  // Even a short, diagonal drop must reach its angle before touchdown.
  const slack = clamp(end, 1, SLACK);
  const most = Math.min(0.2, 24 / Math.max(end, 60));
  return posesOn({
    knot,
    ms: durationMs,
    steps,
    tilt: 0,
    length: (k) => -above + (end + above) * paidOut(k),
    angle: (k, length) => {
      const free = clamp(length / slack, 0, 1);
      return k === 1 ? settled : settled * free + swayOf(k, most, way) * free;
    },
    held: towardsUpright,
  });
};

export type Leg = {
  readonly knot: Point;
  readonly poses: readonly Pose[];
  readonly ms: number;
  readonly loops: boolean;
};

export type Rope = {
  readonly length: number;
  readonly paying: number;
  readonly angle: number;
  readonly turning: number;
  readonly tilt: number;
};

const stepsIn = (ms: number): number => Math.max(2, Math.round(ms / FRAME_MS));

const swing = (sinceMs: number): number =>
  SWAY * Math.sin((2 * Math.PI * sinceMs) / SWAY_MS);

export const loweredTo = (
  knot: Point,
  above: number,
  length: number,
  ms: number,
): Leg => ({
  knot,
  ms,
  loops: false,
  poses: posesOn({
    knot,
    ms,
    steps: stepsIn(ms),
    tilt: 0,
    length: (k) => -above + (length + above) * outCubic(k),
    angle: (k, paid) => clamp(paid / SLACK, 0, 1) * swing((k - 1) * ms),
    held: ALWAYS_HELD,
  }),
});

export const swayingAt = (knot: Point, length: number): Leg => {
  const steps = stepsIn(SWAY_MS);
  // The lean follows the swing late, so one swing passes before the loop.
  const settled = posesOn({
    knot,
    ms: SWAY_MS * 2,
    steps: steps * 2,
    tilt: leant(0),
    length: () => length,
    angle: (k) => swing(k * 2 * SWAY_MS),
    held: ALWAYS_HELD,
  });
  return { knot, ms: SWAY_MS, loops: true, poses: settled.slice(steps) };
};

const between = (one: number, two: number, share: number): number =>
  one + (two - one) * share;

const paidAt = (knot: Point, pose: Pose): number =>
  pose.length > 0 ? pose.length : pose.root.y - knot.y;

export const poseAt = (leg: Leg, sinceMs: number): Pose => {
  const last = leg.poses.length - 1;
  const through = leg.loops
    ? (Math.max(0, sinceMs) % leg.ms) / leg.ms
    : clamp(sinceMs / leg.ms, 0, 1);
  const before = Math.min(last - 1, Math.floor(through * last));
  const share = through * last - before;
  const one = leg.poses[before]!;
  const two = leg.poses[before + 1]!;
  return {
    root: {
      x: between(one.root.x, two.root.x, share),
      y: between(one.root.y, two.root.y, share),
    },
    tilt: between(one.tilt, two.tilt, share),
    angle: between(one.angle, two.angle, share),
    length: between(one.length, two.length, share),
  };
};

export const ropeAt = (leg: Leg, sinceMs: number): Rope => {
  const now = poseAt(leg, sinceMs);
  const next = poseAt(leg, sinceMs + 1);
  return {
    length: paidAt(leg.knot, now),
    paying: paidAt(leg.knot, next) - paidAt(leg.knot, now),
    angle: now.angle,
    turning: next.angle - now.angle,
    tilt: now.tilt,
  };
};

const eased = (
  from: number,
  leaving: number,
  to: number,
  arriving: number,
  k: number,
): number =>
  from * (1 + 2 * k) * (1 - k) ** 2 +
  leaving * k * (1 - k) ** 2 +
  to * k ** 2 * (3 - 2 * k) +
  arriving * k ** 2 * (k - 1);

const carriedOn = (
  knot: Point,
  from: Rope,
  to: { readonly length: number; readonly angle: number },
  ms: number,
  held: (k: number) => number,
  touchdown: number,
): Leg => {
  const far = to.length - from.length;
  return {
    knot,
    ms,
    loops: false,
    poses: posesOn({
      knot,
      ms,
      steps: stepsIn(ms),
      tilt: from.tilt,
      length: (k) =>
        eased(from.length, from.paying * ms, to.length, far * touchdown, k),
      angle: (k) => eased(from.angle, from.turning * ms, to.angle, 0, k),
      held,
    }),
  };
};

export const downTo = (
  knot: Point,
  from: Rope,
  landed: Point,
  ms: number,
): Leg =>
  carriedOn(
    knot,
    from,
    {
      length: Math.hypot(landed.x - knot.x, landed.y - knot.y),
      angle: Math.atan2(landed.x - knot.x, landed.y - knot.y),
    },
    ms,
    towardsUpright,
    TOUCHDOWN_SPEED,
  );

export const hungAt = (
  knot: Point,
  from: Rope,
  length: number,
  ms: number,
): Leg => carriedOn(knot, from, { length, angle: 0 }, ms, ALWAYS_HELD, 0);

export const upFrom = (
  knot: Point,
  from: Rope,
  above: number,
  ms: number,
): Leg =>
  carriedOn(knot, from, { length: -above, angle: 0 }, ms, ALWAYS_HELD, 1);
