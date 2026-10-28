import type { FrameCondition, StateDocument } from "../state/state-document"
import type { Fence } from "./agent-fence"
import { servingCrossingOf } from "./agent-policy"

const KIND = "ladder-crosses-fence"

/** The document with every station wearing the crossing of the ladder
 *  serving it, and none that its ladder no longer crosses; the same
 *  document when nothing changes. */
export const withLadderCrossings = (document: StateDocument, fenceOf: (stationId: string) => Fence): StateDocument => {
  let changed = false
  const stations = document.stations.map((station) => {
    const detail = servingCrossingOf(document, station.id, fenceOf(station.id))
    const kept = station.conditions.filter((condition) => condition.kind !== KIND)
    const conditions: FrameCondition[] = detail === undefined ? kept : [...kept, { kind: KIND, detail }]
    if (JSON.stringify(conditions) === JSON.stringify(station.conditions)) return station
    changed = true
    return { ...station, conditions }
  })
  return changed ? { ...document, stations } : document
}
