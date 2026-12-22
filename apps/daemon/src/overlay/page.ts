import type { OverlayChanges } from "../../../../packages/protocol/src/overlay";
import type { Clock } from "../../../../packages/world/src/index";
import { waitedFor } from "./wait";

export const PAGE_GONE_MS = 60_000;

export type OverlayPage = {
  readonly here: (
    changes: number,
    signal: AbortSignal,
  ) => Promise<OverlayChanges>;
  readonly shown: () => boolean;
  readonly changed: () => void;
};

export const overlayPageOn = (
  clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">,
): OverlayPage => {
  const waiting = new Set<() => void>();
  let changes = 0;
  let goneAt = 0;
  return {
    here: (seen, signal) =>
      waitedFor({
        clock,
        waiting,
        due: () => seen !== changes,
        signal,
        answer: () => {
          goneAt = signal.aborted ? 0 : clock.now() + PAGE_GONE_MS;
          return { changes };
        },
      }),
    shown: () => waiting.size > 0 || clock.now() < goneAt,
    changed: () => {
      changes += 1;
      for (const wake of [...waiting]) wake();
    },
  };
};
