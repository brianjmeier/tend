import { messageOf } from "../../../../packages/protocol/src/errors"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Report } from "../runtime/report"
import type { OwnerClock } from "../runtime/timers"
import { CONVERSATION_START_BYTES, type MemoryAdmission, type StartedBy, type WaitReason } from "./memory-admission"

export const MIB = 1024 ** 2
export const START_FLOOR_BYTES = 256 * MIB
export const START_PERCENTILE = 0.9
export const START_SAMPLES_KEPT = 20
export const START_SAMPLE_MS = 30_000

/** What one process holds resident right now, or `null` once it is gone. */
export type ResidentReader = { read(pid: number): Promise<number | null> }

export type AgentStart = {
  readonly key: string
  readonly program: string
  readonly by: StartedBy
  readonly signal?: AbortSignal
  readonly onWaiting: (reason: WaitReason) => void
}

/** An admitted agent start. `running` ends its reservation once the agent
 *  process is up (`pid`), or with `null` when it never came up. */
export type AgentAdmitted = { running(pid: number | null): void }

export type StartMemory = {
  wait(start: AgentStart): Promise<AgentAdmitted>
  bytesOf(program: string): number
}

export const percentileOf = (samples: readonly number[], share: number): number => {
  const sorted = [...samples].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)]!
}

export const createStartMemory = (options: {
  readonly scope: DaemonScope
  readonly admission: Pick<MemoryAdmission, "wait">
  readonly resident: ResidentReader
  readonly clock: OwnerClock
  readonly report: Report
}): StartMemory => {
  const { clock } = options
  const samples = new Map<string, number[]>()
  const armed = new Set<unknown>()
  options.scope.own(() => {
    for (const handle of armed) clock.clearTimeout(handle)
    armed.clear()
  })

  const bytesOf = (program: string): number => {
    const seen = samples.get(program)
    if (seen === undefined || seen.length === 0) return CONVERSATION_START_BYTES
    return Math.max(START_FLOOR_BYTES, Math.ceil(percentileOf(seen, START_PERCENTILE)))
  }

  const record = (program: string, bytes: number): void => {
    const seen = samples.get(program) ?? []
    samples.set(program, [...seen, bytes].slice(-START_SAMPLES_KEPT))
  }

  const sample = (program: string, pid: number): void => {
    if (!options.scope.accepting) return
    const handle = clock.setTimeout(() => {
      armed.delete(handle)
      options.resident.read(pid).then(
        (bytes) => { if (bytes !== null && bytes > 0) record(program, bytes) },
        (error: unknown) => { options.report(`[tend] the memory "${program}" holds could not be read: ${messageOf(error)}`) },
      )
    }, START_SAMPLE_MS)
    armed.add(handle)
  }

  const wait = async (start: AgentStart): Promise<AgentAdmitted> => {
    const hold = await options.admission.wait({
      key: start.key,
      bytes: bytesOf(start.program),
      by: start.by,
      waitsForCpu: true,
      ...(start.signal === undefined ? {} : { signal: start.signal }),
      onWaiting: start.onWaiting,
    })
    let done = false
    return {
      running: (pid) => {
        if (done) return
        done = true
        hold.settled()
        if (pid !== null) sample(start.program, pid)
      },
    }
  }

  return { wait, bytesOf }
}
