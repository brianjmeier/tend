/** Opaque configuration identity is authored presentation, never daemon data. */
export type StationConfigurationTarget = {
  readonly stationId: string
  readonly key: string
}

export const outstandingStationConfiguration = <Station extends {
  readonly id: string
  readonly presentation?: { readonly configurationKey?: string }
}>(
  targets: ReadonlyMap<string, string>,
  stations: readonly Station[],
): readonly StationConfigurationTarget[] =>
  [...targets].flatMap(([stationId, key]) =>
    stations.find((station) => station.id === stationId)?.presentation?.configurationKey === key
      ? []
      : [{ stationId, key }],
  )
