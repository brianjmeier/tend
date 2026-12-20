import { useLayoutEffect, useRef, useState, type FocusEvent } from "react";
import { useTimers } from "./timers";

// The visual countdown and the dismissal deadline use the same active time.
// Moving from one button to another, or hovering while focused, keeps it paused.
export function useNoticeTimer(
  identity: unknown,
  ms: number | null,
  expire: () => void,
  exitMs = 0,
) {
  const timers = useTimers();
  const done = useRef(expire);
  done.current = expire;
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const paused = hover || focus;
  const [clock, setClock] = useState(() => ({
    identity,
    ms,
    startedAt: timers.now(),
    pausedAt: null as number | null,
    leaving: false,
  }));
  if (identity !== clock.identity || ms !== clock.ms) {
    const now = timers.now();
    setClock({
      identity,
      ms,
      startedAt: now,
      pausedAt: paused ? now : null,
      leaving: false,
    });
  } else if (paused && clock.pausedAt === null) {
    setClock({ ...clock, pausedAt: timers.now() });
  } else if (!paused && clock.pausedAt !== null) {
    setClock({
      ...clock,
      startedAt: clock.startedAt + timers.now() - clock.pausedAt,
      pausedAt: null,
    });
  }

  const { startedAt, leaving } = clock;
  useLayoutEffect(() => {
    if (ms === null || paused) return;
    const remaining = Math.max(0, startedAt + ms - timers.now());
    const end = timers.setTimeout(() => done.current(), remaining);
    const leave =
      exitMs > 0
        ? timers.setTimeout(
            () => setClock((previous) => ({ ...previous, leaving: true })),
            Math.max(0, remaining - exitMs),
          )
        : null;
    return () => {
      timers.clearTimeout(end);
      if (leave !== null) timers.clearTimeout(leave);
    };
  }, [identity, ms, paused, startedAt, timers, exitMs]);

  return {
    startedAt,
    paused,
    leaving,
    events: {
      onMouseEnter: () => {
        if (!leaving) setHover(true);
      },
      onMouseLeave: () => setHover(false),
      onFocus: () => {
        if (!leaving) setFocus(true);
      },
      onBlur: (event: FocusEvent<HTMLElement>) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setFocus(false);
      },
    },
  };
}
