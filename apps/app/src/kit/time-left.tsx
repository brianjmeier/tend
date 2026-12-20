import { useLayoutEffect, useState } from "react";

import { useTimers } from "./timers";

const SECOND_MS = 1_000;

const secondsWord = (seconds: number): string =>
  seconds === 1 ? "1 second left" : `${seconds} seconds left`;

export type Stand = { readonly startedAt: number; readonly ms: number };

export function TimeLeft({
  stand,
  paused,
  still,
}: {
  readonly stand: Stand;
  readonly paused: boolean;
  readonly still: boolean;
}) {
  return (
    <Shrink
      key={`${stand.startedAt}:${stand.ms}`}
      stand={stand}
      paused={paused}
      still={still}
    />
  );
}

function Shrink({
  stand,
  paused,
  still,
}: {
  readonly stand: Stand;
  readonly paused: boolean;
  readonly still: boolean;
}) {
  const timers = useTimers();
  const [elapsed] = useState(() =>
    Math.min(stand.ms, Math.max(0, timers.now() - stand.startedAt)),
  );
  const [leftMs, setLeftMs] = useState(stand.ms - elapsed);
  useLayoutEffect(() => {
    let tick: unknown = null;
    const read = () => {
      const remaining = Math.max(
        0,
        Math.min(stand.ms, stand.startedAt + stand.ms - timers.now()),
      );
      setLeftMs(remaining);
      if (!paused && remaining > 0)
        tick = timers.setTimeout(read, remaining % SECOND_MS || SECOND_MS);
    };
    read();
    return () => {
      if (tick !== null) timers.clearTimeout(tick);
    };
  }, [stand.startedAt, stand.ms, paused, timers]);
  const steps = Math.max(1, Math.ceil(stand.ms / SECOND_MS));
  return (
    <span
      role="progressbar"
      aria-label="Time left"
      aria-valuemin={0}
      aria-valuemax={stand.ms}
      aria-valuenow={leftMs}
      aria-valuetext={secondsWord(Math.ceil(leftMs / SECOND_MS))}
      data-time-left={paused ? "paused" : "running"}
      style={{
        animationDuration: `${stand.ms}ms`,
        animationDelay: `${-elapsed}ms`,
        animationPlayState: paused ? "paused" : "running",
        animationTimingFunction: still ? `steps(${steps}, end)` : "linear",
      }}
      className="pointer-events-none absolute bottom-0 left-0 h-[2px] w-full origin-left animate-time-left bg-accent"
    />
  );
}
