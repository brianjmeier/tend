import { useEffect, useRef } from "react";

import type { SayId } from "../../../../packages/protocol/src/index";
import type { Place } from "../shell/tabs";
import {
  broughtBack,
  keepSends,
  keptSendsIn,
  type Change,
  type Sends,
} from "./outgoing";

export const useKeptSends = (
  place: Place,
  sends: Sends,
  change: (change: Change) => void,
): void => {
  const mine = useRef<ReadonlySet<SayId> | null>(null);

  useEffect(() => {
    const back = mine.current === null ? keptSendsIn(place) : [];
    if (back.length > 0) change(broughtBack(back));
    mine.current = keepSends(place, mine.current ?? new Set(), sends);
  }, [sends]);
};
