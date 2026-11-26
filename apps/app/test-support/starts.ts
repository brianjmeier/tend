import { memoryKeep, type Keep, type MemoryKeep } from "../../../packages/client/src/pairing"
import type { StartNotes } from "../src/regions/starts"

export type MemoryNotes = { readonly notes: StartNotes; readonly kept: (key: string) => string | null }

export const memoryNotes = (): MemoryNotes => {
  const keeps = new Map<string, MemoryKeep>()
  const notes = (key: string): Keep => {
    const held = keeps.get(key) ?? memoryKeep()
    keeps.set(key, held)
    return held
  }
  return { notes, kept: (key) => keeps.get(key)?.text() ?? null }
}
