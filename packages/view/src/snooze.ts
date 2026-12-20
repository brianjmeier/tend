import type { GardenSnooze, TendyId } from "../../protocol/src/index";
import type { Data, Tendy } from "./index";

type Sleeping = Pick<Data, "tendies" | "snoozes" | "backyards">;

type SnoozeIndex = {
  readonly byGarden: ReadonlyMap<TendyId, GardenSnooze>;
  readonly parentOf: ReadonlyMap<TendyId, TendyId | null>;
  readonly resolved: Map<TendyId, GardenSnooze | null>;
};

const SNOOZE_CACHE = new WeakMap<
  readonly GardenSnooze[],
  WeakMap<readonly Tendy[], SnoozeIndex>
>();

const snoozeIndexOf = (
  data: Pick<Data, "tendies" | "snoozes">,
): SnoozeIndex => {
  let byTendies = SNOOZE_CACHE.get(data.snoozes);
  if (byTendies === undefined) {
    byTendies = new WeakMap();
    SNOOZE_CACHE.set(data.snoozes, byTendies);
  }
  const cached = byTendies.get(data.tendies);
  if (cached !== undefined) return cached;
  const byGarden = new Map<TendyId, GardenSnooze>();
  for (const one of data.snoozes) byGarden.set(one.garden, one);
  const parentOf = new Map<TendyId, TendyId | null>();
  for (const one of data.tendies) parentOf.set(one.id, one.parent);
  const index: SnoozeIndex = { byGarden, parentOf, resolved: new Map() };
  byTendies.set(data.tendies, index);
  return index;
};

export const isBackyard = (
  data: Pick<Data, "backyards">,
  garden: TendyId,
): boolean =>
  data.backyards.length > 0 &&
  data.backyards.some((one) => one.garden === garden);

export const snoozeOf = (
  data: Pick<Data, "tendies" | "snoozes">,
  tendy: TendyId,
): GardenSnooze | null => {
  if (data.snoozes.length === 0) return null;
  const index = snoozeIndexOf(data);
  if (index.resolved.has(tendy)) return index.resolved.get(tendy)!;
  const seen = new Set<TendyId>();
  let at: TendyId | null = tendy;
  let found: GardenSnooze | null = null;
  while (at !== null && !seen.has(at)) {
    seen.add(at);
    const own = index.byGarden.get(at);
    if (own !== undefined) {
      found = own;
      break;
    }
    at = index.parentOf.get(at) ?? null;
  }
  index.resolved.set(tendy, found);
  return found;
};

export const callsReach = (
  data: Sleeping,
  at: TendyId,
  tendy: TendyId,
): boolean => {
  if (data.snoozes.length === 0) return true;
  const asleep = snoozeOf(data, tendy);
  return (
    asleep === null ||
    isBackyard(data, at) ||
    snoozeOf(data, at)?.garden === asleep.garden
  );
};
