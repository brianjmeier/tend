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

export class CapabilitiesUnsettled extends Error {
  readonly code = "capabilities-unsettled" as const
  constructor() {
    super("The session capability snapshot kept changing during declaration. Retry the call.")
    this.name = "CapabilitiesUnsettled"
  }
}

export type StationRefusal = StationHeldElsewhere | TransferNotHeld | CapabilitiesUnsettled

export const isStationRefusal = (error: unknown): error is StationRefusal =>
  error instanceof StationHeldElsewhere || error instanceof TransferNotHeld || error instanceof CapabilitiesUnsettled

export const decodeStationRefusal = (code: unknown, message: string): StationRefusal | undefined => {
  if (code === "station-held-elsewhere") return new StationHeldElsewhere(hostNamedIn(message), message)
  if (code === "transfer-not-held") return new TransferNotHeld()
  if (code === "capabilities-unsettled") return new CapabilitiesUnsettled()
  return undefined
}

export const CREDENTIAL_INVALID = "The Tend session credential is invalid."
export const CREDENTIAL_CANNOT_REACH = "The Tend session credential cannot reach that procedure."

export const isCredentialRefusal = (error: unknown): boolean =>
  error instanceof Error && (error.message === CREDENTIAL_INVALID || error.message === CREDENTIAL_CANNOT_REACH)
