import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Report } from "../runtime/report"
import type { OwnerClock } from "../runtime/timers"
import type { StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { createHeavyCommands, type HeavyCommands } from "./heavy-commands"
import { createMemoryAdmission, DEFAULT_CPU_LIMIT_PERCENT, type CpuProbe, type MemoryAdmission, type MemoryProbe } from "./memory-admission"
import { createSessionMemory, type ProcessLister, type SessionMemory, type SystemdUser } from "./session-memory"
import { createStartMemory, type ResidentReader, type StartMemory } from "./start-memory"

/** A change to this machine's settings: an absent field keeps its setting,
 *  `null` returns it to its default. */
export type MachineMemoryChange = { readonly floorBytes?: number | null; readonly cpuLimitPercent?: number | null }

/** This daemon's machine memory and CPU: the line its starts and heavy
 *  commands wait in, its agent starts sized by what their programs use,
 *  each session's own share, and the floor and CPU pressure limit the person
 *  set for it, kept in this daemon's own state document. */
export type MachineMemoryOwner = {
  readonly machine: string
  readonly admission: MemoryAdmission
  readonly starts: StartMemory
  readonly sessions: SessionMemory
  readonly heavy: HeavyCommands
  configure(change: MachineMemoryChange): Promise<void>
}

const settingOf = <Key extends string>(key: Key, change: number | null | undefined, kept: number | undefined): Partial<Record<Key, number>> => {
  const value = change === undefined ? kept : change ?? undefined
  return value === undefined ? {} : { [key]: value } as Record<Key, number>
}

const withChange = (document: StateDocument, change: MachineMemoryChange): StateDocument => {
  const { memory: kept, ...rest } = document
  const memory = {
    ...settingOf("floorBytes", change.floorBytes, kept?.floorBytes),
    ...settingOf("cpuLimitPercent", change.cpuLimitPercent, kept?.cpuLimitPercent),
  }
  return Object.keys(memory).length === 0 ? rest : { ...rest, memory }
}

export const isCpuLimit = (percent: number): boolean => Number.isSafeInteger(percent) && percent >= 1 && percent <= 100

export const createMachineMemory = (options: {
  readonly machine: string
  readonly scope: DaemonScope
  readonly probe: MemoryProbe
  readonly cpu: CpuProbe
  readonly resident: ResidentReader
  readonly systemd: SystemdUser
  readonly processes: ProcessLister
  readonly randomId: () => string
  readonly tell: (sessionId: string, text: string) => Promise<void>
  readonly clock: OwnerClock
  readonly writer: Pick<StateWriter, "current" | "write">
  readonly report: Report
}): MachineMemoryOwner => {
  const floorSetting = (): number | null => options.writer.current().memory?.floorBytes ?? null
  const cpuLimitSetting = (): number => options.writer.current().memory?.cpuLimitPercent ?? DEFAULT_CPU_LIMIT_PERCENT
  const admission = createMemoryAdmission({
    scope: options.scope,
    probe: options.probe,
    cpu: options.cpu,
    cpuLimitSetting,
    clock: options.clock,
    report: options.report,
    floorSetting,
  })
  return {
    machine: options.machine,
    admission,
    starts: createStartMemory({ scope: options.scope, admission, resident: options.resident, clock: options.clock, report: options.report }),
    sessions: createSessionMemory({
      scope: options.scope,
      probe: options.probe,
      cpu: options.cpu,
      cpuLimitSetting,
      clock: options.clock,
      floorSetting,
      systemd: options.systemd,
      owns: (sessionId) => {
        const document = options.writer.current()
        return document.stations.some((station) => station.sessions.some((session) => session.id === sessionId)) ||
          document.archived.some((archived) => archived.session.id === sessionId)
      },
      processes: options.processes,
      randomId: options.randomId,
      tell: options.tell,
      report: options.report,
    }),
    heavy: createHeavyCommands({ admission, clock: options.clock }),
    configure: async (change) => {
      const { floorBytes, cpuLimitPercent } = change
      if (floorBytes !== undefined && floorBytes !== null && (!Number.isSafeInteger(floorBytes) || floorBytes < 0)) {
        throw new Error("A memory floor is a whole number of bytes.")
      }
      if (cpuLimitPercent !== undefined && cpuLimitPercent !== null && !isCpuLimit(cpuLimitPercent)) {
        throw new Error("A CPU pressure limit is a whole percentage from 1 to 100.")
      }
      await options.writer.write((document) => withChange(document, change))
    },
  }
}
