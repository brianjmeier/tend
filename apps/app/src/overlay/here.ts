import type { Call } from "../../../../packages/client/src/index";
import type { Timers } from "../kit/timers";
import { outcomeOf } from "../outcome";

export const HERE_AGAIN_MS = 5_000;

export const stayHere = (
  call: Call,
  clock: Timers,
  changed: () => void,
): (() => void) => {
  let left = false;
  let again: unknown = null;
  const stay = async (changes: number): Promise<void> => {
    const told = outcomeOf(await call("overlay.here", { changes }));
    if (left) return;
    if (told.kind !== "answer") {
      again = clock.setTimeout(() => void stay(0), HERE_AGAIN_MS);
      return;
    }
    if (told.answer.changes !== changes) changed();
    void stay(told.answer.changes);
  };
  void stay(0);
  return () => {
    left = true;
    clock.clearTimeout(again);
  };
};
