/**
 * Connected as it was: the boot sweep that revives every conversation the
 * previous daemon left alive.
 *
 * `bootReconcile` marks a dead daemon's children resting and stamps each
 * record `restedByDaemon` — a fact written down, never inferred, because a
 * graceful stop reconciles too and by the next boot every record already
 * reads `alive: false`. This sweep reads those stamps once, after the wire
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

export const BOOT_REVIVE_CONCURRENCY = 2
export const BOOT_REVIVE_GAP_MS = 400

/** The records the previous daemon left alive, in document order. */
export const restedByDaemonIds = (document: StateDocument): string[] =>
  document.contexts.flatMap((context) =>
    context.sessions
      .filter(
        (session) =>
          session.run?.kind === "conversation" &&
          session.run.restedByDaemon === true,
      )
      .map((session) => session.id),
  )

export const reviveRestedByDaemon = async ({
  document,
  revive,
  stopped,
  concurrency = BOOT_REVIVE_CONCURRENCY,
  gapMs = BOOT_REVIVE_GAP_MS,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  report = defaultReport,
}: {
  readonly document: StateDocument
  /** A person's Revive — session-host `revive(id)`. */
  readonly revive: (id: string) => Promise<void>
  /** Read between items: true once the daemon is stopping. */
  readonly stopped: () => boolean
  readonly concurrency?: number
  readonly gapMs?: number
  readonly sleep?: (ms: number) => Promise<void>
  readonly report?: (line: string) => void
}): Promise<{ readonly attempted: string[]; readonly failed: string[] }> => {
  const queue = restedByDaemonIds(document)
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
      const wait = nextStartAt - Date.now()
      nextStartAt = Math.max(Date.now(), nextStartAt) + gapMs
      if (wait > 0) await sleep(wait)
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
