import { getTendy, type Roster, type TendyId } from "tend"

const chainOf = (roster: Roster, from: TendyId): readonly TendyId[] => {
  const chain: TendyId[] = []
  const walk = (at: TendyId | null): void => {
    if (at === null || chain.includes(at) || getTendy(roster, at) === null) return
    chain.push(at)
    walk(getTendy(roster, at)?.parent ?? null)
  }
  walk(from)
  return chain
}

export const distanceOf = (roster: Roster, from: TendyId, to: TendyId): number | null => {
  const up = chainOf(roster, from)
  const down = chainOf(roster, to)
  const meet = up.findIndex((garden) => down.includes(garden))
  return meet === -1 ? null : meet + down.indexOf(up[meet]!)
}
