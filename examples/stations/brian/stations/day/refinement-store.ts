// refinement-store.ts — what Day asked Backlog of a refinement prep (refinement.ts), one durable file beside Day's store. A file that does not read is none asked. Imports refinement (types), lib/decode, lib/durable-file.

import { isRecord } from "./lib/decode"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"
import type { RefinementAsk } from "./refinement"

const ASK_STATES: readonly RefinementAsk["state"][] = ["asked", "prepared", "refused"]

const isAsk = (value: unknown): value is RefinementAsk =>
  isRecord(value) && typeof value.id === "string" && Array.isArray(value.projects) && value.projects.every((project) => typeof project === "string") && isRecord(value.meeting) && ASK_STATES.includes(value.state as RefinementAsk["state"]) && typeof value.reason === "string" && typeof value.at === "number"

const decode = (value: unknown): RefinementAsk[] => (isRecord(value) && Array.isArray(value.asks) ? value.asks.filter(isAsk) : [])

export type RefinementAsks = { read: () => Promise<RefinementAsk[]>; save: (asks: readonly RefinementAsk[]) => Promise<void> }

export const refinementAsks = (path: string): RefinementAsks => ({
  read: async () => {
    const loaded = await loadDurableFile(path, { decode, missing: () => [] })
    return loaded.ok ? loaded.value : []
  },
  save: (asks) => saveDurableFile(path, { asks }),
})
