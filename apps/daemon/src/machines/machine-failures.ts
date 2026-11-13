import * as Data from "effect/Data"

import { CONNECTION_FAILURE_REASONS, MACHINE_UNAVAILABLE_CODE, type ConnectionFailureReason } from "../../../../packages/protocol/src/connection-state"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { machineDeadlineMessage, machineUnreachableBecause, machineUnreachableMessage } from "../runtime/product-copy"
import { ManagedPhoneActivationDeferred } from "./managed-phone-activation"

export class MachineUnavailable extends Data.TaggedError("MachineUnavailable")<{
  readonly machineId: string
  readonly reason?: ConnectionFailureReason
  readonly waited?: MachineWait
  readonly cause?: unknown
  readonly said?: string
}> {
  get message(): string {
    if (this.reason === "deadline" && this.waited !== undefined) return machineDeadlineMessage(this.machineId, this.waited.procedure, this.waited.ms)
    return this.said === undefined ? machineUnreachableMessage(this.machineId) : machineUnreachableBecause(this.machineId, this.said)
  }
}

export const plainCauseOf = (error: unknown): string | undefined => {
  if (!(error instanceof Error)) return undefined
  if ("plainCause" in error && typeof error.plainCause === "string") return error.plainCause
  const members = error instanceof AggregateError ? error.errors : []
  for (const member of [error.cause, ...members]) {
    const found = plainCauseOf(member)
    if (found !== undefined) return found
  }
  return undefined
}

export type MachineWait = { readonly procedure: string; readonly ms: number }

export type MachineFailureWire = {
  readonly code: typeof MACHINE_UNAVAILABLE_CODE
  readonly message: string
  readonly machine: { readonly id: string; readonly reason?: ConnectionFailureReason; readonly waited?: MachineWait }
}

export const machineFailureWire = (error: MachineUnavailable, message: string): MachineFailureWire => ({
  code: MACHINE_UNAVAILABLE_CODE,
  message,
  machine: {
    id: error.machineId,
    ...(error.reason === undefined ? {} : { reason: error.reason }),
    ...(error.waited === undefined ? {} : { waited: error.waited }),
  },
})

const PROCEDURE_NAME = /^[A-Za-z0-9._-]{1,128}$/

const decodeWait = (value: unknown): MachineWait | undefined =>
  isRecord(value) && Object.keys(value).length === 2 && typeof value.procedure === "string" &&
    PROCEDURE_NAME.test(value.procedure) && Number.isSafeInteger(value.ms) && (value.ms as number) > 0
    ? { procedure: value.procedure, ms: value.ms as number }
    : undefined

export const decodeMachineFailure = (code: unknown, machine: unknown): MachineUnavailable | undefined => {
  if (code !== MACHINE_UNAVAILABLE_CODE || !isRecord(machine)) return undefined
  const { id, reason, waited } = machine
  if (typeof id !== "string" || id === "" || Buffer.byteLength(id) > 512 || /[\0\r\n]/.test(id)) return undefined
  if (Object.keys(machine).some(key => key !== "id" && key !== "reason" && key !== "waited")) return undefined
  if (reason !== undefined && !CONNECTION_FAILURE_REASONS.includes(reason as ConnectionFailureReason)) return undefined
  const wait = waited === undefined ? undefined : decodeWait(waited)
  if (waited !== undefined && wait === undefined) return undefined
  return new MachineUnavailable({
    machineId: id,
    ...(reason === undefined ? {} : { reason: reason as ConnectionFailureReason }),
    ...(wait === undefined ? {} : { waited: wait }),
  })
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
