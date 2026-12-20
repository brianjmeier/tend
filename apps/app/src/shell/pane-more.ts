import { createContext, useContext } from "react";

import type { MenuItem } from "../kit/menu";

export type PaneMore = {
  readonly items: readonly MenuItem[];
  readonly claim: () => () => void;
};

export const PaneMoreContext = createContext<PaneMore | null>(null);

export const usePaneMore = (): PaneMore | null => useContext(PaneMoreContext);
