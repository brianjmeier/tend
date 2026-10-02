import * as Data from "effect/Data"

import type { ConnectionFailureReason } from "../../../../packages/protocol/src/connection-state"
import { machineUnreachableMessage } from "../runtime/product-copy"

/** The machine could not be reached. Tagged so classification never
 *  depends on sentence identity; `message` stays the exact speakable
 *  sentence that crosses the wire and the narration. `reason` says which
 *  kind of failure stands behind it — the connection state the desk shows
 *  names it — and `cause` keeps the local error (an unreadable artifact, a
 *  refused plan) that the sentence alone used to swallow; the gateway's
 *  `deployDaemon` logs the chain, cause by cause, on every failed deploy. */
export class MachineUnavailable extends Data.TaggedError("MachineUnavailable")<{
  readonly machineId: string
  readonly reason?: ConnectionFailureReason
  readonly cause?: unknown
}> {
  get message(): string {
    return machineUnreachableMessage(this.machineId)
  }
}

/** The machine answered, but its Tend daemon did not become ready within
 *  the readiness bound. Still `MachineUnavailable` for every classifier —
 *  the supervisor keeps converging — and its reason is the typed
 *  `daemon-not-running` the desk shows — but the message carries what the
 *  person needs: the bound that passed and the remote daemon log's tail. */
export class RemoteDaemonNotReady extends MachineUnavailable {
  readonly detail: string
  constructor(props: { readonly machineId: string; readonly detail: string }) {
    super({ machineId: props.machineId, reason: "daemon-not-running" })
    this.detail = props.detail
  }
  override get message(): string {
    return `${machineUnreachableMessage(this.machineId)} ${this.detail}`
  }
}

export const isMachineUnavailable = (
  error: unknown,
  machineId: string,
): boolean =>
  error instanceof MachineUnavailable && error.machineId === machineId

/** Publication authority reconciliation holds the coordinator for a beat.
 *  Nothing failed: the same request goes through on a later pass, so a
 *  caller reads it as pending, never as a station that does not build. */
export class PublicationAuthorityBusy extends Data.TaggedError("PublicationAuthorityBusy") {
  readonly message = "Publication authority reconciliation is busy; retry."
}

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
