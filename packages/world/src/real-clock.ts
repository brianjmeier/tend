import type { Clock } from "./index";

const LONGEST_TIMER_MS = 2 ** 31 - 1;

type LongTimer = { handle: ReturnType<typeof setTimeout> | null };

const armed = (
  timer: LongTimer,
  callback: () => void,
  leftMs: number,
): LongTimer => {
  timer.handle = setTimeout(
    () => {
      if (leftMs > LONGEST_TIMER_MS)
        armed(timer, callback, leftMs - LONGEST_TIMER_MS);
      else callback();
    },
    Math.min(leftMs, LONGEST_TIMER_MS),
  );
  return timer;
};

export const realClock: Clock = {
  now: () => Date.now(),
  monotonic: () => performance.now(),
  zone: () => new Intl.DateTimeFormat().resolvedOptions().timeZone,
  setTimeout: (callback, delayMs) => armed({ handle: null }, callback, delayMs),
  clearTimeout: (handle) =>
    clearTimeout((handle as LongTimer | undefined)?.handle ?? undefined),
};
