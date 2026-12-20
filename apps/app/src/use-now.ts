import { useEffect, useState } from "react";

import type { Clock } from "../../../packages/world/src/index";
import type { Every } from "./conversation/transcript";

export const NOW_EVERY_MS = 60_000;

export const useNow = (
  clock: Pick<Clock, "now">,
  every: Every,
  periodMs: number,
): number => {
  const [now, setNow] = useState(() => clock.now());
  useEffect(
    () => every(periodMs, () => setNow(clock.now())),
    [clock, every, periodMs],
  );
  return now;
};
