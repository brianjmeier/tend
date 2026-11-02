import type { SessionMemory } from "../machines/session-memory"
import type { StartMemory } from "../machines/start-memory"

/** A machine with memory to spare and no session shares: every start goes
 *  at once, and launches as its program said. */
export const plentyOfMemory: Pick<StartMemory, "wait"> & Pick<SessionMemory, "launch"> = {
  wait: async () => ({ running: () => {} }),
  launch: async (_sessionId, program) => ({ ...program, running: () => {}, ended: () => {} }),
}
