import type { Call } from "../../../../packages/client/src/index";
import { NONE_READ } from "../../../../packages/protocol/src/overlay";
import type { Timers } from "../kit/timers";
import { outcomeOf } from "../outcome";
import type { Visibility } from "../transcript/visibility";

export const HERE_AGAIN_MS = 5_000;

export const stayHere = (
  call: Call,
  clock: Timers,
  visibility: Pick<Visibility, "watch">,
  changed: () => void,
): (() => void) => {
  let run = 0;
  let changes = NONE_READ;
  let again: unknown = null;
  const stay = async (mine: number, shown: boolean): Promise<void> => {
    const told = outcomeOf(await call("overlay.here", { changes, shown }));
    if (mine !== run) return;
    if (told.kind !== "answer") {
      changes = NONE_READ;
      again = clock.setTimeout(() => void stay(mine, shown), HERE_AGAIN_MS);
      return;
    }
    if (told.answer.changes !== changes) {
      changes = told.answer.changes;
      changed();
    }
    void stay(mine, shown);
  };
  const next = (): number => {
    clock.clearTimeout(again);
    run += 1;
    return run;
  };
  const unwatch = visibility.watch(
    (seen) => void stay(next(), seen === "shown"),
  );
  return () => {
    next();
    unwatch();
  };
};
