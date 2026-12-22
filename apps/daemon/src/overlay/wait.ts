import { HEARD_WAIT_MS } from "../../../../packages/protocol/src/overlay";
import type { Clock } from "../../../../packages/world/src/index";

export const waitedFor = <T>({
  clock,
  waiting,
  due,
  signal,
  answer,
}: {
  readonly clock: Pick<Clock, "setTimeout" | "clearTimeout">;
  readonly waiting: Set<() => void>;
  readonly due: () => boolean;
  readonly signal: AbortSignal;
  readonly answer: () => T;
}): Promise<T> => {
  if (due() || signal.aborted) return Promise.resolve(answer());
  return new Promise((resolve) => {
    const end = (): void => {
      waiting.delete(wake);
      clock.clearTimeout(timer);
      signal.removeEventListener("abort", end);
      resolve(answer());
    };
    const wake = (): void => {
      if (due()) end();
    };
    const timer = clock.setTimeout(end, HEARD_WAIT_MS);
    waiting.add(wake);
    signal.addEventListener("abort", end, { once: true });
  });
};
