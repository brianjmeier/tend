import {
  HERE_AGAIN_MS,
  LETS_GO_WITHIN_MS,
  NONE_READ,
  type ChatKeyboard,
  type OverlayChanges,
  type OverlayHere,
} from "../../../../packages/protocol/src/overlay";
import { within, type Clock } from "../../../../packages/world/src/index";
import { waitedFor } from "./wait";

const CALL_ARRIVES_MS = 3_000;

export const PAGE_GONE_MS = HERE_AGAIN_MS + CALL_ARRIVES_MS;

export type OverlayPage = {
  readonly here: (
    page: OverlayHere,
    signal: AbortSignal,
  ) => Promise<OverlayChanges>;
  readonly shown: () => boolean;
  readonly changed: () => void;
  /** Has the page let the keyboard go for a Tendy that takes over, unless the person uses it there. */
  readonly letGo: () => Promise<ChatKeyboard>;
};

export const overlayPageOn = (
  clock: Pick<Clock, "setTimeout" | "clearTimeout">,
  left: () => void,
): OverlayPage => {
  const waiting = new Set<() => void>();
  let changes = NONE_READ + 1;
  let seen = false;
  let going: unknown = null;
  let asks = 0;
  let asking: {
    readonly n: number;
    readonly told: (keyboard: ChatKeyboard) => void;
  } | null = null;
  const wakeAll = (): void => {
    for (const wake of [...waiting]) wake();
  };
  const gone = (): void => {
    going = null;
    left();
  };
  const there = (): boolean => waiting.size > 0 || going !== null;
  return {
    here: ({ changes: read, shown, letGo = null }, signal) => {
      seen = shown;
      clock.clearTimeout(going);
      going = null;
      if (letGo !== null && letGo.n === asking?.n) asking.told(letGo.keyboard);
      return waitedFor({
        clock,
        waiting,
        due: () =>
          read !== changes ||
          (asking !== null && letGo !== null && letGo.n !== asking.n),
        signal,
        answer: () => {
          if (waiting.size === 0) {
            if (signal.aborted) left();
            else going = clock.setTimeout(gone, PAGE_GONE_MS);
          }
          return letGo === null
            ? { changes }
            : { changes, letGo: asking?.n ?? null };
        },
      });
    },
    shown: () => seen && there(),
    changed: () => {
      changes += 1;
      wakeAll();
    },
    letGo: async () => {
      if (!there()) return "elsewhere";
      asks += 1;
      const n = asks;
      const answer = new Promise<ChatKeyboard>((told) => {
        asking = { n, told };
      });
      wakeAll();
      const keyboard = await within<ChatKeyboard>(
        clock,
        LETS_GO_WITHIN_MS,
        answer,
        () => "used",
      );
      if (asking?.n === n) asking = null;
      return keyboard;
    },
  };
};
