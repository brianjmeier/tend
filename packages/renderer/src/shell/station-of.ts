
import type { TendStation } from "../../../protocol/src/client"

export const stationOf = (stations: readonly TendStation[], stationId: string): TendStation | undefined =>
  stations.find((station) => station.stationId === stationId || `dir:${station.name}` === stationId)
