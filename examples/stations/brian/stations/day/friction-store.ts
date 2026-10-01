// friction-store.ts — what Day keeps of friction (friction.ts): the records its flows' agents filed and the retrospectives proposed on them, one durable file beside Day's store. A record or a proposal that does not read as one is dropped; a file that does not read is none. Imports friction (types), lib/decode, lib/durable-file, lib/friction.

import { boundedLine, isRecord, isStringArray } from "./lib/decode"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"
import { decodeFrictionRecord, type FrictionRecord } from "./lib/friction"
import { NO_FRICTION, type FrictionBook, type RetroProposal } from "./friction"

const STATES: readonly RetroProposal["state"][] = ["proposed", "asked", "accepted", "refused", "stopping"]
const LINE_AT_MOST = 1000

const isInstant = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0
const isText = (value: unknown): value is string => typeof value === "string" && value.length <= LINE_AT_MOST

const isProposal = (value: unknown): value is RetroProposal =>
  isRecord(value) && boundedLine(value.id, 200) && boundedLine(value.station, 200) && isStringArray(value.records) && isText(value.why) && boundedLine(value.by, 200) &&
  isInstant(value.at) && STATES.includes(value.state as RetroProposal["state"]) && isText(value.reason) && isText(value.run)

const recordsOf = (value: unknown): FrictionRecord[] =>
  (Array.isArray(value) ? value.map(decodeFrictionRecord).filter((record): record is FrictionRecord => record !== null) : [])

const decode = (value: unknown): FrictionBook =>
  (isRecord(value) ? { records: recordsOf(value.records), proposals: Array.isArray(value.proposals) ? value.proposals.filter(isProposal) : [] } : NO_FRICTION)

export type FrictionStore = { read: () => Promise<FrictionBook>; save: (book: FrictionBook) => Promise<void> }

export const frictionStore = (path: string): FrictionStore => ({
  read: async () => {
    const loaded = await loadDurableFile(path, { decode, missing: () => NO_FRICTION })
    return loaded.ok ? loaded.value : NO_FRICTION
  },
  save: (book) => saveDurableFile(path, book),
})
