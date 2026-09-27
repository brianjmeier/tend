// store.ts — Day's one durable file: loaded once, saved whole, read back the same after a restart. Imports lib/durable-file and memory.

import { loadDurableFile, saveDurableFile } from "./lib/durable-file"
import { decodeState, EMPTY_STATE, encodeState, STATE, type State } from "./memory"

export type DayStore = { load: () => Promise<State>; save: (next: State) => Promise<State> }

export const createDayStore = (path: string): DayStore => {
  let state: State | null = null
  const load = async (): Promise<State> => {
    if (state !== null) return state
    const loaded = await loadDurableFile(path, { decode: decodeState, missing: () => EMPTY_STATE })
    if (!loaded.ok) throw new Error(`${STATE.name} could not be read: ${loaded.error}`)
    state = loaded.value
    return state
  }
  const save = async (next: State): Promise<State> => {
    await saveDurableFile(path, encodeState(next))
    state = next
    return next
  }
  return { load, save }
}
