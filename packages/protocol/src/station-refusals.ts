export class StationHeldElsewhere extends Error {
  readonly code = "station-held-elsewhere" as const
  constructor(readonly host: string, message: string) {
    super(message)
    this.name = "StationHeldElsewhere"
  }
}

export const stationHeldElsewhere = (name: string, host: string): StationHeldElsewhere =>
  new StationHeldElsewhere(host, `"${name}" is loaded on ${host}. Unload it there (Settings › Machines › Release) before loading it here.`)

const hostNamedIn = (message: string): string => {
  const found = / is loaded on (.+?)\. Unload it there/.exec(message)
  return found === null ? "" : found[1]!
}

export const decodeStationRefusal = (code: unknown, message: string): StationHeldElsewhere | undefined =>
  code === "station-held-elsewhere" ? new StationHeldElsewhere(hostNamedIn(message), message) : undefined
