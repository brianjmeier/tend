import { createContext } from "react";
import type { TendyId } from "../../../../packages/protocol/src/index";
import type { PaneId } from "./layout";

// The same agent can be open twice. Mobile and standalone boards have no split panes.
export const PaneIdentity = createContext<PaneId | null>(null);

export const chatKey = (pane: PaneId | null, tendy: TendyId): string =>
  `${pane ?? "single"}:${tendy}`;
