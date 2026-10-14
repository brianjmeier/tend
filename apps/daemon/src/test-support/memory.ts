import type { MemoryAdmission } from "../machines/memory-admission"

/** A machine with memory to spare: every start goes at once. */
export const plentyOfMemory: Pick<MemoryAdmission, "wait"> = { wait: async () => {} }
