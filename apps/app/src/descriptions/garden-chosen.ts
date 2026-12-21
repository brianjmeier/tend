import { useContext } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { listedAt } from "../../../../packages/view/src/index";
import { GardenDraft } from "../shell/garden-draft";
import { gardenInView, type Live } from "./live";

export const useGardenChosen = (live: Live): TendyId | null => {
  const current = useContext(GardenDraft)?.draft?.visible
    ? null
    : gardenInView(live);
  return current === null ? null : listedAt(live.data, current);
};
