import { IDENTITY_REVISION_MOVED } from "../../tend/src/identity-revision"
import { REF_OUT_OF_REACH } from "../../tend/src/ref-reach"
import { RUNNING_NEEDS_STEER, SESSION_NOT_FOUND, TURN_NOT_RUNNING } from "../../tend/src/turn-running"

const SESSION_REFUSAL_CODES = [TURN_NOT_RUNNING, RUNNING_NEEDS_STEER, REF_OUT_OF_REACH, SESSION_NOT_FOUND] as const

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

const codeOf = (error: unknown): unknown =>
  error instanceof Error ? (error as { code?: unknown }).code : undefined

export const sessionRefusalCodeOf = (error: unknown): SessionRefusalCode | undefined => {
  const code = codeOf(error)
  return isSessionRefusalCode(code) ? code : undefined
}

export const decodeSessionRefusal = (code: unknown, message: string): SessionRefusal | undefined =>
  isSessionRefusalCode(code) ? new SessionRefusal(code, message) : undefined

/** The code a caller reads beside the sentence, for the refusals that
 *  carry one across the wire. */
export const refusalCodeOf = (error: unknown): string | null => {
  const code = codeOf(error)
  return isSessionRefusalCode(code) || code === IDENTITY_REVISION_MOVED ? code : null
}
