export type TrayShown = {
  readonly kind: "away" | "open" | "told";
  readonly left: boolean;
  readonly up: boolean;
};

export const AT_REST = { width: 112, height: 120 } as const;

/** What the shell did with the keyboard. It keeps it where the page says that the person uses it. */
export type KeyboardLet = "elsewhere" | "let-go" | "kept";

export type TrayPort = {
  readonly watch: (shown: (now: TrayShown) => void) => () => void;
  readonly press: () => void;
  readonly putAway: () => void;
  readonly drag: () => void;
  readonly holds: (kind: TrayHolds) => void;
  readonly tell: (telling: boolean) => void;
  readonly settled: () => void;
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
