import type { OnScreen } from "../../../../packages/protocol/src/overlay";
import type { SpriteSize } from "../face/sprite";

export type TrayShown = {
  readonly kind: "away" | "open" | "told";
  readonly left: boolean;
  readonly up: boolean;
};

export const AT_REST = { width: 112, height: 120 } as const;

/** What the shell did with the keyboard. It keeps it where the page says that the person uses it. */
export type KeyboardLet = "elsewhere" | "let-go" | "kept";
/** How big the overlay draws Home's Tendy. */
export const DRAWN_AS: SpriteSize = "big";

export type TrayPort = {
  /** The top left of where Home's Tendy rests, from the top left of the main screen. */
  readonly seat: () => Promise<OnScreen>;
  readonly watch: (shown: (now: TrayShown) => void) => () => void;
  readonly press: () => void;
  readonly putAway: () => void;
  readonly drag: () => void;
  readonly holds: (kind: TrayHolds) => void;
  readonly tell: (telling: boolean) => void;
  readonly settled: () => void;
  /** Keeps the window out of screen recordings and shares, or lets them show it, and answers once the window is so. */
  readonly outOfCaptures: (out: boolean) => Promise<void>;
  /** The shell keeps the keyboard, too, when the chat is not as the page sees it, as when it has only just opened. */
  readonly letGo: (
    inUse: boolean,
    sees: TrayShown["kind"],
  ) => Promise<KeyboardLet>;
  /** Tells each time the overlay's window gains or loses the keyboard. */
  readonly keyboard: (told: (has: boolean) => void) => () => void;
};

export type TrayHolds = "talk" | "line";

export const OVERLAY_QUERY = "overlay";

export const overlaidIn = (search: string): boolean =>
  new URLSearchParams(search).has(OVERLAY_QUERY);
