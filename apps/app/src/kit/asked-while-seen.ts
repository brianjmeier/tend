import { useEffect, useRef } from "react";

import { useBoxSeen, type Seen } from "../transcript/visibility";
import { useTimers, type Timers } from "./timers";

export type Heard = "again" | "settled";

type Asking = {
  readonly seen: (seen: Seen) => void;
  readonly stop: () => void;
};

export const askedWhileSeen = <T>(
  timers: Timers,
  ms: number,
  read: () => Promise<T>,
  heard: (answer: T) => Heard,
): Asking => {
  let live = true;
  let shown = false;
  let asking = false;
  let settled = false;
  let timer: unknown = null;
  const ask = async (): Promise<void> => {
    timer = null;
    asking = true;
    const answer = await read();
    asking = false;
    if (!live) return;
    settled = heard(answer) === "settled";
    if (shown && !settled) timer = timers.setTimeout(() => void ask(), ms);
  };
  void ask();
  return {
    seen: (seen) => {
      shown = seen === "shown";
      if (!shown) {
        timers.clearTimeout(timer);
        timer = null;
        return;
      }
      if (timer === null && !asking && !settled)
        timer = timers.setTimeout(() => void ask(), ms);
    },
    stop: () => {
      live = false;
      timers.clearTimeout(timer);
    },
  };
};

export const useAskedWhileSeen = <T>(
  box: HTMLElement | null,
  ms: number,
  read: () => Promise<T>,
  heard: (answer: T) => Heard,
  askedFor: unknown,
): void => {
  const timers = useTimers();
  const seen = useBoxSeen(box);
  const hearing = useRef(heard);
  hearing.current = heard;
  const seenNow = useRef(seen);
  seenNow.current = seen;
  const asking = useRef<Asking | null>(null);
  useEffect(() => {
    const made = askedWhileSeen(timers, ms, read, (answer: T) =>
      hearing.current(answer),
    );
    made.seen(seenNow.current);
    asking.current = made;
    return made.stop;
  }, [timers, ms, read, askedFor]);
  useEffect(() => asking.current?.seen(seen), [seen]);
};
