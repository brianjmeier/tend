import type { Clock } from "../../../../packages/world/src/index";

export const RESTS_AFTER_MS = 10 * 60_000;

export type Releasable = { release(): void };

export type Resting = {
  used(one: Releasable): void;
  forget(one: Releasable): void;
};

export const resting = (
  clock: Pick<Clock, "monotonic" | "setTimeout" | "clearTimeout">,
  life: AbortSignal,
): Resting => {
  // Least recently used first: a used one moves to the end.
  const usedAt = new Map<Releasable, number>();
  let timer: unknown = null;

  const arm = (ms: number): void => {
    timer = clock.setTimeout(ring, ms);
  };

  const stop = (): void => {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
  };

  const ring = (): void => {
    timer = null;
    const now = clock.monotonic();
    for (const [one, at] of usedAt) {
      const left = at + RESTS_AFTER_MS - now;
      if (left > 0) return arm(left);
      usedAt.delete(one);
      one.release();
    }
  };

  life.addEventListener(
    "abort",
    () => {
      stop();
      usedAt.clear();
    },
    { once: true },
  );

  return {
    used: (one) => {
      if (life.aborted) return;
      usedAt.delete(one);
      usedAt.set(one, clock.monotonic());
      if (timer === null) arm(RESTS_AFTER_MS);
    },
    forget: (one) => {
      usedAt.delete(one);
      if (usedAt.size === 0) stop();
    },
  };
};
