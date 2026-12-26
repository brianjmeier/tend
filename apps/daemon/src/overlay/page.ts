import {
  HERE_AGAIN_MS,
  NONE_READ,
  NOT_TOLD,
  PAGE_ANSWERS_WITHIN_MS,
  type ChatKeyboard,
  type Drawn,
  type DrawsTendy,
  type OnScreen,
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
  /** A setting of the overlay changed: the screen recording setting among them, or only others. */
  readonly changed: (of: "captures" | "others") => void;
  /** Has the page let the keyboard go for a Tendy that takes over, unless the person uses it there. */
  readonly letGo: () => Promise<ChatKeyboard>;
  /** Has the page draw Home's Tendy so, and answers where it then stands, or null when no page shows it or it did not do it in time. */
  readonly draws: (drawn: Drawn) => Promise<OnScreen | null>;
};

export const overlayPageOn = (
  clock: Pick<Clock, "setTimeout" | "clearTimeout">,
  left: () => void,
): OverlayPage => {
  const waiting = new Set<() => void>();
  let changes = NONE_READ + 1;
  let captures = NONE_READ + 1;
  let seen = false;
  let going: unknown = null;
  let asks = 0;
  let asking: {
    readonly n: number;
    readonly told: (keyboard: ChatKeyboard) => void;
  } | null = null;
  let drawing: DrawsTendy = { n: NOT_TOLD.n, drawn: "shown" };
  const drawn = new Map<number, (stands: OnScreen | null) => void>();
  const wakeAll = (): void => {
    for (const wake of [...waiting]) wake();
  };
  const gone = (): void => {
    going = null;
    left();
  };
  const there = (): boolean => waiting.size > 0 || going !== null;
  const shown = (): boolean => seen && there();
  return {
    here: (
      {
        changes: read,
        shown: isShown,
        letGo = null,
        tendy = null,
        captures: counted = null,
      },
      signal,
    ) => {
      seen = isShown;
      clock.clearTimeout(going);
      going = null;
      if (letGo !== null && letGo.n === asking?.n) asking.told(letGo.keyboard);
      for (const [n, told] of drawn)
        if (tendy !== null && n <= tendy.n) told(tendy.stands);
      return waitedFor({
        clock,
        waiting,
        due: () =>
          read !== changes ||
          (counted !== null && counted !== captures) ||
          (asking !== null && letGo !== null && letGo.n !== asking.n) ||
          (tendy !== null && tendy.n !== drawing.n),
        signal,
        answer: () => {
          if (waiting.size === 0) {
            if (signal.aborted) left();
            else going = clock.setTimeout(gone, PAGE_GONE_MS);
          }
          return {
            changes,
            ...(letGo === null ? {} : { letGo: asking?.n ?? null }),
            ...(tendy === null ? {} : { tendy: drawing }),
            ...(counted === null ? {} : { captures }),
          };
        },
      });
    },
    shown,
    changed: (of) => {
      changes += 1;
      if (of === "captures") captures += 1;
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
        PAGE_ANSWERS_WITHIN_MS,
        answer,
        () => "used",
      );
      if (asking?.n === n) asking = null;
      return keyboard;
    },
    draws: async (now) => {
      drawing = { n: drawing.n + 1, drawn: now };
      const { n } = drawing;
      wakeAll();
      if (!shown()) return null;
      const done = new Promise<OnScreen | null>((told) => drawn.set(n, told));
      const stands = await within(
        clock,
        PAGE_ANSWERS_WITHIN_MS,
        done,
        () => null,
      );
      drawn.delete(n);
      return stands;
    },
  };
};
