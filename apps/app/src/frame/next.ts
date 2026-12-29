import type { Tendy } from "../../../../packages/view/src/index";
import { pathTo } from "../../../../packages/view/src/fill";
import { inTreeOrder, waitersIn, type Live } from "../descriptions/live";

export type Waiting = {
  readonly asker: Tendy;
  readonly top: Tendy;
  readonly inside: boolean;
};

export const NONE_DRAWN: ReadonlySet<string> = new Set();

export const nextWaiting = (
  live: Live,
  drawn: ReadonlySet<string>,
): Waiting | null => {
  const waiters = new Set(waitersIn(live));
  const placed = inTreeOrder(live).map((asker) => {
    const path = pathTo(live.data, asker.id);
    return {
      asker,
      top: path[1] ?? asker,
      inside: path.some((tendy) => tendy.id === live.here),
    };
  });
  const at = placed.findIndex(({ asker }) => asker.id === live.here);
  const round = [...placed.slice(at + 1), ...placed.slice(0, Math.max(at, 0))];
  return (
    round.find(({ asker }) => waiters.has(asker.id) && !drawn.has(asker.id)) ??
    null
  );
};

export const waitingHere = (live: Live): Tendy | null =>
  waitersIn(live).includes(live.here)
    ? (live.data.tendies.find((tendy) => tendy.id === live.here) ?? null)
    : null;
