import { useCallback, useEffect, useRef, useState } from "react";

import type { Row, TendyId } from "../../../../packages/protocol/src/index";
import { readKept, writeKept } from "../composer/stash";
import { useTimers } from "../kit/timers";
import type { Place } from "../shell/tabs";
import type { Anchor } from "./scroll";
import { useVisibility } from "./visibility";
import { NOTHING_REVEALED, revealedMore, shownOf, type Reveal } from "./window";

export type Reading =
  { readonly kind: "end" } | { readonly kind: "at"; readonly at: Anchor };

export const AT_THE_END: Reading = { kind: "end" };

const KEPT_AFTER_MS = 300;

export const readingKey = (tendy: TendyId): string =>
  `tend.chat.reading.${tendy}`;

const whole = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

export const readingOf = (value: unknown): Reading => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return AT_THE_END;
  const { row, offset } = value as Record<string, unknown>;
  if (!whole(row) || typeof offset !== "number" || !Number.isFinite(offset))
    return AT_THE_END;
  return { kind: "at", at: { row, offset } };
};

const keptOf = (reading: Reading): unknown =>
  reading.kind === "end" ? { end: true } : reading.at;

export const readingAt = (
  anchor: Anchor | null,
  following: boolean,
): Reading =>
  following || anchor === null ? AT_THE_END : { kind: "at", at: anchor };

export const revealedTo = (
  rows: readonly Row[],
  row: number,
): Reveal | null => {
  const at = rows.findIndex((one) => one.n === row);
  if (at < 0) return null;
  const shown = shownOf(rows, NOTHING_REVEALED, false);
  return at >= shown.start
    ? NOTHING_REVEALED
    : revealedMore(NOTHING_REVEALED, shown.boundary, shown.start - at);
};

export type KeptReading = {
  readonly first: Reading;
  readonly note: (reading: Reading) => void;
};

export const useKeptReading = (place: Place): KeptReading => {
  const timers = useTimers();
  const visibility = useVisibility();
  const [first] = useState<Reading>(() => readingOf(readKept(place)));
  const written = useRef(JSON.stringify(keptOf(first)));
  const pending = useRef<Reading | null>(null);
  const timer = useRef<unknown>(null);
  const flush = useCallback((): void => {
    const reading = pending.current;
    pending.current = null;
    timers.clearTimeout(timer.current);
    if (reading === null) return;
    const text = JSON.stringify(keptOf(reading));
    if (text === written.current) return;
    written.current = text;
    writeKept(place, keptOf(reading));
  }, [place, timers]);
  const note = useCallback(
    (reading: Reading): void => {
      pending.current = reading;
      timers.clearTimeout(timer.current);
      timer.current = timers.setTimeout(flush, KEPT_AFTER_MS);
    },
    [flush, timers],
  );
  useEffect(
    () => visibility.watch((seen) => (seen === "hidden" ? flush() : undefined)),
    [visibility, flush],
  );
  useEffect(() => flush, [flush]);
  return { first, note };
};
