import {
  NONE_READ,
  type OverlayChanges,
  type OverlayHere,
} from "../../../../packages/protocol/src/overlay";
import type { Clock } from "../../../../packages/world/src/index";
import { waitedFor } from "./wait";

export const PAGE_GONE_MS = 60_000;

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
  clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">,
  left: () => void,
): OverlayPage => {
  const waiting = new Set<() => void>();
  let changes = NONE_READ + 1;
  let seen = false;
  let goneAt = 0;
  const there = (): boolean => waiting.size > 0 || clock.now() < goneAt;
  return {
    here: (page, signal) => {
      seen = page.shown;
      return waitedFor({
        clock,
        waiting,
        due: () => page.changes !== changes,
        signal,
        answer: () => {
          goneAt = signal.aborted ? 0 : clock.now() + PAGE_GONE_MS;
          if (signal.aborted && waiting.size === 0) left();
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
