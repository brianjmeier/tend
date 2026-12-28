import { tendyAbove, type Roster, type RosterEntry, type TendyId } from "tend";

// Where one id is listed twice, the first entry counts, as everywhere else.
export const rosterById = (
  roster: Roster,
): ReadonlyMap<TendyId, RosterEntry> => {
  const byId = new Map<TendyId, RosterEntry>();
  for (const entry of roster.entries)
    if (!byId.has(entry.id)) byId.set(entry.id, entry);
  return byId;
};

const chainSteps = (
  byId: ReadonlyMap<TendyId, RosterEntry>,
  from: TendyId,
): ReadonlyMap<TendyId, number> => {
  const steps = new Map<TendyId, number>();
  let at: TendyId | null = from;
  let step = 0;
  while (at !== null && !steps.has(at)) {
    const entry = byId.get(at);
    if (entry === undefined) break;
    steps.set(at, step);
    step += 1;
    at = tendyAbove(entry);
  }
  return steps;
};

export const distancesFrom = (
  roster: Roster,
  from: TendyId,
  byId: ReadonlyMap<TendyId, RosterEntry> = rosterById(roster),
): ((to: TendyId) => number | null) => {
  const up = chainSteps(byId, from);
  if (up.size === 0) return () => null;
  const cache = new Map<TendyId, number | null>();
  return (to: TendyId): number | null => {
    const cached = cache.get(to);
    if (cached !== undefined) return cached;
    let at: TendyId | null = to;
    let step = 0;
    let seen: Set<TendyId> | null = null;
    let result: number | null = null;
    while (at !== null) {
      const entry = byId.get(at);
      if (entry === undefined) break;
      const meet = up.get(at);
      if (meet !== undefined) {
        result = meet + step;
        break;
      }
      if (seen !== null && seen.has(at)) break;
      if (seen === null) seen = new Set([at]);
      else seen.add(at);
      step += 1;
      at = tendyAbove(entry);
    }
    cache.set(to, result);
    return result;
  };
};

export const distanceOf = (
  roster: Roster,
  from: TendyId,
  to: TendyId,
): number | null => distancesFrom(roster, from)(to);
