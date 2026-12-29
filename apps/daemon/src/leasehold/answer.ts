import { within, type Clock } from "../../../../packages/world/src/index";

const ANSWERS_WITHIN_MS = 5_000;

export const leaseAnswer = async <T>(
  clock: Clock,
  signal: AbortSignal,
  work: Promise<T>,
  waitMs: number,
): Promise<T> => {
  signal.throwIfAborted();
  const stop = Promise.withResolvers<never>();
  const stopped = (): void => stop.reject(new Error("Tend stops"));
  signal.addEventListener("abort", stopped);
  try {
    return await within(
      clock,
      waitMs + ANSWERS_WITHIN_MS,
      Promise.race([work, stop.promise]),
      () => {
        throw new Error("Leasehold does not answer");
      },
    );
  } finally {
    signal.removeEventListener("abort", stopped);
  }
};
