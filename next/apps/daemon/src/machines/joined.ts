import type { TendyId } from "../../../../packages/protocol/src/index"

type Placed = { readonly id: TendyId; readonly parent: TendyId | null }

export const joined = <T extends Placed>(here: readonly T[], far: readonly T[]): readonly T[] => {
  const held = new Set<TendyId>(here.map((one) => one.id))
  let grew = true
  while (grew) {
    const next = far.filter((one) => one.parent !== null && held.has(one.parent) && !held.has(one.id))
    next.forEach((one) => held.add(one.id))
    grew = next.length > 0
  }
  const own = new Set<TendyId>(here.map((one) => one.id))
  return [...here, ...far.filter((one) => held.has(one.id) && !own.has(one.id))]
}

export const beside = <T extends Placed>(here: readonly T[], far: readonly T[]): readonly T[] => {
  const own = new Set<TendyId>(here.map((one) => one.id))
  return [...here, ...far.filter((one) => !own.has(one.id))]
}
