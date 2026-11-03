import type { FrameCondition, StateDocument } from "../state/state-document"
import type { Fence } from "./agent-fence"
import { ladderCrossing } from "./agent-routing"
import { servingCrossingOf, servingMissingOf } from "./agent-policy"

const CROSSES = "ladder-crosses-fence"
const MISSING = "ladder-names-missing-account"

export type SeatFence = { readonly name: string; readonly fence: Fence; readonly ladder: string }

const seatCrossingOf = (document: StateDocument, title: string, seat: SeatFence): string | undefined => {
  const ladder = document.agents?.ladders?.[seat.ladder]
  if (ladder === undefined) return `The seat "${seat.name}" of "${title}" walks the ladder "${seat.ladder}", which the agent policy does not hold.`
  const crossing = ladderCrossing(seat.fence, ladder)
  return crossing === undefined ? undefined : `The seat "${seat.name}" of "${title}" walks the ladder "${seat.ladder}", which its fence refuses: ${crossing}.`
}

/** The document with every station wearing the crossing of the ladder
 *  serving it and the accounts that ladder names this machine lacks, and
 *  none that no longer hold; the same document when nothing changes. */
export const withLadderCrossings = (
  document: StateDocument,
  fenceOf: (stationId: string) => Fence,
  hasAccount: (program: string, account: string | undefined) => boolean,
  seatsOf: (stationId: string) => readonly SeatFence[],
): StateDocument => {
  let changed = false
  const stations = document.stations.map((station) => {
    const crossing = [servingCrossingOf(document, station.id, fenceOf(station.id)), ...seatsOf(station.id).map((seat) => seatCrossingOf(document, station.title, seat))].filter((each) => each !== undefined).join(" ") || undefined
    const missing = servingMissingOf(document, station.id, fenceOf(station.id), hasAccount)
    const kept = station.conditions.filter((condition) => condition.kind !== CROSSES && condition.kind !== MISSING)
    const conditions: FrameCondition[] = [
      ...kept,
      ...(crossing === undefined ? [] : [{ kind: CROSSES, detail: crossing } as const]),
      ...(missing === undefined ? [] : [{ kind: MISSING, detail: missing } as const]),
    ]
    if (JSON.stringify(conditions) === JSON.stringify(station.conditions)) return station
    changed = true
    return { ...station, conditions }
  })
  return changed ? { ...document, stations } : document
}
