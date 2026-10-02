/**
 * Connected as it was: the boot sweep that revives conversations hosted by
 * this daemon when it last stopped.
 *
 * `bootReconcile` stamps a dead daemon's children; a graceful stop stamps
 * those it took down. The sweep reads those facts once, after the wire
 * is open, and revives them through the same verb a person's Revive uses —
 * so the lane re-wears its model and thinking, and every owner hears it.
 *
 * It never holds boot: the caller `void`s it. A few at a time, a breath
 * between starts, so twenty workers do not stampede pi at once; a failure
 * is one line on stderr and the record rests as a failed revive already
 * does (the attempt cleared its stamp, so no boot retries it forever); a
 * daemon stopping mid-sweep ends the sweep between items.
 */

import type { DaemonRuntime } from "../runtime/daemon-runtime"
import type { StateDocument } from "../state/state-document"
import { report as defaultReport } from "../runtime/report"
import type { OwnerClock } from "../runtime/timers"

export const BOOT_REVIVE_CONCURRENCY = 2
export const BOOT_REVIVE_GAP_MS = 400

/** This machine's daemon-rested records, in document order. */
export const restedByDaemonIds = (document: StateDocument, machineId: string): string[] =>
  document.stations.flatMap((station) =>
    station.sessions
      .filter(
        (session) =>
          session.run?.kind === "conversation" &&
          session.machine === machineId &&
          session.run.restedByDaemon === true,
      )
      .map((session) => session.id),
  )

export const reviveRestedByDaemon = async ({
  document,
  machineId,
  revive,
  stopped,
  concurrency = BOOT_REVIVE_CONCURRENCY,
  gapMs = BOOT_REVIVE_GAP_MS,
  clock,
  report = defaultReport,
}: {
  readonly document: StateDocument
  readonly machineId: string
  /** A person's Revive — session-host `revive(id)`. */
  readonly revive: (id: string) => Promise<void>
  /** Read between items: true once the daemon is stopping. */
  readonly stopped: () => boolean
  readonly concurrency?: number
  readonly gapMs?: number
  /** Spaces the starts: read for the next start, armed for the gap. */
  readonly clock: OwnerClock
  readonly report?: (line: string) => void
}): Promise<{ readonly attempted: string[]; readonly failed: string[] }> => {
  const queue = restedByDaemonIds(document, machineId)
  const attempted: string[] = []
  const failed: string[] = []
  let nextStartAt = 0
  const lane = async (): Promise<void> => {
    for (;;) {
      if (stopped()) return
      const id = queue.shift()
      if (id === undefined) return
      /* One clock for every lane: starts are at least a gap apart, whichever
         lane takes the next item. */
      const now = clock.now()
      const wait = nextStartAt - now
      nextStartAt = Math.max(now, nextStartAt) + gapMs
      if (wait > 0) await new Promise<void>((resolve) => clock.timers.setTimeout(resolve, wait))
      if (stopped()) return
      attempted.push(id)
      try {
        await revive(id)
      } catch (error) {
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
