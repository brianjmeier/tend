import { useEffect, useState } from "react";

import { thrownWords, type Clock } from "../../../../packages/world/src/index";
import type { Every } from "../conversation/transcript";
import type { Nearby, NearbyComputer, Surface } from "./surface";

export const NEARBY_EVERY_MS = 500;

export const NONE_FOUND_MS = 4_000;

export const FAILURES_HELD = NONE_FOUND_MS / NEARBY_EVERY_MS;

export type Looked =
  | { readonly kind: "looking" }
  | { readonly kind: "found"; readonly computers: readonly NearbyComputer[] }
  | { readonly kind: "none" }
  | { readonly kind: "denied" }
  | Failed;

type Failed = { readonly kind: "failed"; readonly why: string };

type Heard = Nearby | Failed;

const lookedOf = (nearby: Heard | null, waited: boolean): Looked => {
  if (nearby?.kind === "denied" || nearby?.kind === "failed") return nearby;
  if (nearby !== null && nearby.computers.length > 0)
    return { kind: "found", computers: nearby.computers };
  return waited ? { kind: "none" } : { kind: "looking" };
};

const foundIn = (nearby: Heard | null): boolean =>
  nearby?.kind === "searching" && nearby.computers.length > 0;

const sameNearby = (was: Heard | null, now: Heard): boolean =>
  JSON.stringify(was) === JSON.stringify(now);

export const useNearby = (
  surface: Surface,
  every: Every,
  clock: Pick<Clock, "setTimeout" | "clearTimeout">,
  on: boolean,
): Looked => {
  const [nearby, setNearby] = useState<Heard | null>(null);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!on) return;
    let current = true;
    let failures = 0;
    setNearby(null);
    setWaited(false);
    const read = (): void => {
      void surface
        .nearby()
        .catch((error: unknown): Heard => ({
          kind: "failed",
          why: thrownWords(error),
        }))
        .then((said) => {
          if (!current || said === null) return;
          failures = said.kind === "failed" ? failures + 1 : 0;
          const passing = failures > 0 && failures <= FAILURES_HELD;
          setNearby((was) =>
            (passing && foundIn(was)) || sameNearby(was, said) ? was : said,
          );
        });
    };
    read();
    const stop = every(NEARBY_EVERY_MS, read);
    const timer = clock.setTimeout(() => setWaited(true), NONE_FOUND_MS);
    return () => {
      current = false;
      stop();
      clock.clearTimeout(timer);
      void surface.ask({ kind: "stopNearby" });
    };
  }, [surface, every, clock, on]);
  return lookedOf(nearby, waited);
};
