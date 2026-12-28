import { sameJson, type Json } from "../../../../packages/protocol/src/index";
import type { RosterEntry } from "../../../../packages/tend/src/ports";

// Whether each field of an entry decides where a Tendy stands, and with it what it holds, hears and shows. A new field does not compile until it is decided here.
const DECIDES: Readonly<Record<keyof RosterEntry, boolean>> = {
  id: true,
  name: false,
  role: true,
  parent: true,
  machine: true,
  worktree: false,
  state: false,
  helping: true,
  reach: true,
  kept: true,
  turns: false,
  result: false,
  runsOn: false,
  snooze: true,
  owing: false,
  generation: false,
  stall: false,
};

const DECIDING = (Object.keys(DECIDES) as (keyof RosterEntry)[]).filter(
  (key) => DECIDES[key],
);

/** Whether a Tendy stands where it stood, whatever it did since. */
export const sameStanding = (was: RosterEntry, now: RosterEntry): boolean =>
  was === now ||
  DECIDING.every(
    (key) =>
      was[key] === now[key] ||
      sameJson(was[key] as unknown as Json, now[key] as unknown as Json),
  );
