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
