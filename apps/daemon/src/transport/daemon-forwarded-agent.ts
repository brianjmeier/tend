/**
 * The daemon-channel assertion for an agent whose action crosses machines.
 *
 * The reading daemon has already verified the session credential. The SSH
 * tunnel is the daemon-to-daemon credential (§5), so only the proved public
 * identity and its one-way replay epoch cross it — never the raw token.
 */

import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

export type ForwardedAgent = {
  readonly sessionId: string
  readonly contextId: string
  readonly credentialEpoch?: string
}

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const CONTEXT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/
const CREDENTIAL_EPOCH = /^[0-9a-f]{64}$/
const AUTHORIZATION = /^Tend-Forwarded ([A-Za-z0-9_-]{1,512})$/

const valid = (value: unknown): value is ForwardedAgent => {
  if (!isRecord(value)) return false
  const keys =
    value.credentialEpoch === undefined
      ? ["sessionId", "contextId"]
      : ["sessionId", "contextId", "credentialEpoch"]
  return (
    hasExactKeys(value, keys) &&
    typeof value.sessionId === "string" &&
    SESSION_ID.test(value.sessionId) &&
    typeof value.contextId === "string" &&
    CONTEXT_ID.test(value.contextId) &&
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
