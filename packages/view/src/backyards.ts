import type { TendyId } from "../../protocol/src/index";
import { callsOf } from "./calls";
import { isListed, type Data, type Tendy } from "./index";
import { isWaiting, tendyOfCall } from "./waiting";

const NONE: ReadonlySet<TendyId> = new Set();

const HIDDEN_CACHE = new WeakMap<Data, ReadonlySet<TendyId>>();

const hiddenIn = (data: Data): ReadonlySet<TendyId> => {
  if (data.backyards.length === 0) return NONE;
  const cached = HIDDEN_CACHE.get(data);
  if (cached !== undefined) return cached;
  const yards = new Set(data.backyards.map((one) => one.garden));
  const occupied = new Set<string>();
  const held = new Set<TendyId>();
  for (const tendy of data.tendies) {
    if (isListed(tendy) && !yards.has(tendy.id)) occupied.add(tendy.machine);
    if (tendy.parent !== null) held.add(tendy.parent);
  }
  for (const call of data.waiting) {
    const by = isWaiting(call) ? tendyOfCall(data, call) : null;
    if (by !== null) held.add(by);
  }
  const hidden = new Set(
    data.tendies
      .filter(
        (yard) =>
          yards.has(yard.id) &&
          !occupied.has(yard.machine) &&
          !held.has(yard.id) &&
          yard.state.kind === "idle" &&
          callsOf(data, yard).length === 0,
      )
      .map((yard) => yard.id),
  );
  HIDDEN_CACHE.set(data, hidden);
  return hidden;
};

/** A Backyard with nothing to show: empty and idle, on a machine with no other garden. No list a person reads names it; its page still opens, and agents still see it. */
export const isHiddenBackyard = (data: Data, garden: TendyId): boolean =>
  hiddenIn(data).has(garden);

/** Whether the lists and counts a person reads hold this Tendy. */
export const isShown = (data: Data, tendy: Tendy): boolean =>
  isListed(tendy) && !isHiddenBackyard(data, tendy.id);
