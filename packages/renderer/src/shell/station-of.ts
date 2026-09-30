/**
 * The station behind a discovered station's row (TDA-18): the one whose
 * activation declared that station id, or — for a directory that never
 * once evaluated — the one the daemon titled the row after (`dir:<name>`).
 * A station that fails on its settings has no declared id, and it is
 * exactly the row that must carry the sentence, so the directory name is
 * half the join.
 */

import type { TendStation } from "../../../protocol/src/client"

export const stationOf = (stations: readonly TendStation[], stationId: string): TendStation | undefined =>
  stations.find((station) => station.stationId === stationId || `dir:${station.name}` === stationId)
