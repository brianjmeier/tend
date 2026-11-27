import type { TendyId } from "../../../../packages/protocol/src/index"
import type { Data, Tendy } from "../../../../packages/view/src/index"
import { pathTo } from "../descriptions/live"

export type Waiting = { readonly asker: Tendy; readonly top: Tendy; readonly inside: boolean }

type Placed = Waiting & { readonly apart: number }

const shared = (one: readonly Tendy[], other: readonly Tendy[]): number => {
  const mismatch = one.findIndex((tendy, at) => other[at]?.id !== tendy.id)
  return mismatch < 0 ? Math.min(one.length, other.length) : mismatch
}

export const nearestWaiting = (data: Data, here: TendyId): Waiting | null => {
  const from = pathTo(data, here)
  const placed = data.asks.flatMap((ask): readonly Placed[] => {
    const to = pathTo(data, ask.from)
    const asker = to.at(-1)
    const top = to[1] ?? to[0]
    if (asker === undefined || top === undefined) return []
    const common = shared(from, to)
    return [{ asker, top, inside: common === from.length, apart: from.length - common + (to.length - common) }]
  })
  const nearest = placed.reduce<Placed | null>((kept, each) => (kept === null || each.apart < kept.apart ? each : kept), null)
  return nearest === null ? null : { asker: nearest.asker, top: nearest.top, inside: nearest.inside }
}
