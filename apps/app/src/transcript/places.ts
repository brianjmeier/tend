import { createContext } from "react";

import type {
  CardNaming,
  PageId,
  ThreadAbout,
} from "../../../../packages/protocol/src/index";

export type Places = {
  readonly shows: (page: PageId) => boolean;
  readonly named: CardNaming;
  readonly open: (thread: ThreadAbout) => void;
};

export const PlacesContext = createContext<Places | null>(null);
