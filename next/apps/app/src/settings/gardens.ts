import type { TendyId } from "../../../../packages/protocol/src/index"
import { homeOf, type Data } from "../../../../packages/view/src/index"

export type Garden = { readonly id: TendyId; readonly name: string }

export const gardensOf = (data: Data): readonly Garden[] => {
  const home = homeOf(data)
  if (home === null) return []
  const startedOthers = (id: TendyId): boolean => data.tendies.some((tendy) => tendy.parent === id)
  return data.tendies.filter((tendy) => tendy.id !== home.id && (tendy.parent === home.id || startedOthers(tendy.id))).map((tendy) => ({ id: tendy.id, name: tendy.name }))
}
