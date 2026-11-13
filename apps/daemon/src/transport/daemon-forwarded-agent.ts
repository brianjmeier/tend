
import { STATION_ID, hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

export type ForwardedAgent = {
  readonly sessionId: string
  readonly stationId: string
  readonly callsign: string
  readonly credentialEpoch?: string
}

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const CALLSIGN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}(?: [A-Za-z0-9][A-Za-z0-9_-]{0,63}(?: \d{1,6})?)?$/
const CREDENTIAL_EPOCH = /^[0-9a-f]{64}$/
const AUTHORIZATION = /^Tend-Forwarded ([A-Za-z0-9_-]{1,512})$/

const valid = (value: unknown): value is ForwardedAgent => {
  if (!isRecord(value)) return false
  const keys =
    value.credentialEpoch === undefined
      ? ["sessionId", "stationId", "callsign"]
      : ["sessionId", "stationId", "callsign", "credentialEpoch"]
  return (
    hasExactKeys(value, keys) &&
    typeof value.sessionId === "string" &&
    SESSION_ID.test(value.sessionId) &&
    typeof value.stationId === "string" &&
    STATION_ID.test(value.stationId) &&
    typeof value.callsign === "string" &&
    CALLSIGN.test(value.callsign) &&
    (value.credentialEpoch === undefined ||
      (typeof value.credentialEpoch === "string" &&
        CREDENTIAL_EPOCH.test(value.credentialEpoch)))
  )
}

export const encodeForwardedAgent = (caller: ForwardedAgent): string => {
  if (!valid(caller)) throw new Error("The forwarded agent identity is invalid.")
  const payload = Buffer.from(JSON.stringify(caller)).toString("base64url")
  return `Tend-Forwarded ${payload}`
}

export const decodeForwardedAgent = (
  authorization: string,
): ForwardedAgent | undefined => {
  const match = AUTHORIZATION.exec(authorization)
  if (match === null) return undefined
  const payload = match[1]!
  let bytes: Uint8Array
  let value: unknown
  try {
    bytes = Buffer.from(payload, "base64url")
    if (Buffer.from(bytes).toString("base64url") !== payload) return undefined
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
  } catch {
    return undefined
  }
  return valid(value) ? value : undefined
}

const ACTION_PROCEDURE = /^actions\.[^.]+\.[^.]+$/

export const isForwardedAgentProcedure = (name: string): boolean =>
  ACTION_PROCEDURE.test(name) || name === "sessions.send"
