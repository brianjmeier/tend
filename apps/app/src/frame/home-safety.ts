import { createContext } from "react";

import type { ListedSetting } from "../../../../packages/protocol/src/index";
import type { Picks } from "../kit/route-picker";

export const offWords = (name: string): string =>
  `Safety is off for ${name} because no reviewer is chosen, so every call runs unchecked.`;

export const HomeSafety = createContext<{
  readonly missing: boolean;
  readonly report: (missing: boolean) => void;
}>({ missing: false, report: () => {} });

export const safetyGateOf = (listed: readonly ListedSetting[]) =>
  listed.find((one) => one.setting.control.kind === "gate");

export const reviewerMissing = (served: Picks): boolean =>
  served.kind === "read" && served.pickable.ladders.length === 0;
