import type { StartMemory } from "../machines/start-memory"

/** A machine with memory to spare: every start goes at once. */
export const plentyOfMemory: Pick<StartMemory, "wait"> = { wait: async () => ({ running: () => {} }) }
