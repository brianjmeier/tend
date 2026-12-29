import { within, type Clock } from "../../../../packages/world/src/index";

const ANSWERS_WITHIN_MS = 5_000;

export const leaseAnswer = async <T>(
  clock: Clock,
  signal: AbortSignal,
  work: Promise<T>,
  waitMs: number,
): Promise<T> => {
  const stop = Promise.withResolvers<never>();
  const stopped = (): void => stop.reject(new Error("Tend stops"));
  if (signal.aborted) stop.reject(signal.reason);
  else signal.addEventListener("abort", stopped);
  try {
    return await within(
      clock,
      waitMs + ANSWERS_WITHIN_MS,
      Promise.race([stop.promise, work]),
      () => {
        throw new Error("Leasehold does not answer");
      },
    );
  } finally {
    signal.removeEventListener("abort", stopped);
  }
};
