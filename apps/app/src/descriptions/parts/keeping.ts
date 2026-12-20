import { useEffect, useRef } from "react";

import { writeKept } from "../../composer/stash";
import { useTimers } from "../../kit/timers";
import type { Place } from "../../shell/tabs";

const KEPT_AFTER_MS = 300;

export function useKeeping<Kept>(place: Place, kept: Kept | null): void {
  const timers = useTimers();
  const written = useRef(kept);
  const pending = useRef<Kept | null>(null);
  useEffect(() => {
    if (kept === null || kept === written.current) return;
    pending.current = kept;
    const timer = timers.setTimeout(() => {
      writeKept(place, kept);
      written.current = kept;
      pending.current = null;
    }, KEPT_AFTER_MS);
    return () => timers.clearTimeout(timer);
  }, [kept, place, timers]);
  useEffect(
    () => () => {
      if (pending.current !== null) writeKept(place, pending.current);
    },
    [place],
  );
}
