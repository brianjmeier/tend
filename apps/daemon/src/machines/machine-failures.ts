import * as Data from "effect/Data"

import type { ConnectionFailureReason } from "../../../../packages/protocol/src/connection-state"
import { machineUnreachableMessage } from "../runtime/product-copy"

export class MachineUnavailable extends Data.TaggedError("MachineUnavailable")<{
  readonly machineId: string
  readonly reason?: ConnectionFailureReason
  readonly cause?: unknown
}> {
  get message(): string {
    return machineUnreachableMessage(this.machineId)
  }
}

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

export class ForwardNotListening extends MachineUnavailable {}

export const isMachineUnavailable = (
  error: unknown,
  machineId: string,
): boolean =>
  error instanceof MachineUnavailable && error.machineId === machineId

export class PublicationAuthorityBusy extends Data.TaggedError("PublicationAuthorityBusy") {
  readonly message = "Publication authority reconciliation is busy; retry."
}

export class StoppedCancellation extends Data.TaggedError("StoppedCancellation") {
  readonly message = "Remote provisioning stopped."
}

export const isStoppedCancellation = (error: unknown): boolean =>
  error instanceof StoppedCancellation ||
  (error instanceof AggregateError &&
    error.errors.length > 0 &&
    error.errors.every((inner) => isStoppedCancellation(inner)))
