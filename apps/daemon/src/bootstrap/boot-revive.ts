
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import type { StateDocument } from "../state/state-document"
import { tendiesIn } from "../state/tendies"
import { report as defaultReport } from "../runtime/report"
import { daemonLog } from "../runtime/daemon-log"
import type { OwnerClock } from "../runtime/timers"

export const BOOT_REVIVE_CONCURRENCY = 2
export const BOOT_REVIVE_GAP_MS = 400

export const interruptedIds = (document: StateDocument, machineId: string): string[] =>
  tendiesIn(document)
    .map((held) => held.session)
    .filter(
      (session) =>
        session.run?.kind === "conversation" &&
        session.machine === machineId &&
        session.run.rest.kind !== "none" &&
        session.run.interruptedTurn !== undefined,
    )
    .map((session) => session.id)

export const standsIn = (current: () => StateDocument, machineId: string) =>
  (id: string): boolean => interruptedIds(current(), machineId).includes(id)

const removedRefusal = (id: string, error: unknown): boolean =>
  error instanceof Error && error.message === `The session "${id}" does not exist.`

export const reviveRestedByDaemon = async ({
  document,
  machineId,
  stands,
  revive,
  stopped,
  concurrency = BOOT_REVIVE_CONCURRENCY,
  gapMs = BOOT_REVIVE_GAP_MS,
  clock,
  report = defaultReport,
  note = (line) => daemonLog.info(line),
}: {
  readonly document: StateDocument
  readonly machineId: string
  readonly stands: (id: string) => boolean
  readonly revive: (id: string) => Promise<void>
  readonly stopped: () => boolean
  readonly concurrency?: number
  readonly gapMs?: number
  readonly clock: OwnerClock
  readonly report?: (line: string) => void
  readonly note?: (line: string) => void
}): Promise<{ readonly attempted: string[]; readonly failed: string[] }> => {
  const queue = interruptedIds(document, machineId)
  const attempted: string[] = []
  const failed: string[] = []
  let nextStartAt = 0
  const lane = async (): Promise<void> => {
    for (;;) {
      if (stopped()) return
      const id = queue.shift()
      if (id === undefined) return
      const now = clock.now()
      const wait = nextStartAt - now
      nextStartAt = Math.max(now, nextStartAt) + gapMs
      if (wait > 0) await new Promise<void>((resolve) => clock.setTimeout(resolve, wait))
      if (stopped()) return
      if (!stands(id)) continue
      attempted.push(id)
      try {
        await revive(id)
      } catch (error) {
        if (removedRefusal(id, error)) {
          note(`boot revive: ${id} was removed before it could revive`)
          continue
        }
        failed.push(id)
        report(
          `[tend] boot revive of "${id}" failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, () => lane()),
  )
  return { attempted, failed }
}

export const startBootRevive = (
  runtime: DaemonRuntime,
  options: Omit<Parameters<typeof reviveRestedByDaemon>[0], "stopped">,
) => {
  runtime.checkpoint()
  let stopping = false
  const running = reviveRestedByDaemon({ ...options, stopped: () => stopping })
  runtime.own(() => { stopping = true; return running.then(() => undefined) })
  return running
}
