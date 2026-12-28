import type { Client } from "../../../../packages/client/src/index";
import type { Timers } from "../kit/timers";
import { lateWords } from "./first-paint";

/** Gives up a data stream that opened and never said a whole first line, so the page asks again. Each try in a row waits twice as long, so a slow machine still opens. After that line, silence only means that nothing changed. */
export const firstLineWithin = (
  client: Client,
  clock: Timers,
  firstLimitMs: number,
): Client => {
  let limitMs = firstLimitMs;
  return {
    ...client,
    data: (signal, seen) =>
      new Promise((resolve, reject) => {
        const late = new AbortController();
        // A line that lost a message never tells its own end, so this does not wait for one.
        const timer = clock.setTimeout(() => {
          late.abort();
          reject(new Error(lateWords(limitMs)));
          limitMs *= 2;
        }, limitMs);
        const answered = (): void => clock.clearTimeout(timer);
        signal.addEventListener("abort", answered, { once: true });
        client
          .data(AbortSignal.any([signal, late.signal]), (data) => {
            if (late.signal.aborted) return;
            answered();
            limitMs = firstLimitMs;
            seen(data);
          })
          .finally(answered)
          .then(resolve, reject);
      }),
  };
};
