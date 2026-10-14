import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Report } from "../runtime/report"
import type { OwnerClock } from "../runtime/timers"
import type { StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { createMemoryAdmission, type MemoryAdmission, type MemoryProbe } from "./memory-admission"

/** This daemon's machine memory: the line its starts wait in, and the floor
 *  the person set for it, kept in this daemon's own state document. */
export type MachineMemoryOwner = {
  readonly machine: string
  readonly admission: MemoryAdmission
  configure(floorBytes: number | null): Promise<void>
}

const withFloor = (document: StateDocument, floorBytes: number | null): StateDocument => {
  const { memory: _replaced, ...rest } = document
  return floorBytes === null ? rest : { ...rest, memory: { floorBytes } }
}

export const createMachineMemory = (options: {
  readonly machine: string
  readonly scope: DaemonScope
  readonly probe: MemoryProbe
  readonly clock: OwnerClock
  readonly writer: Pick<StateWriter, "current" | "write">
  readonly report: Report
}): MachineMemoryOwner => ({
  machine: options.machine,
  admission: createMemoryAdmission({
    scope: options.scope,
    probe: options.probe,
    clock: options.clock,
    report: options.report,
    floorSetting: () => options.writer.current().memory?.floorBytes ?? null,
  }),
  configure: async (floorBytes) => {
    if (floorBytes !== null && (!Number.isSafeInteger(floorBytes) || floorBytes < 0)) {
      throw new Error("A memory floor is a whole number of bytes.")
    }
    await options.writer.write((document) => withFloor(document, floorBytes))
  },
})
