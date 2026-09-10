import { Data } from "effect"

import { machineUnreachableMessage } from "../runtime/product-copy"

/** The machine could not be reached. Tagged so classification never
 *  depends on sentence identity; `message` stays the exact speakable
 *  sentence that crosses the wire and the narration. */
export class MachineUnavailable extends Data.TaggedError("MachineUnavailable")<{
  readonly machineId: string
}> {
  get message(): string {
    return machineUnreachableMessage(this.machineId)
  }
}

/** The machine answered, but its Tend daemon did not become ready within
 *  the readiness bound. Still `MachineUnavailable` for every classifier —
 *  the supervisor keeps converging — but the message carries what the
 *  person needs: the bound that passed and the remote daemon log's tail. */
export class RemoteDaemonNotReady extends MachineUnavailable {
  readonly detail: string
  constructor(props: { readonly machineId: string; readonly detail: string }) {
    super({ machineId: props.machineId })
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
