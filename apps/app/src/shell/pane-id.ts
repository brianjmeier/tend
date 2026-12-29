import { createContext } from "react";
import type { TendyId } from "../../../../packages/protocol/src/index";
import type { PaneId } from "./layout";

export const PaneIdentity = createContext<PaneId | null>(null);

export const GardenCoverTarget = createContext<HTMLElement | null | undefined>(
  undefined,
);

export const chatKey = (pane: PaneId | null, tendy: TendyId): string =>
  `${pane ?? "single"}:${tendy}`;
