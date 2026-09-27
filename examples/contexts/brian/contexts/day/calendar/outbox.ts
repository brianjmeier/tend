/** Durable Day → calendar intentions. A provider must address the event by
 * `blockId` and treat a repeated `id` as the same write: a crash after a
 * successful call but before Day's save necessarily replays that call. */
import { decodeName, encodeName, type Block } from "../block"
import { boundedLine, isRecord, isTimestamp } from "../lib/decode"
import type { Direction, Outbound } from "../undo"
import { writtenOf, type Instant } from "../time"

export type CalendarWrite = Outbound & {
  id: string
  blockId: string
  queuedAt: Instant
  attemptedAt?: Instant
  lastError?: string
}
export type CalendarStep = { direction: Direction; position: number; at: Instant; writeIds: string[] }
export type CalendarOutbox = { next: number; writes: CalendarWrite[]; step: CalendarStep | null }
export const EMPTY_CALENDAR_OUTBOX: CalendarOutbox = { next: 1, writes: [], step: null }

const MAX_WRITES = 1_000
const ID_MAX = 300

/** Queue a complete block snapshot before any external call. */
export const enqueueCalendarWrites = (outbox: CalendarOutbox, calls: readonly Outbound[], at: Instant): CalendarOutbox => {
  if (calls.length === 0) return outbox
  if (outbox.writes.length + calls.length > MAX_WRITES) throw new Error("Day's calendar write queue is full.")
  if (!Number.isSafeInteger(outbox.next + calls.length)) throw new Error("Day's calendar write sequence is exhausted.")
  const writes = calls.map((call, index): CalendarWrite => ({
    ...call, id: `calendar:${call.block.id}:${outbox.next + index}`,
    blockId: call.block.id, queuedAt: at,
  }))
  return { ...outbox, next: outbox.next + calls.length, writes: [...outbox.writes, ...writes] }
}

/** The outbound half of undo/redo is durable before the local step moves. */
export const beginCalendarStep = (outbox: CalendarOutbox, calls: readonly Outbound[], direction: Direction, position: number, at: Instant): CalendarOutbox => {
  if (outbox.step !== null) throw new Error("A calendar-backed undo or redo is already pending.")
  const queued = enqueueCalendarWrites(outbox, calls, at)
  return { ...queued, step: { direction, position, at, writeIds: queued.writes.slice(outbox.writes.length).map((write) => write.id) } }
}

export const failedCalendarWrite = (outbox: CalendarOutbox, id: string, reason: string, at: Instant): CalendarOutbox => ({
  ...outbox, writes: outbox.writes.map((write) => write.id === id ? { ...write, attemptedAt: at, lastError: reason } : write),
})

export const sentCalendarWrite = (outbox: CalendarOutbox, id: string): CalendarOutbox => ({
  ...outbox, writes: outbox.writes.filter((write) => write.id !== id),
})

export const calendarStepReady = (outbox: CalendarOutbox): boolean =>
  outbox.step !== null && outbox.step.writeIds.every((id) => !outbox.writes.some((write) => write.id === id))

export const clearCalendarStep = (outbox: CalendarOutbox): CalendarOutbox => ({ ...outbox, step: null })

const writtenBlock = (block: Block) => ({ ...block, name: encodeName(block.name), start: writtenOf(block.start), end: writtenOf(block.end) })
const writtenWrite = (write: CalendarWrite) => ({
  ...write, block: writtenBlock(write.block), queuedAt: writtenOf(write.queuedAt),
  ...(write.attemptedAt === undefined ? {} : { attemptedAt: writtenOf(write.attemptedAt) }),
})

export const encodeCalendarOutbox = (outbox: CalendarOutbox): unknown => ({
  next: outbox.next,
  writes: outbox.writes.map(writtenWrite),
  step: outbox.step === null ? null : { ...outbox.step, at: writtenOf(outbox.step.at) },
})

const blockOf = (value: unknown): Block => {
  if (!isRecord(value) || !boundedLine(value.id, 200) || !isTimestamp(value.start) || !isTimestamp(value.end) ||
      Date.parse(value.end) <= Date.parse(value.start) || typeof value.reason !== "string" ||
      typeof value.repository !== "string" || !(value.purpose === undefined || value.purpose === "afk") ||
      !(value.goalId === undefined || boundedLine(value.goalId, 200))) throw new Error("A queued calendar block is malformed.")
  return {
    id: value.id, name: decodeName(value.name), start: Date.parse(value.start), end: Date.parse(value.end),
    reason: value.reason, repository: value.repository,
    ...(value.purpose === undefined ? {} : { purpose: value.purpose }),
    ...(value.goalId === undefined ? {} : { goalId: value.goalId }),
  }
}

const writeOf = (value: unknown): CalendarWrite => {
  if (!isRecord(value) || !boundedLine(value.id, ID_MAX) || !boundedLine(value.blockId, 200) ||
      !(value.kind === "blockCut" || value.kind === "blockMoved" || value.kind === "blockDropped") ||
      !isTimestamp(value.queuedAt) || !(value.attemptedAt === undefined || isTimestamp(value.attemptedAt)) ||
      !(value.lastError === undefined || typeof value.lastError === "string")) throw new Error("A queued calendar write is malformed.")
  const block = blockOf(value.block)
  if (block.id !== value.blockId) throw new Error("A queued calendar write names another block.")
  return {
    id: value.id, blockId: value.blockId, kind: value.kind, block, queuedAt: Date.parse(value.queuedAt),
    ...(value.attemptedAt === undefined ? {} : { attemptedAt: Date.parse(value.attemptedAt as string) }),
    ...(value.lastError === undefined ? {} : { lastError: value.lastError as string }),
  }
}

const stepOf = (value: unknown): CalendarStep | null => {
  if (value === null) return null
  if (!isRecord(value) || !(value.direction === "undo" || value.direction === "redo") ||
      !Number.isSafeInteger(value.position) || (value.position as number) < 0 || !isTimestamp(value.at) ||
      !Array.isArray(value.writeIds) || !value.writeIds.every((id) => boundedLine(id, ID_MAX))) throw new Error("A queued calendar step is malformed.")
  return { direction: value.direction, position: value.position as number, at: Date.parse(value.at), writeIds: [...value.writeIds] as string[] }
}

export const decodeCalendarOutbox = (value: unknown): CalendarOutbox => {
  if (value === undefined) return EMPTY_CALENDAR_OUTBOX
  if (!isRecord(value) || !Number.isSafeInteger(value.next) || (value.next as number) < 1 ||
      !Array.isArray(value.writes) || value.writes.length > MAX_WRITES) throw new Error("Day's calendar write queue is malformed.")
  const writes = value.writes.map(writeOf)
  if (new Set(writes.map((write) => write.id)).size !== writes.length) throw new Error("Day's calendar write queue repeats an id.")
  return { next: value.next as number, writes, step: stepOf(value.step) }
}
