import { INPUT_SHAPE } from "../../tend/src/action-schema"
import { IDENTITY_REVISION_MOVED } from "../../tend/src/identity-revision"
import { REF_OUT_OF_REACH } from "../../tend/src/ref-reach"
import { errorCodeOf } from "../../tend/src/error-code"
import { RUNNING_NEEDS_STEER, SESSION_NOT_FOUND, TURN_NOT_RUNNING } from "../../tend/src/turn-running"

const STATION_LOAD_PENDING = "station-load-pending"

const SESSION_REFUSAL_CODES = [TURN_NOT_RUNNING, RUNNING_NEEDS_STEER, REF_OUT_OF_REACH, SESSION_NOT_FOUND, INPUT_SHAPE] as const

export type SessionRefusalCode = (typeof SESSION_REFUSAL_CODES)[number]

const isSessionRefusalCode = (code: unknown): code is SessionRefusalCode =>
  SESSION_REFUSAL_CODES.some((known) => known === code)

/** A session refusal as a client rebuilds it from the wire: its code and
 *  the daemon's sentence. */
export class SessionRefusal extends Error {
  constructor(readonly code: SessionRefusalCode, message: string) {
    super(message)
    this.name = "SessionRefusal"
  }
}

export const sessionRefusalCodeOf = (error: unknown): SessionRefusalCode | undefined => {
  const code = errorCodeOf(error)
  return isSessionRefusalCode(code) ? code : undefined
}

export const decodeSessionRefusal = (code: unknown, message: string): SessionRefusal | undefined =>
  isSessionRefusalCode(code) ? new SessionRefusal(code, message) : undefined

/** The code a caller reads beside the sentence, for the refusals that
 *  carry one across the wire. */
export const refusalCodeOf = (error: unknown): string | null => {
  const code = errorCodeOf(error)
  return isSessionRefusalCode(code) || code === IDENTITY_REVISION_MOVED || code === STATION_LOAD_PENDING ? code : null
}
