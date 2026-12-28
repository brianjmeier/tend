import { sleep, type Clock } from "../../../../packages/world/src/index";

export type Pulse = {
  touch(): void;
  sequence(): number;
  after(seen: number, signal: AbortSignal): Promise<number | null>;
};

export const pulse = (): Pulse => {
  let sequence = 0;
  const waiting = new Set<() => void>();
  return {
    touch: () => {
      sequence += 1;
      const woken = [...waiting];
      waiting.clear();
      woken.forEach((wake) => wake());
    },
    sequence: () => sequence,
    after: (seen, signal) =>
      new Promise((resolve) => {
        if (signal.aborted) {
          resolve(null);
          return;
        }
        if (sequence > seen) {
          resolve(sequence);
          return;
        }
        const wake = (): void => {
          signal.removeEventListener("abort", stop);
          resolve(sequence);
        };
        const stop = (): void => {
          waiting.delete(wake);
          resolve(null);
        };
        waiting.add(wake);
        signal.addEventListener("abort", stop, { once: true });
      }),
  };
};

export type PaceClock = Pick<
  Clock,
  "monotonic" | "setTimeout" | "clearTimeout"
>;

const RESTS_FOR_EACH_MS_WORKED = 9;
export const RESTS_AT_MOST_MS = 1_000;

// Whoever follows every change rests nine times as long as its last pass took, so a pass that never waits takes at most a tenth of the thread.
export const restOf = (tookMs: number): number =>
  Math.min(Math.floor(tookMs * RESTS_FOR_EACH_MS_WORKED), RESTS_AT_MOST_MS);

export const restAfter = async (
  clock: PaceClock,
  tookMs: number,
  signal: AbortSignal,
): Promise<void> => {
  const rest = restOf(tookMs);
  if (rest > 0 && !signal.aborted)
    await sleep(clock, rest, signal).catch(() => {});
};

export const eachChange = async (
  pulse: Pick<Pulse, "sequence" | "after">,
  clock: PaceClock,
  work: () => Promise<void>,
  signal: AbortSignal,
): Promise<void> => {
  let seen = pulse.sequence();
  const pass = async (): Promise<void> => {
    const from = clock.monotonic();
    await work();
    await restAfter(clock, clock.monotonic() - from, signal);
  };
  await pass();
  while (!signal.aborted) {
    const next = await pulse.after(seen, signal);
    if (next === null) return;
    seen = next;
    await pass();
  }
};
