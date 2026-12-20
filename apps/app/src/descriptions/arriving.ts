import { createContext } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { readKept, writeKept, type Stashes } from "../composer/stash";
import type { MovedBy } from "../screen/moved-by";

export type StartedFrom = {
  readonly card: DOMRectReadOnly;
  readonly peek: DOMRectReadOnly;
};

export type Entrance = "rappel" | "brief" | "instant";

export type Arriving = {
  readonly tendy: TendyId;
  readonly kind: Exclude<Entrance, "instant">;
  readonly from: StartedFrom | null;
  readonly landed: () => void;
};

const STARTED_KEY = "tend.tendy.started";

// Only the check and write need to be exclusive. Never wait on another
// window's network request or animation to show a confirmed board.
const claimFirst = async (claim: () => boolean): Promise<boolean> => {
  try {
    const locks = globalThis.navigator?.locks;
    if (locks)
      return await locks.request(
        STARTED_KEY,
        { ifAvailable: true },
        (lock) => lock !== null && claim(),
      );
  } catch {
    // Some webviews allow local storage but deny locks.
  }
  return claim();
};

export const entrancesIn = (stashes: Stashes) => {
  const place = stashes(STARTED_KEY);
  let startedHere = false;
  const alreadyStarted = () => startedHere || readKept(place) === true;
  return {
    next: (by: MovedBy, still: boolean): Entrance => {
      if (by === "keys" || still) return "instant";
      return alreadyStarted() ? "brief" : "rappel";
    },
    confirmed: async (planned: Entrance): Promise<Entrance> => {
      const first =
        !alreadyStarted() &&
        (await claimFirst(() => {
          if (alreadyStarted()) return false;
          writeKept(place, true);
          return true;
        }));
      startedHere = true;
      return planned === "rappel" && !first ? "brief" : planned;
    },
  };
};

export const ArrivingTendy = createContext<Arriving | null>(null);
