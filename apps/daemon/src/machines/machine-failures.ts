import * as Data from "effect/Data"

import type { ConnectionFailureReason } from "../../../../packages/protocol/src/connection-state"
import { machineUnreachableMessage } from "../runtime/product-copy"
import { ManagedPhoneActivationDeferred } from "./managed-phone-activation"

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

export class PublicationAuthorityBusy extends Data.TaggedError("PublicationAuthorityBusy") {
  readonly message = "Publication authority reconciliation is busy; retry."
}

const messageOf = (value: unknown): string => value instanceof Error ? value.message : String(value)

export const failureDetail = (error: unknown): unknown => {
  if (error instanceof PublicationAuthorityBusy || error instanceof ManagedPhoneActivationDeferred) return error.message
  if (!(error instanceof MachineUnavailable)) return error
  const reason = error.reason === undefined ? "" : ` (${error.reason})`
  const cause = error.cause instanceof Error ? ` ${error.cause.message}` : ""
  const members = error.cause instanceof AggregateError ? error.cause.errors.map(member => `\n    ${messageOf(member)}`) : []
  return `${error.message}${reason}${cause}${members.join("")}`
}

export const bothFailures = (primary: unknown, secondary: unknown, message: string): Error => {
  const both = new AggregateError([primary, secondary], message)
  if (!(primary instanceof MachineUnavailable)) return both
  return new MachineUnavailable({ machineId: primary.machineId,
    ...(primary.reason === undefined ? {} : { reason: primary.reason }), cause: both })
}

export const isMachineUnavailable = (
  error: unknown,
  machineId: string,
): boolean =>
  error instanceof MachineUnavailable && error.machineId === machineId

export class StoppedCancellation extends Data.TaggedError("StoppedCancellation") {
  readonly message = "Remote provisioning stopped."
}

export const isStoppedCancellation = (error: unknown): boolean =>
  error instanceof StoppedCancellation ||
  (error instanceof AggregateError &&
    error.errors.length > 0 &&
    error.errors.every((inner) => isStoppedCancellation(inner)))

export const refusedCommand = (argv: readonly string[], answer: { readonly exitCode: number; readonly stderr: string }): Error => {
  const named = argv.findIndex(word => /^tend-[a-z0-9-]+$/.test(word))
  const words = argv.slice(Math.max(named, 0)).filter(word => !word.includes("\n")).join(" ").slice(0, 300)
  const said = answer.stderr.trim().slice(-600)
  return new Error(said === "" ? `${words} exited ${answer.exitCode} and said nothing.` : `${words} exited ${answer.exitCode}: ${said}`)
}
