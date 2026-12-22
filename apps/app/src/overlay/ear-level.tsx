import { useEffect, useRef, type CSSProperties } from "react";

import { Icon } from "../kit/icons";
import type { Level } from "./companion";
import type { EarState } from "./watch";

export const BAR_WEIGHTS = [0.55, 0.8, 1, 0.8, 0.55] as const;

export function SenseMarks({
  watching,
  ear,
  level,
}: {
  readonly watching: boolean;
  readonly ear: EarState;
  readonly level: Level;
}) {
  return (
    <span className="pointer-events-none absolute bottom-1.5 left-1/2 flex -translate-x-1/2 items-end gap-1.5">
      {watching ? (
        <span data-watch-mark="" aria-hidden="true" className="text-accent">
          <Icon name="eye" size={12} />
        </span>
      ) : null}
      <EarLevel ear={ear} level={level} />
    </span>
  );
}

function EarLevel({
  ear,
  level,
}: {
  readonly ear: EarState;
  readonly level: Level;
}) {
  const row = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const drawn = (): void =>
      row.current?.style.setProperty("--level", String(level.read()));
    drawn();
    return level.subscribe(drawn);
  }, [level]);
  if (ear === "off") return null;
  if (ear === "deaf")
    return (
      <span
        data-ear-level="deaf"
        aria-hidden="true"
        className="text-waits-text"
      >
        <Icon name="mic-off" size={12} />
      </span>
    );
  return (
    <span
      ref={row}
      data-ear-level={ear}
      data-ear={ear}
      aria-hidden="true"
      className="ear-level"
    >
      {BAR_WEIGHTS.map((weight, at) => (
        <span key={at} style={{ "--weight": weight } as CSSProperties} />
      ))}
    </span>
  );
}
