import type { Tendy } from "../../../../packages/view/src/index";
import { pathTo } from "../../../../packages/view/src/fill";
import { waitersIn, type Live } from "../descriptions/live";

export type Waiting = {
  readonly asker: Tendy;
  readonly top: Tendy;
  readonly inside: boolean;
};

type Placed = Waiting & { readonly apart: number };

const shared = (one: readonly Tendy[], other: readonly Tendy[]): number => {
  const mismatch = one.findIndex((tendy, at) => other[at]?.id !== tendy.id);
  return mismatch < 0 ? Math.min(one.length, other.length) : mismatch;
};

export const nearestWaiting = (live: Live): Waiting | null => {
  const { data } = live;
  const from = pathTo(data, live.here);
  const placed = waitersIn(live)
    .filter((waiter) => waiter !== live.here)
    .flatMap((waiter): readonly Placed[] => {
      const to = pathTo(data, waiter);
      const asker = to.at(-1);
      const top = to[1] ?? to[0];
      if (asker === undefined || top === undefined) return [];
      const common = shared(from, to);
      return [
        {
          asker,
          top,
          inside: common === from.length,
          apart: from.length - common + (to.length - common),
        },
      ];
    });
  const nearest = placed.reduce<Placed | null>(
    (kept, each) => (kept === null || each.apart < kept.apart ? each : kept),
    null,
  );
  return nearest === null
    ? null
    : { asker: nearest.asker, top: nearest.top, inside: nearest.inside };
};

// The Tendy here, when it is one that waits on the person: T must not say nothing here needs them.
export const waitingHere = (live: Live): Tendy | null =>
  waitersIn(live).includes(live.here)
    ? (live.data.tendies.find((tendy) => tendy.id === live.here) ?? null)
    : null;
