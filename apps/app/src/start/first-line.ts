import type { Client } from "../../../../packages/client/src/index";
import type { Timers } from "../kit/timers";

export class FirstLineLate extends Error {
  constructor(limitMs: number) {
    const unit = limitMs < 60_000 ? "second" : "minute";
    const count = Math.round(limitMs / (unit === "second" ? 1_000 : 60_000));
    super(
      `The gardens have not arrived after ${count} ${unit}${count === 1 ? "" : "s"}.`,
    );
    this.name = "FirstLineLate";
  }
}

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
        const waitingMs = limitMs;
        // A line that lost a message never tells its own end, so this does not wait for one.
        const timer = clock.setTimeout(() => {
          late.abort();
          reject(new FirstLineLate(waitingMs));
          limitMs = waitingMs * 2;
        }, waitingMs);
        const answered = (): void => clock.clearTimeout(timer);
        signal.addEventListener("abort", answered, { once: true });
        client
          .data(AbortSignal.any([signal, late.signal]), (data) => {
            if (signal.aborted || late.signal.aborted) return;
            answered();
            limitMs = firstLimitMs;
            seen(data);
          })
          .finally(() => {
            answered();
            signal.removeEventListener("abort", answered);
            if (!signal.aborted && !late.signal.aborted) limitMs = firstLimitMs;
          })
          .then(resolve, reject);
      }),
  };
};
