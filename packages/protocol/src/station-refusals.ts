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

export class TransferNotHeld extends Error {
  readonly code = "transfer-not-held" as const
  constructor() {
    super("The hosted station transfer is not held.")
    this.name = "TransferNotHeld"
  }
}

export type StationRefusal = StationHeldElsewhere | TransferNotHeld

export const isStationRefusal = (error: unknown): error is StationRefusal =>
  error instanceof StationHeldElsewhere || error instanceof TransferNotHeld

export const decodeStationRefusal = (code: unknown, message: string): StationRefusal | undefined => {
  if (code === "station-held-elsewhere") return new StationHeldElsewhere(hostNamedIn(message), message)
  if (code === "transfer-not-held") return new TransferNotHeld()
  return undefined
}
