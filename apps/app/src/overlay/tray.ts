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
  readonly letGo: (inUse: boolean) => Promise<KeyboardLet>;
};

export type TrayHolds = "talk" | "line";

export const OVERLAY_QUERY = "overlay";

export const overlaidIn = (search: string): boolean =>
  new URLSearchParams(search).has(OVERLAY_QUERY);
