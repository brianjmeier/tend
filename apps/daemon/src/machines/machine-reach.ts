import { failureReasonWords, type ConnectionFailureReason } from "../../../../packages/protocol/src/connection-state"
import type { MachineOutOfReach } from "../../../../packages/protocol/src/machine-reach"
import { MachineUnavailable, plainCauseOf, RemoteDaemonNotReady } from "./machine-failures"

export const MACHINE_ALERT_AFTER_MS = 10 * 60_000

const firstLine = (words: string): string => (words.split("\n")[0] ?? "").trim().replace(/\.$/, "")

const wordsOf = (failure: unknown): string => {
  if (typeof failure === "string") return failureReasonWords(failure as ConnectionFailureReason)
  if (failure instanceof RemoteDaemonNotReady) return failure.detail
  if (failure instanceof MachineUnavailable) {
    if (failure.cause instanceof Error && !(failure.cause instanceof AggregateError)) return failure.cause.message
    return failureReasonWords(failure.reason ?? "transport")
  }
  return failure instanceof Error ? failure.message : failureReasonWords("transport")
}

export const outOfReachCauseOf = (failure: unknown): string => {
  const words = firstLine(plainCauseOf(failure) ?? wordsOf(failure))
  return words === "" ? failureReasonWords("transport") : words
}

export const outOfReachStanding = (since: number, cause: string, now: number): MachineOutOfReach => ({
  since: new Date(since).toISOString(),
  cause,
  alerting: now - since >= MACHINE_ALERT_AFTER_MS,
})
