import { clamp } from "../../../kit/measure";
import type { Point } from "../../../kit/pointer-drag";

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

export const degrees = (radians: number): number => (radians * 180) / Math.PI;
const outCubic = (k: number): number => 1 - (1 - k) ** 3;

const paidOut = (k: number): number =>
  outCubic(k) * 0.85 + k * 0.15 - 0.025 * Math.sin(k * Math.PI * 6) * (1 - k);

const swayOf = (k: number, most: number, way: 1 | -1): number =>
  way * most * Math.exp(-3 * k) * Math.cos(2 * Math.PI * 1.5 * k) * (1 - k);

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
  const pull = 1 - (1 - TILT_PULL) ** (durationMs / steps / FRAME_MS);
  let tilt = 0;
  return Array.from({ length: steps + 1 }, (_, step) => {
    const k = step / steps;
    const length = -above + (end + above) * paidOut(k);
    const free = clamp(length / slack, 0, 1);
    const angle =
      step === steps ? settled : settled * free + swayOf(k, most, way) * free;
    const root =
      length > 0
        ? {
            x: knot.x + Math.sin(angle) * length,
            y: knot.y + Math.cos(angle) * length,
          }
        : { x: knot.x, y: knot.y + length };
    const hanging =
      (HANG + clamp(-degrees(angle) * LEAN, -MOST_LEAN, MOST_LEAN)) *
      (k < 0.8 ? 1 : (1 - k) / 0.2);
    tilt = step === 0 || step === steps ? 0 : tilt + (hanging - tilt) * pull;
    return { root, tilt, angle, length: Math.max(0, length) };
  });
};
