import { createContext } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";

export type ArchiveSearch = {
  readonly query: string;
  readonly selected: TendyId | null;
};

export type KeptSearch = {
  readonly read: () => ArchiveSearch;
  readonly keep: (search: ArchiveSearch) => void;
};

export const FRESH_SEARCH: ArchiveSearch = { query: "", selected: null };

export const FORGOTTEN_SEARCH: KeptSearch = {
  read: () => FRESH_SEARCH,
  keep: () => {},
};

export const keptSearch = (): KeptSearch => {
  let held = FRESH_SEARCH;
  return {
    read: () => held,
    keep: (search) => {
      held = search;
    },
  };
};

export const ArchiveSearchKept = createContext<KeptSearch>(FORGOTTEN_SEARCH);
