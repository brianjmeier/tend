import type { Call } from "../../../../packages/client/src/index";
import {
  HERE_AGAIN_MS,
  LETS_GO_WITHIN_MS,
  NONE_READ,
  NOT_ASKED,
  type ChatKeyboard,
} from "../../../../packages/protocol/src/overlay";
import { within } from "../../../../packages/world/src/index";
import type { Timers } from "../kit/timers";
import { outcomeOf } from "../outcome";
import type { Visibility } from "../transcript/visibility";

export const stayHere = (
  call: Call,
  clock: Timers,
  visibility: Pick<Visibility, "watch">,
  changed: () => void,
  letsGo: () => Promise<ChatKeyboard>,
): (() => void) => {
  let run = 0;
  let changes = NONE_READ;
  let again: unknown = null;
  let letGo = NOT_ASKED;
  let saysLetGo = true;
  const stay = async (mine: number, shown: boolean): Promise<void> => {
    const told = outcomeOf(
      await call(
        "overlay.here",
        saysLetGo ? { changes, shown, letGo } : { changes, shown },
      ),
    );
    if (mine !== run) return;
    if (told.kind !== "answer") {
      changes = NONE_READ;
      letGo = NOT_ASKED;
      // The daemon of an older build refuses a field that it does not know.
      saysLetGo = !(
        saysLetGo &&
        told.kind === "refused" &&
        told.cause === "invalid"
      );
      again = clock.setTimeout(() => void stay(mine, shown), HERE_AGAIN_MS);
      return;
    }
    if (told.answer.changes !== changes) {
      changes = told.answer.changes;
      changed();
    }
    const n = told.answer.letGo ?? null;
    if (n !== null) {
      const keyboard = await within<ChatKeyboard>(
        clock,
        LETS_GO_WITHIN_MS,
        letsGo().catch(() => "used"),
        () => "used",
      );
      letGo = { n, keyboard };
      if (mine !== run) return;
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
