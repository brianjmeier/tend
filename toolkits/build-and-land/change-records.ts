import type { Tend } from "tend";

import { inTurn, type Turns } from "../review/in-turn";

const turns = new WeakMap<Tend["world"], Turns>();

export const withChangeRecords = <T>(
  tend: Pick<Tend, "world">,
  work: () => Promise<T>,
): Promise<T> => {
  const pending = turns.get(tend.world) ?? new Map();
  turns.set(tend.world, pending);
  return inTurn(pending, "records", work);
};

export const changeRecords = (
  tend: Pick<Tend, "world" | "store">,
  change: Parameters<Tend["store"]["transact"]>[0],
) => withChangeRecords(tend, () => tend.store.transact(change));
