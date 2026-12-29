import type { OnScreen } from "../../../../packages/protocol/src/overlay";
import type { SpriteSize } from "../face/sprite";

export type TrayShown = {
  readonly kind: "away" | "open" | "told";
  readonly left: boolean;
  readonly up: boolean;
};

export const AT_REST = { width: 112, height: 120 } as const;

export type KeyboardLet = "elsewhere" | "let-go" | "kept";
export const DRAWN_AS: SpriteSize = "big";

export type TrayPort = {
  readonly seat: () => Promise<OnScreen>;
  readonly watch: (shown: (now: TrayShown) => void) => () => void;
  readonly press: () => void;
  readonly putAway: () => void;
  readonly drag: () => void;
  readonly holds: (kind: TrayHolds) => void;
  readonly tell: (telling: boolean) => void;
  readonly settled: () => void;
  readonly outOfCaptures: (out: boolean) => Promise<void>;
  readonly letGo: (
    inUse: boolean,
    sees: TrayShown["kind"],
  ) => Promise<KeyboardLet>;
  readonly keyboard: (told: (has: boolean) => void) => () => void;
};

export type TrayHolds = "talk" | "line";

export const OVERLAY_QUERY = "overlay";

export const overlaidIn = (search: string): boolean =>
  new URLSearchParams(search).has(OVERLAY_QUERY);
