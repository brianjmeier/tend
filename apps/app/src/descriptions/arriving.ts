import { createContext } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { readKept, writeKept, type Stashes } from "../composer/stash";
import type { MovedBy } from "../screen/moved-by";
import type { Place } from "../shell/tabs";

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

const OPENED_KEY = "tend.open";

type Claim = () => boolean;

/** Says whether this window is the first to make the claim. */
export type Claims = (claim: Claim) => Promise<boolean>;

const locksHere = (): LockManager | undefined => globalThis.navigator?.locks;

// Only the check and write need to be exclusive. Never wait on another
// window's network request or animation to show a confirmed board.
const claimFirst: Claims = async (claim) => {
  try {
    const locks = locksHere();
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

/** The first window keeps the claim for as long as it is open. */
export const claimWhileOpen: Claims = (claim) =>
  new Promise((resolve) => {
    const locks = locksHere();
    if (!locks) return resolve(claim());
    locks
      .request(OPENED_KEY, { ifAvailable: true }, (lock) => {
        resolve(lock !== null && claim());
        return lock === null ? undefined : new Promise<void>(() => {});
      })
      .catch(() => resolve(claim()));
  });

export type Entrances = {
  readonly next: (by: MovedBy, still: boolean) => Entrance;
  readonly confirmed: (planned: Entrance) => Promise<Entrance>;
};

export const entrancesAt = (place: Place, claims: Claims): Entrances => {
  let startedHere = false;
  const alreadyStarted = () => startedHere || readKept(place) === true;
  return {
    next: (by, still) => {
      if (by === "keys" || still) return "instant";
      return alreadyStarted() ? "brief" : "rappel";
    },
    confirmed: async (planned) => {
      const first = await claims(() => {
        if (alreadyStarted()) return false;
        writeKept(place, true);
        return true;
      });
      startedHere = true;
      return planned === "rappel" && !first ? "brief" : planned;
    },
  };
};

export const entrancesIn = (stashes: Stashes): Entrances =>
  entrancesAt(stashes(STARTED_KEY), claimFirst);

export const ArrivingTendy = createContext<Arriving | null>(null);
