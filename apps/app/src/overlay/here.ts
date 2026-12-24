import type { Call } from "../../../../packages/client/src/index";
import {
  HERE_AGAIN_MS,
  NONE_READ,
  NOT_ASKED,
  NOT_TOLD,
  PAGE_ANSWERS_WITHIN_MS,
  type ChatKeyboard,
  type Drawn,
  type OnScreen,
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
  draws: (drawn: Drawn) => Promise<OnScreen | null>,
): (() => void) => {
  let run = 0;
  let changes = NONE_READ;
  let again: unknown = null;
  let letGo = NOT_ASKED;
  let tendy = NOT_TOLD;
  let drawn: Drawn = "shown";
  let saysAll = true;
  /** What the page was asked, done in the time a Tendy waits for it, or else what counts as not done. */
  const inTime = <T>(work: () => Promise<T>, late: T): Promise<T> =>
    within<T>(
      clock,
      PAGE_ANSWERS_WITHIN_MS,
      work().catch(() => late),
      () => late,
    );
  const stay = async (mine: number, shown: boolean): Promise<void> => {
    const told = outcomeOf(
      await call(
        "overlay.here",
        saysAll ? { changes, shown, letGo, tendy } : { changes, shown },
      ),
    );
    if (mine !== run) return;
    if (told.kind !== "answer") {
      changes = NONE_READ;
      letGo = NOT_ASKED;
      tendy = NOT_TOLD;
      // A daemon that comes back knows nothing of what the page hid.
      if (drawn === "hidden") {
        drawn = "shown";
        void draws("shown").catch(() => null);
      }
      // The daemon of an older build refuses a field that it does not know.
      saysAll = !(
        saysAll &&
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
    const asked = told.answer.letGo ?? null;
    const drawing = told.answer.tendy ?? null;
    await Promise.all([
      asked === null
        ? null
        : inTime<ChatKeyboard>(letsGo, "used").then((keyboard) => {
            letGo = { n: asked, keyboard };
          }),
      drawing === null || drawing.n === tendy.n
        ? null
        : inTime(() => {
            drawn = drawing.drawn;
            return draws(drawing.drawn);
          }, null).then((stands) => {
            tendy = { n: drawing.n, stands };
          }),
    ]);
    if (mine !== run) return;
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
