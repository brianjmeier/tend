import type { FrameCondition, StateDocument } from "../state/state-document"
import type { Fence } from "./agent-fence"
import { servingCrossingOf, servingMissingOf } from "./agent-policy"

const CROSSES = "ladder-crosses-fence"
const MISSING = "ladder-names-missing-account"

/** The document with every station wearing the crossing of the ladder
 *  serving it and the accounts that ladder names this machine lacks, and
 *  none that no longer hold; the same document when nothing changes. */
export const withLadderCrossings = (
  document: StateDocument,
  fenceOf: (stationId: string) => Fence,
  hasAccount: (program: string, account: string | undefined) => boolean,
): StateDocument => {
  let changed = false
  const stations = document.stations.map((station) => {
    const crossing = servingCrossingOf(document, station.id, fenceOf(station.id))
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
