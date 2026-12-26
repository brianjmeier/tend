import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Looked } from "./talks";

/** How the line that opens a board begins. */
export const BOARD_BEHIND = "Board: ";

export type Unsent = { readonly words: string; readonly files: number };

export const NOTHING_UNSENT: Unsent = { words: "", files: 0 };

export type UnsentStore = {
  readonly watch: (tendy: TendyId, changed: () => void) => () => void;
  readonly now: (tendy: TendyId) => Unsent;
};

/** What a phone's list and pages are handed: who stands over a page, what is new, what is unsent, and the ways between them. */
export type TalksHeld = {
  readonly faces: readonly TendyId[];
  readonly looked: Looked;
  readonly unsent: UnsentStore;
  readonly open: (tendy: TendyId, writing: boolean) => void;
  readonly leave: () => void;
  /** The list as it lies under a page that is dragged off it. */
  readonly list: () => ReactNode;
  /** Whether this list only lies under a page, and is nowhere to talk from. */
  readonly under: boolean;
  readonly writes: TendyId | null;
  readonly board: (tendy: TendyId) => ReactNode;
  /** Whose board lies open over its talk. */
  readonly boardOf: TendyId | null;
  readonly showBoard: (tendy: TendyId | null) => void;
  /** What Tend says about a press, drawn again over the board that covers it. */
  readonly notice: () => ReactNode;
};

const NOTHING_HELD: TalksHeld = {
  faces: [],
  looked: {},
  unsent: { watch: () => () => {}, now: () => NOTHING_UNSENT },
  open: () => {},
  leave: () => {},
  list: () => null,
  under: false,
  writes: null,
  board: () => null,
  boardOf: null,
  showBoard: () => {},
  notice: () => null,
};

export const TalksContext = createContext<TalksHeld>(NOTHING_HELD);

export const useTalksHeld = (): TalksHeld => useContext(TalksContext);

export const useUnsent = (tendy: TendyId): Unsent => {
  const { unsent } = useTalksHeld();
  return useSyncExternalStore(
    (changed) => unsent.watch(tendy, changed),
    () => unsent.now(tendy),
  );
};
