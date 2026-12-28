import { refusal, type Refused } from "../../../packages/client/src/index";
import { sleep, type Timers } from "../../../packages/world/src/index";

const RETRY_LADDER_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000, 15_000];

/** How long to wait before asking again a line that has not answered so many times. */
export const retryIn = (tries: number): number =>
  RETRY_LADDER_MS[Math.min(tries, RETRY_LADDER_MS.length - 1)]!;

export const ANSWER_PATIENCE_MS = 30_000;

export const NO_ANSWER = "Tend did not answer.";

/** A call that is not answered in time counts as one the line did not carry. It may still be done later. */
export const patient = async <T>(
  timers: Timers,
  calling: Promise<T>,
  stopped: AbortSignal | null,
): Promise<T | Refused> => {
  const patience = new AbortController();
  const late = (): Refused => refusal("unreachable", NO_ANSWER);
  const called = await Promise.race([
    calling,
    sleep(
      timers,
      ANSWER_PATIENCE_MS,
      stopped ? AbortSignal.any([stopped, patience.signal]) : patience.signal,
    ).then(late, late),
  ]);
  patience.abort();
  return called;
};
