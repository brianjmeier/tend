import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Looked } from "./talks";

export const BOARD_BEHIND = "Board: ";

export type Unsent = { readonly words: string; readonly files: number };

export const NOTHING_UNSENT: Unsent = { words: "", files: 0 };

export type UnsentStore = {
  readonly watch: (tendy: TendyId, changed: () => void) => () => void;
  readonly now: (tendy: TendyId) => Unsent;
};

export type TalksHeld = {
  readonly faces: readonly TendyId[];
  readonly looked: Looked;
  readonly unsent: UnsentStore;
  readonly open: (tendy: TendyId, writing: boolean) => void;
  readonly leave: () => void;
  readonly list: () => ReactNode;
  readonly under: boolean;
  readonly writes: TendyId | null;
  readonly board: (tendy: TendyId) => ReactNode;
  readonly boardOf: TendyId | null;
  readonly showBoard: (tendy: TendyId | null) => void;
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
