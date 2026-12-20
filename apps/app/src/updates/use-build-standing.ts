import { useEffect, useState } from "react";

import type { Clock } from "../../../../packages/world/src/index";
import { buildStandingOf, type Builds, type BuildStanding } from "./updates";

export const BUILDS_EVERY_MS = 2_000;

export const useBuildStanding = (
  builds: () => Promise<Builds>,
  clock: Clock,
  again: number,
): BuildStanding => {
  const [standing, setStanding] = useState<BuildStanding>({ kind: "settling" });
  const [started] = useState(() => clock.monotonic());
  useEffect(() => {
    let active = true;
    let waiting: unknown = null;
    const ask = (): void => {
      void builds().then(
        (answer) => {
          if (!active) return;
          const next = buildStandingOf(answer, clock.monotonic() - started);
          setStanding(next);
          if (next.kind !== "same")
            waiting = clock.setTimeout(ask, BUILDS_EVERY_MS);
        },
        () => {
          if (active) waiting = clock.setTimeout(ask, BUILDS_EVERY_MS);
        },
      );
    };
    ask();
    return () => {
      active = false;
      if (waiting !== null) clock.clearTimeout(waiting);
    };
  }, [builds, clock, started, again]);
  return standing;
};
