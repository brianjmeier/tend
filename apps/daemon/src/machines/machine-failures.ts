import { Data } from "effect"

import type { ConnectionFailureReason } from "../../../../packages/protocol/src/connection-state"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { machineUnreachableMessage } from "../runtime/product-copy"

/** The machine could not be reached. Tagged so classification never
 *  depends on sentence identity; `message` stays the exact speakable
 *  sentence that crosses the wire and the narration. `reason` says which
 *  kind of failure stands behind it — the connection state the desk shows
 *  names it — and `cause` keeps the local error (an unreadable artifact, a
 *  refused plan) that the sentence alone used to swallow. */
export class MachineUnavailable extends Data.TaggedError("MachineUnavailable")<{
  readonly machineId: string
  readonly reason?: ConnectionFailureReason
  readonly cause?: unknown
}> {
  get message(): string {
    return machineUnreachableMessage(this.machineId)
  }
}

export const isMachineUnavailable = (
  error: unknown,
  machineId: string,
): boolean =>
  error instanceof MachineUnavailable && error.machineId === machineId

/** The sentence plus the cause behind it, for a log line or a frame detail:
 *  the speakable sentence alone when there is no cause to name. */
export const describeMachineFailure = (error: MachineUnavailable): string =>
  error.cause === undefined
    ? error.message
    : `${error.message.replace(/\.$/, "")}: ${messageOf(error.cause)}`

/** A provisioning lifetime was stopped on purpose — retirement, not
 *  failure. Callers translate it into unavailability for the user; the
 *  tag is how it is recognized through wrapped failure aggregates. */
export class StoppedCancellation extends Data.TaggedError("StoppedCancellation") {
  readonly message = "Remote provisioning stopped."
}

export const isStoppedCancellation = (error: unknown): boolean =>
  error instanceof StoppedCancellation ||
  (error instanceof AggregateError &&
    error.errors.length > 0 &&
    error.errors.every((inner) => isStoppedCancellation(inner)))
