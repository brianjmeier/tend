import { useEffect, useState } from "react";

import { buildCalled } from "../../../../packages/protocol/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import { WindowShows } from "../start/opening-view";
import {
  releaseName,
  runningName,
  type UpdateSnapshot,
  type UpdatesPort,
} from "./updates";

export const REFRESH_LIMIT_MS = 120_000;

export type Refreshing =
  | { readonly kind: "none" }
  | {
      readonly kind: "starting" | "late";
      readonly from: string;
      readonly to: string;
    };

export const useRefreshing = (
  port: UpdatesPort | null,
  clock: Clock,
): Refreshing => {
  const [snapshot, setSnapshot] = useState<UpdateSnapshot | null>(null);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (port === null) return;
    let live = true;
    port.state().then(
      (next) => {
        if (live) setSnapshot(next);
      },
      () => {},
    );
    const timer = clock.setTimeout(() => setLate(true), REFRESH_LIMIT_MS);
    return () => {
      live = false;
      clock.clearTimeout(timer);
    };
  }, [port, clock]);
  if (snapshot === null || snapshot.refreshedFrom === null)
    return { kind: "none" };
  return {
    kind: late ? "late" : "starting",
    from: `Tend ${releaseName(buildCalled(snapshot.refreshedFrom))}`,
    to: runningName(snapshot),
  };
};

export function StartingNewTend({
  refreshing,
}: {
  readonly refreshing: { readonly from: string; readonly to: string };
}) {
  return (
    <div
      className="fades-in flex h-full min-h-dvh flex-col items-center justify-center gap-2 bg-paper px-5 text-center text-ink"
      data-app=""
      data-refreshing=""
    >
      <WindowShows kind="notice" />
      <h1
        role="status"
        aria-busy="true"
        className="m-0 text-pane-title font-semibold motion-safe:animate-pulse"
      >
        Starting the new Tend…
      </h1>
      <p className="m-0 max-w-[32rem] text-ui text-muted break-words">
        {refreshing.to} replaces {refreshing.from}.
      </p>
    </div>
  );
}
