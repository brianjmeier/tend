import { gardensAbove, getTendy, type Roster, type TendyId } from "tend";

const chainOf = (roster: Roster, from: TendyId): readonly TendyId[] =>
  [from, ...gardensAbove(roster, from)].filter(
    (id) => getTendy(roster, id) !== null,
  );

export const distanceOf = (
  roster: Roster,
  from: TendyId,
  to: TendyId,
): number | null => {
  const up = chainOf(roster, from);
  const down = chainOf(roster, to);
  const meet = up.findIndex((garden) => down.includes(garden));
  return meet === -1 ? null : meet + down.indexOf(up[meet]!);
};
