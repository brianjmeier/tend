export type Box = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};

export type Direction = "left" | "right" | "up" | "down";

type Step = { readonly dx: -1 | 0 | 1; readonly dy: -1 | 0 | 1 };

const STEPS: Readonly<Record<Direction, Step>> = {
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
};

const SIDEWAYS_REACH = 24;

const holds = (outer: Box, inner: Box): boolean =>
  outer !== inner &&
  outer.left <= inner.left &&
  outer.top <= inner.top &&
  outer.right >= inner.right &&
  outer.bottom >= inner.bottom;

const alongOf = (from: Box, to: Box, step: Step, inside: boolean): number => {
  if (step.dx > 0) return to.left - from.right;
  if (step.dx < 0) return from.left - to.right;
  if (step.dy < 0) return from.top - to.top;
  if (inside) return to.top - from.top;
  return to.top - Math.min(from.bottom, from.top + 20);
};

const leastAlong = (step: Step, inside: boolean): number => {
  if (inside) return 0;
  return step.dx === 0 ? 2 : -4;
};

const scoreOf = (from: Box, to: Box, step: Step): number | null => {
  const inside = holds(from, to);
  const around = holds(to, from);
  if (inside && step.dy <= 0) return null;
  if (around && step.dy >= 0 && step.dx === 0) return null;
  const along = alongOf(from, to, step, inside);
  if (along < leastAlong(step, inside)) return null;
  const apartX = Math.max(to.left - from.right, from.left - to.right);
  const apartY = Math.max(to.top - from.bottom, from.top - to.bottom);
  if (step.dx === 0 && !inside && !around && apartX > SIDEWAYS_REACH)
    return null;
  const cross =
    step.dx === 0
      ? Math.max(0, apartX) + Math.abs(to.left - from.left) * 0.05
      : Math.max(0, apartY) + Math.abs(to.top - from.top) * 0.15;
  return Math.max(along, 0) + cross * 4;
};

type Scored = { readonly at: number; readonly score: number };

const inView = (view: Box, stop: Box): boolean =>
  stop.bottom > view.top &&
  stop.top < view.bottom &&
  stop.right > view.left &&
  stop.left < view.right;

const ENTERING: Readonly<
  Record<Direction, (stop: Box) => readonly [number, number]>
> = {
  down: (stop) => [stop.top, stop.left],
  up: (stop) => [-stop.bottom, stop.left],
  right: (stop) => [stop.left, stop.top],
  left: (stop) => [-stop.right, stop.top],
};

const before = (
  one: readonly [number, number],
  other: readonly [number, number],
): boolean => one[0] < other[0] || (one[0] === other[0] && one[1] < other[1]);

export const firstStop = (
  stops: readonly Box[],
  view: Box,
  direction: Direction,
): number | null => {
  const entering = ENTERING[direction];
  const seen = stops.flatMap((stop, at) =>
    inView(view, stop) ? [{ at, key: entering(stop) }] : [],
  );
  const first = seen.reduce<(typeof seen)[number] | null>(
    (kept, each) => (kept === null || before(each.key, kept.key) ? each : kept),
    null,
  );
  return first === null ? null : first.at;
};

export const nextStop = (
  stops: readonly Box[],
  from: number,
  direction: Direction,
): number | null => {
  const here = stops[from];
  if (here === undefined) return null;
  const step = STEPS[direction];
  const scored = stops.flatMap((stop, at): readonly Scored[] => {
    const score = at === from ? null : scoreOf(here, stop, step);
    return score === null ? [] : [{ at, score }];
  });
  const best = scored.reduce<Scored | null>(
    (kept, each) => (kept === null || each.score < kept.score ? each : kept),
    null,
  );
  return best === null ? null : best.at;
};
