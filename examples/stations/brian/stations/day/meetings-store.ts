// meetings-store.ts — what Day keeps of meeting transcripts (meeting-transcripts.ts): the reads it asked Workers for and the meetings Brian set to be read every time, one durable file beside Day's store. A read or a setting that does not read as one is dropped; a file that does not read is none. Imports meeting-transcripts (types), lib/decode, lib/durable-file.

import { boundedLine, isRecord } from "./lib/decode"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"
import { NO_MEETINGS, type AutomaticMeeting, type MeetingRead, type MeetingsRecord } from "./meeting-transcripts"

const READ_STATES: readonly MeetingRead["state"][] = ["asked", "started", "refused"]
const LINE_AT_MOST = 400

const isInstant = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0
const isLine = (value: unknown): value is string => boundedLine(value, LINE_AT_MOST)

const isRead = (value: unknown): value is MeetingRead =>
  isRecord(value) && isLine(value.id) && isLine(value.title) && isLine(value.series) && isLine(value.key) && isInstant(value.start) && isInstant(value.end) && isInstant(value.at) &&
  typeof value.isRecurring === "boolean" && typeof value.isAutomatic === "boolean" && READ_STATES.includes(value.state as MeetingRead["state"]) && typeof value.reason === "string"

const isAutomatic = (value: unknown): value is AutomaticMeeting => isRecord(value) && isLine(value.series) && isLine(value.title) && isInstant(value.at)

const listOf = <T>(value: unknown, holds: (each: unknown) => each is T): T[] => (Array.isArray(value) ? value.filter(holds) : [])

const decode = (value: unknown): MeetingsRecord => (isRecord(value) ? { reads: listOf(value.reads, isRead), automatic: listOf(value.automatic, isAutomatic) } : NO_MEETINGS)

export type MeetingsStore = { read: () => Promise<MeetingsRecord>; save: (record: MeetingsRecord) => Promise<void> }

export const meetingsStore = (path: string): MeetingsStore => ({
  read: async () => {
    const loaded = await loadDurableFile(path, { decode, missing: () => NO_MEETINGS })
    return loaded.ok ? loaded.value : NO_MEETINGS
  },
  save: (record) => saveDurableFile(path, record),
})
