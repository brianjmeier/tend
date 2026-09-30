/**
 * The Worker's unauthenticated-socket deadlines across hibernation.
 *
 * A socket that has not authenticated carries a versioned, secret-free
 * attachment: its phase and the absolute time that phase ends. The Durable
 * Object alarm wakes for the earliest one, and a reconstructed socket
 * keeps the remaining deadline it had — it never restarts the budget.
 * This module owns the attachment codec and the serialized alarm writes;
 * `worker-door-state.ts` owns the sessions those attachments describe.
 */

import type { PendingAuthentication } from "./relay-core"
import type { WorkerHomeSocket } from "./worker-home-fence"

const ATTACHMENT_VERSION = 1

type RememberedPendingAuthentication = {
  readonly version: typeof ATTACHMENT_VERSION
  readonly kind: "pending"
  readonly phase: PendingAuthentication["phase"]
  readonly deadline: number
}

const hasExactKeys = (value: object, expected: readonly string[]): boolean => {
  const actual = Object.keys(value).sort()
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}

/** Classify by the claimed kind before validation, so malformed pending
 *  data is refused rather than read as a home or machine attachment. */
export const claimsWorkerPendingAttachment = (value: unknown): boolean =>
  typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === "pending"

export const decodeWorkerPendingAttachment = (
  value: unknown,
): PendingAuthentication | undefined => {
  if (
    typeof value !== "object" ||
    value === null ||
    !hasExactKeys(value, ["deadline", "kind", "phase", "version"])
  ) return undefined
  const candidate = value as Partial<RememberedPendingAuthentication>
  if (candidate.version !== ATTACHMENT_VERSION || candidate.kind !== "pending") return undefined
  if (candidate.phase !== "silent" && candidate.phase !== "authenticating") return undefined
  if (
    typeof candidate.deadline !== "number" ||
    !Number.isSafeInteger(candidate.deadline) ||
    candidate.deadline < 0
  ) return undefined
  return { phase: candidate.phase, deadline: candidate.deadline }
}

export const rememberWorkerPending = (
  socket: WorkerHomeSocket,
  pending: PendingAuthentication,
): void => {
  socket.serializeAttachment({
    version: ATTACHMENT_VERSION,
    kind: "pending",
    phase: pending.phase,
    deadline: pending.deadline,
  } satisfies RememberedPendingAuthentication)
}

/** The Durable Object storage methods the alarm needs. The production
 *  station supplies them from `DurableObjectStorage`; a test station
 *  supplies a fake, and an absent seam simply schedules nothing. */
export type WorkerAlarmStorage = {
  setAlarm(scheduledTime: number): Promise<void>
  deleteAlarm(): Promise<void>
}

export type WorkerAlarmClock = {
  /** Ask for `at` (absolute epoch ms) as the one alarm, or none. Writes are
   *  serialized and each applies the latest request, so a late old schedule
   *  can never put back a deadline a newer one already superseded. */
  schedule(at: number | undefined): void
  /** Resolves once the writes queued so far have run and the latest one
   *  succeeded; rejects with the last failure so an alarm handler's throw
   *  can schedule a runtime retry. */
  settled(): Promise<void>
}

export const createWorkerAlarmClock = (
  storage: WorkerAlarmStorage | undefined,
  report: (message: string) => void = (message) => console.error(message),
): WorkerAlarmClock => {
  let desired: number | undefined
  let chain: Promise<void> = Promise.resolve()
  let lastFailure: unknown
  const write = async (at: number | undefined): Promise<void> => {
    if (storage === undefined) return
    if (at === undefined) await storage.deleteAlarm()
    else await storage.setAlarm(at)
  }
  return {
    schedule: (at) => {
      desired = at
      chain = chain.then(async () => {
        try {
          await write(desired)
          lastFailure = undefined
        } catch (error) {
          /* Reported now for a caller that never settles; kept so the alarm
             handler's `settled` rejects and the runtime retries. A later
             successful write clears it, so a newer deadline still wins. */
          lastFailure = error
          report(
            `[tend relay] the authentication alarm could not be scheduled: ${
              error instanceof Error ? error.message : String(error)
            }`,
          )
        }
      })
    },
    settled: async () => {
      await chain
      if (lastFailure !== undefined) throw lastFailure
    },
  }
}
