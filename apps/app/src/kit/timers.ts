import { createContext, useContext, useMemo } from "react";

import type { Clock } from "../../../../packages/world/src/index";
import type { Every } from "../conversation/transcript";

export type Timers = Pick<Clock, "now" | "setTimeout" | "clearTimeout">;

export const TimersContext = createContext<Timers | null>(null);

export const useTimers = (): Timers => {
  const timers = useContext(TimersContext);
  if (timers === null)
    throw new Error("The app's timers are handed in at its root.");
  return timers;
};

export const everyOf =
  (timers: Timers): Every =>
  (ms, act) => {
    let timer: unknown = null;
    const tick = (): void => {
      timer = timers.setTimeout(tick, ms);
      act();
    };
    timer = timers.setTimeout(tick, ms);
    return () => timers.clearTimeout(timer);
  };

export const useEvery = (): Every => {
  const timers = useTimers();
  return useMemo(() => everyOf(timers), [timers]);
};
