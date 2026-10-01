// refinement-record.ts — the prep Backlog keeps (refinement.ts), one durable file beside its state. A file that does not read as a prep is none. Imports refinement (types), lib/decode, lib/durable-file.

import { isRecord } from "./lib/decode"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"
import type { Prep } from "./refinement"

type Stored = { prep: Prep | null }

const isPrep = (value: unknown): value is Prep =>
  isRecord(value) && isRecord(value.meeting) && Array.isArray(value.projects) && isRecord(value.questions) && typeof value.startedAt === "number" && typeof value.isFollowedUp === "boolean"

const decode = (value: unknown): Stored => ({ prep: isRecord(value) && isPrep(value.prep) ? value.prep : null })

export type RefinementRecord = { read: () => Promise<Prep | null>; save: (prep: Prep) => Promise<void> }

export const refinementRecord = (path: string): RefinementRecord => ({
  read: async () => {
    const loaded = await loadDurableFile(path, { decode, missing: () => ({ prep: null }) })
    return loaded.ok ? loaded.value.prep : null
  },
  save: (prep) => saveDurableFile(path, { prep } satisfies Stored),
})
