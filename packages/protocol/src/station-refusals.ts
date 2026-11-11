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

export class SessionNotRunning extends Error {
  readonly code = "session-not-running" as const
  constructor(message: string) {
    super(message)
    this.name = "SessionNotRunning"
  }
}

export const sessionNotRunning = (sessionId: string): SessionNotRunning =>
  new SessionNotRunning(`The session "${sessionId}" is not running on this daemon (its record says it stopped); revive it.`)

export class StationLoadPending extends Error {
  readonly code = "station-load-pending" as const
  constructor(message: string) {
    super(message)
    this.name = "StationLoadPending"
  }
}

export const stationLoadWaitsOnOwner = (requestId: string): string =>
  `Station load ${requestId} is waiting for the Tend app that owns your configuration to take it. Retry the same request ID; it lands once.`

export type StationRefusal = StationHeldElsewhere | TransferNotHeld | CapabilitiesUnsettled | SessionNotRunning

export const isStationRefusal = (error: unknown): error is StationRefusal =>
  error instanceof StationHeldElsewhere || error instanceof TransferNotHeld || error instanceof CapabilitiesUnsettled ||
  error instanceof SessionNotRunning

export const decodeStationRefusal = (code: unknown, message: string): StationRefusal | StationLoadPending | undefined => {
  if (code === "station-held-elsewhere") return new StationHeldElsewhere(hostNamedIn(message), message)
  if (code === "transfer-not-held") return new TransferNotHeld()
  if (code === "capabilities-unsettled") return new CapabilitiesUnsettled()
  if (code === "session-not-running") return new SessionNotRunning(message)
  if (code === "station-load-pending") return new StationLoadPending(message)
  return undefined
}

export const CREDENTIAL_INVALID = "The Tend session credential is invalid."
export const CREDENTIAL_CANNOT_REACH = "The Tend session credential cannot reach that procedure."

export const sessionInOtherStation = (sessionId: string, holder: string, issuer: string): string =>
  `The session "${sessionId}" is registered in station "${holder}", not "${issuer}".`

const SESSION_IN_OTHER_STATION = /^The session ".+" is registered in station ".+", not ".+"\.$/
const SESSION_NOT_RUNNING = /^The session ".+" is not running on this daemon \(its record says it stopped\); revive it\.$/

export const isSessionInOtherStation = (error: unknown): boolean =>
  error instanceof Error && SESSION_IN_OTHER_STATION.test(error.message)

export const isCredentialRefusal = (error: unknown): boolean =>
  error instanceof Error && (error.message === CREDENTIAL_INVALID || error.message === CREDENTIAL_CANNOT_REACH ||
    SESSION_IN_OTHER_STATION.test(error.message) || SESSION_NOT_RUNNING.test(error.message))
