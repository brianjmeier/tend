import {
  HERE_AGAIN_MS,
  NONE_READ,
  type OverlayChanges,
  type OverlayHere,
} from "../../../../packages/protocol/src/overlay";
import type { Clock } from "../../../../packages/world/src/index";
import { waitedFor } from "./wait";

// The page tries again HERE_AGAIN_MS after an error; the rest is for that call to arrive.
export const PAGE_GONE_MS = HERE_AGAIN_MS + 3_000;

export type OverlayPage = {
  readonly here: (
    page: OverlayHere,
    signal: AbortSignal,
  ) => Promise<OverlayChanges>;
  readonly there: () => boolean;
  readonly shown: () => boolean;
  readonly changed: () => void;
};

export const overlayPageOn = (
  clock: Pick<Clock, "setTimeout" | "clearTimeout">,
  left: () => void,
): OverlayPage => {
  const waiting = new Set<() => void>();
  let changes = NONE_READ + 1;
  let seen = false;
  let between = false;
  let going: unknown = null;
  const gone = (): void => {
    between = false;
    left();
  };
  const there = (): boolean => waiting.size > 0 || between;
  return {
    here: (page, signal) => {
      seen = page.shown;
      between = false;
      clock.clearTimeout(going);
      return waitedFor({
        clock,
        waiting,
        due: () => page.changes !== changes,
        signal,
        answer: () => {
          if (waiting.size > 0) return { changes };
          if (signal.aborted) gone();
          else {
            between = true;
            going = clock.setTimeout(gone, PAGE_GONE_MS);
          }
          return { changes };
        },
      });
    },
    there,
    shown: () => seen && there(),
    changed: () => {
      changes += 1;
      for (const wake of [...waiting]) wake();
    },
  };
};
