import { useEffect, useState } from "react";

import type { Clock } from "../../../../packages/world/src/index";

export type StandTimers = Pick<Clock, "setTimeout" | "clearTimeout">;

export const PRESSED_AFTER_MS = 500;

/** Whether this has been there for half a second. A press before that was meant for what was there first. */
export const useStoodAWhile = (what: string, clock: StandTimers): boolean => {
  const [stood, setStood] = useState<string | null>(null);
  useEffect(() => {
    const timer = clock.setTimeout(() => setStood(what), PRESSED_AFTER_MS);
    return () => clock.clearTimeout(timer);
  }, [what, clock]);
  return stood === what;
};
