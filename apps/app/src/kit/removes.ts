import type { MouseEvent } from "react";

import { useTimers, type Timers } from "./timers";

const MOMENT_MS = 600;

const SAME_PLACE_PX = 16;

type Pressed = { readonly at: number; readonly x: number; readonly y: number };

const last = new WeakMap<Timers, Pressed>();

// A removed row lets the next one move under the pointer, so a double press would remove that one too. A finger's second tap counts as a first click in WebKit, so the time and the place tell it, not the click count.
export const useRemoves = (): ((
  remove: () => void,
) => (event: MouseEvent) => void) => {
  const timers = useTimers();
  return (remove) =>
    ({ clientX: x, clientY: y, detail }) => {
      // A press by a key or a screen reader has no pointer for a row to move under.
      if (detail === 0) return remove();
      const at = timers.now();
      const was = last.get(timers);
      if (
        was !== undefined &&
        at - was.at < MOMENT_MS &&
        Math.hypot(x - was.x, y - was.y) < SAME_PLACE_PX
      )
        return;
      last.set(timers, { at, x, y });
      remove();
    };
};
