import { useCallback, useEffect, useRef, useState } from "react";

import type { Row, TendyId } from "../../../../packages/protocol/src/index";
import { readKept, writeKept } from "../composer/stash";
import { useTimers } from "../kit/timers";
import type { Place } from "../shell/tabs";
import type { Anchor, ScrollAnchor } from "./scroll";
import { useVisibility } from "./visibility";
import { NOTHING_REVEALED, revealAt, shownOf, type Reveal } from "./window";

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

/** The last row said that the person had read when they left. */
export const readIn = (value: unknown): number | null => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const { read } = value as Record<string, unknown>;
  return whole(read) ? read : null;
};

const keptOf = (reading: Reading, read: number | null): unknown => ({
  ...(reading.kind === "end" ? { end: true } : reading.at),
  ...(read === null ? {} : { read }),
});

export const readingAt = (
  anchor: ScrollAnchor | null,
  following: boolean,
): Reading =>
  following || anchor === null || anchor.row === "fork"
    ? AT_THE_END
    : { kind: "at", at: anchor };

export const revealedTo = (
  rows: readonly Row[],
  row: number,
): Reveal | null => {
  const at = rows.findIndex((one) => one.n === row);
  if (at < 0) return null;
  const shown = shownOf(rows, NOTHING_REVEALED, false);
  return revealAt(rows, shown.boundary, Math.min(shown.start, at));
};

export type KeptReading = {
  readonly first: Reading;
  readonly readBefore: number | null;
  readonly note: (reading: Reading) => void;
  readonly noteRead: (row: number | null) => void;
};

export const useKeptReading = (place: Place): KeptReading => {
  const timers = useTimers();
  const visibility = useVisibility();
  const [kept] = useState(() => readKept(place));
  const [first] = useState<Reading>(() => readingOf(kept));
  const [readBefore] = useState(() => readIn(kept));
  const read = useRef(readBefore);
  const reading = useRef(first);
  const written = useRef(JSON.stringify(keptOf(first, readBefore)));
  const pending = useRef<Reading | null>(null);
  const timer = useRef<unknown>(null);
  const flush = useCallback((): void => {
    const at = pending.current;
    pending.current = null;
    timers.clearTimeout(timer.current);
    if (at === null) return;
    reading.current = at;
    const keeps = keptOf(at, read.current);
    const text = JSON.stringify(keeps);
    if (text === written.current) return;
    written.current = text;
    writeKept(place, keeps);
  }, [place, timers]);
  const note = useCallback(
    (at: Reading): void => {
      pending.current = at;
      timers.clearTimeout(timer.current);
      timer.current = timers.setTimeout(flush, KEPT_AFTER_MS);
    },
    [flush, timers],
  );
  const noteRead = useCallback(
    (row: number | null): void => {
      if (row === null || row === read.current) return;
      read.current = row;
      note(pending.current ?? reading.current);
    },
    [note],
  );
  useEffect(
    () => visibility.watch((seen) => (seen === "hidden" ? flush() : undefined)),
    [visibility, flush],
  );
  useEffect(() => flush, [flush]);
  return { first, readBefore, note, noteRead };
};
