import type { GardenSnooze, TendyId } from "../../protocol/src/index"
import type { Data } from "./index"

type Sleeping = Pick<Data, "tendies" | "snoozes" | "backyards">

export const isBackyard = (data: Pick<Data, "backyards">, garden: TendyId): boolean => data.backyards.some((one) => one.garden === garden)

export const snoozeOf = (data: Pick<Data, "tendies" | "snoozes">, tendy: TendyId): GardenSnooze | null => {
  const seen = new Set<TendyId>()
  let at: TendyId | null = tendy
  while (at !== null && !seen.has(at)) {
    seen.add(at)
    const own = data.snoozes.find((one) => one.garden === at)
    if (own !== undefined) return own
    at = data.tendies.find((one) => one.id === at)?.parent ?? null
  }
  return null
}

export const callsReach = (data: Sleeping, at: TendyId, tendy: TendyId): boolean => {
  const asleep = snoozeOf(data, tendy)
  return asleep === null || isBackyard(data, at) || snoozeOf(data, at)?.garden === asleep.garden
}
