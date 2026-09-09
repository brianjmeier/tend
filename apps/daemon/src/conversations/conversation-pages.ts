import { createHash, randomUUID } from "node:crypto"
import {
  CONVERSATION_CONTENT_SEGMENT_BYTES,
  CONVERSATION_INITIAL_TURNS,
  CONVERSATION_MESSAGE_PREVIEW_BYTES,
  CONVERSATION_OLDER_TURNS,
  CONVERSATION_PAGE_BYTES,
  ConversationReadFailure,
  type ConversationContentAnswer,
  type ConversationContentRef,
  type ConversationPage,
  type ConversationPageEntry,
  type ConversationRead,
  type ConversationTimeline,
} from "../../../../packages/protocol/src/conversation-pages"
import type { ConversationState } from "./conversation-state"

const INDEX_BYTES = 16 * 1024 * 1024
const INDEX_SESSIONS = 32
const CONTROL_BYTES = 128 * 1024
// Conservative reservation for row objects, keys, hashes, weak-map facts and
// replacement bookkeeping. Original messages remain owned by the host.
const ROW_OVERHEAD = 640
const CONTROL_FIELDS = [
  "draft", "pendingRequests", "queue", "statusLines", "model",
  "thinkingLevel", "stats", "exit", "forkMessages",
] as const

type SourceFacts = { version: string; byteLength: number }
type Row = SourceFacts & {
  key: string
  entryId: string | null
  user: boolean
}
type Index = {
  facts: WeakMap<object, SourceFacts>
  timeline: ConversationTimeline
  messages: unknown[]
  ids: Array<string | null>
  rows: Row[]
  bytes: number
}
type PagedState = ConversationState & { page: ConversationPage }

const json = (value: unknown): string => JSON.stringify(value) ?? "null"
const hash = (value: string): string => createHash("sha256").update(value).digest("hex")
const object = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null ? value as Record<string, unknown> : undefined
const pack = (value: unknown): string => Buffer.from(json(value)).toString("base64url")
const fail = (
  code: ConstructorParameters<typeof ConversationReadFailure>[0],
  message: string,
): never => { throw new ConversationReadFailure(code, message) }

const unpack = (value: string): Record<string, unknown> => {
  try {
    if (value.length > 4096) throw new Error()
    const parsed = object(JSON.parse(Buffer.from(value, "base64url").toString()))
    if (!parsed) throw new Error()
    return parsed
  } catch {
    return fail("invalid-cursor", "Invalid conversation reference")
  }
}

/** Source objects belong to the authoritative host. Only hashes and row metadata
 * are retained here; previews and full-content buffers are never cached. */
export const createConversationPager = (
  { incarnation = randomUUID() }: { incarnation?: string } = {},
) => {
  const indexes = new Map<string, Index>()
  let serial = 0
  let closed = false

  const facts = (value: unknown, cache?: WeakMap<object, SourceFacts>): SourceFacts => {
    const record = object(value)
    const prior = record && cache?.get(record)
    if (prior) return prior
    const serialized = json(value)
    const next = { version: hash(serialized), byteLength: Buffer.byteLength(serialized) }
    if (record) cache?.set(record, next)
    return next
  }

  const obtain = (sessionId: string, state: ConversationState): Index => {
    if (closed) return fail("resource-limit", "Conversation pager is closed")
    let index = indexes.get(sessionId)
    if (
      index && index.timeline.epoch === state.epoch &&
      index.messages === state.messages && index.ids === state.messageEntryIds
    ) {
      indexes.delete(sessionId)
      indexes.set(sessionId, index)
      return index
    }
    if (state.messages.length * ROW_OVERHEAD > INDEX_BYTES) {
      return fail("resource-limit", "Conversation index exceeds its memory budget")
    }
    const cache = index?.timeline.epoch === state.epoch
      ? index.facts
      : new WeakMap<object, SourceFacts>()
    const rows: Row[] = state.messages.map((message, n) => ({
      key: "",
      ...facts(message, cache),
      entryId: state.messageEntryIds[n] ?? null,
      user: object(message)?.role === "user",
    }))
    const compatible = index && index.timeline.epoch === state.epoch &&
      rows.length >= index.rows.length && index.rows.every((old, n) =>
        old.version === rows[n]!.version &&
        (old.entryId === null || old.entryId === rows[n]!.entryId))
    const timeline = compatible
      ? index!.timeline
      : { sessionId, incarnation, epoch: state.epoch, generation: ++serial }
    for (let n = 0; n < rows.length; n++) {
      rows[n]!.key = compatible && index!.rows[n]
        ? index!.rows[n]!.key
        : `entry-${timeline.generation}-${n}`
    }
    const bytes = rows.reduce((sum, row) =>
      sum + ROW_OVERHEAD + row.key.length * 2 + (row.entryId?.length ?? 0) * 2, 0)
    if (bytes > INDEX_BYTES) {
      return fail("resource-limit", "Conversation index exceeds its memory budget")
    }
    // Facts belong to the LRU index, rather than a global weak map that could
    // retain metadata for every still-live provider object after index eviction.
    const retainedFacts = compatible ? cache : new WeakMap<object, SourceFacts>()
    if (!compatible) {
      state.messages.forEach((message, n) => {
        const record = object(message)
        if (record) retainedFacts.set(record, {
          version: rows[n]!.version,
          byteLength: rows[n]!.byteLength,
        })
      })
    }
    index = {
      facts: retainedFacts, timeline, rows, bytes,
      messages: state.messages, ids: state.messageEntryIds,
    }
    indexes.delete(sessionId)
    while (
      indexes.size >= INDEX_SESSIONS ||
      [...indexes.values()].reduce((sum, item) => sum + item.bytes, bytes) > INDEX_BYTES
    ) indexes.delete(indexes.keys().next().value!)
    indexes.set(sessionId, index)
    return index
  }

  const token = (index: Index, rest: Record<string, unknown>): string =>
    pack({ ...index.timeline, ...rest })
  const validate = (index: Index, data: Record<string, unknown>, content = false): void => {
    if (Object.entries(index.timeline).some(([key, value]) => data[key] !== value)) {
      fail(content ? "stale-content" : "stale-cursor", "The conversation timeline changed; refresh this view")
    }
  }
  const reference = (
    index: Index, value: unknown, rest: Record<string, unknown>,
  ): ConversationContentRef => {
    const measured = facts(value)
    return {
      id: token(index, { ...rest, version: measured.version }),
      byteLength: measured.byteLength,
    }
  }

  const read = (
    sessionId: string, state: ConversationState, query: ConversationRead = {},
  ): PagedState | ConversationContentAnswer => {
    const index = obtain(sessionId, state)
    if (query.read === "content") {
      const data = unpack(query.contentId)
      validate(index, data, true)
      const value = typeof data.field === "string"
        ? (state as unknown as Record<string, unknown>)[data.field]
        : state.messages[index.rows.findIndex(row => row.key === data.key)]
      if (value === undefined || facts(value).version !== data.version) {
        return fail("stale-content", "The referenced content changed")
      }
      const bytes = Buffer.from(json(value))
      const offset = query.offset ?? 0
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > bytes.length) {
        return fail("invalid-cursor", "Invalid content offset")
      }
      const end = Math.min(bytes.length, offset + CONVERSATION_CONTENT_SEGMENT_BYTES)
      return {
        kind: "content", contentId: query.contentId,
        data: bytes.subarray(offset, end).toString("base64"),
        offset, nextOffset: end < bytes.length ? end : null, byteLength: bytes.length,
      }
    }

    const mode = query.read ?? "recent"
    let anchor = index.rows.length
    if (query.read === "older" || query.read === "newer") {
      const data = unpack(query.cursor)
      validate(index, data)
      if (
        !Number.isSafeInteger(data.anchor) ||
        (data.anchor as number) < 0 || (data.anchor as number) > index.rows.length
      ) return fail("invalid-cursor", "Invalid history boundary")
      anchor = data.anchor as number
    }

    const projected: ConversationState = { ...state, messages: [], messageEntryIds: [] }
    const details: NonNullable<ConversationPage["details"]> = []
    let controlBytes = 0
    for (const field of CONTROL_FIELDS) {
      const value = state[field]
      const fieldBytes = facts(value).byteLength
      if (controlBytes + fieldBytes > CONTROL_BYTES) {
        details.push({ field, content: reference(index, value, { field }) })
        const placeholder = field === "queue" ? { steering: [], followUp: [] }
          : Array.isArray(value) ? []
          : typeof value === "string" ? ""
          : field === "statusLines" ? {} : null
        ;(projected as unknown as Record<string, unknown>)[field] = placeholder
      } else {
        controlBytes += fieldBytes
      }
    }

    const entries: ConversationPageEntry[] = []
    const messages: unknown[] = []
    let start = anchor
    let end = anchor
    let used = Buffer.byteLength(json(projected)) + Buffer.byteLength(json(details)) + 4096
    let turns = 0
    const forward = mode === "newer"
    const limit = mode === "recent" ? CONVERSATION_INITIAL_TURNS : CONVERSATION_OLDER_TURNS
    for (
      let n = forward ? anchor : anchor - 1;
      n >= 0 && n < index.rows.length;
      n += forward ? 1 : -1
    ) {
      const row = index.rows[n]!
      if (forward && row.user && entries.length > 0) turns++
      if (turns >= limit) break
      const value = state.messages[n]
      const metadata: ConversationPageEntry = {
        key: row.key, entryId: row.entryId, order: n, version: row.version,
      }
      let message = value
      if (row.byteLength > CONVERSATION_MESSAGE_PREVIEW_BYTES) {
        metadata.content = {
          id: token(index, { key: row.key, version: row.version }),
          byteLength: row.byteLength,
        }
        const record = object(value)
        message = {
          role: typeof record?.role === "string" ? record.role : "unknown",
          content: [{
            type: "text",
            text: typeof record?.content === "string" ? record.content.slice(0, 1024)
              : "Content deferred. Open full content to read this entry.",
          }],
          deferred: true,
        }
      }
      const cost = Buffer.byteLength(json(message)) + Buffer.byteLength(json(metadata)) + 64
      if (used + cost > CONVERSATION_PAGE_BYTES - 4096) break
      used += cost
      if (forward) {
        entries.push(metadata)
        messages.push(message)
        end = n + 1
      } else {
        entries.unshift(metadata)
        messages.unshift(message)
        start = n
      }
      // Unknown transcripts and oversized turns advance in bounded entry groups.
      if ((!forward && row.user) || entries.length % 32 === 0) turns++
    }
    if (entries.length === 0 && (forward ? anchor < index.rows.length : anchor > 0)) {
      return fail("resource-limit", "One conversation entry exceeds the page metadata budget")
    }
    projected.messages = messages
    projected.messageEntryIds = entries.map(row => row.entryId)
    const page: ConversationPage = {
      timeline: index.timeline, mode, entries, start, end, total: index.rows.length,
      before: start > 0 ? token(index, { anchor: start }) : null,
      after: end < index.rows.length ? token(index, { anchor: end }) : null,
      continuedTurn: (start > 0 && !index.rows[start]?.user) || (end < index.rows.length && !index.rows[end]?.user),
      ...(details.length ? { details } : {}),
    }
    if (Buffer.byteLength(json({ ...projected, page })) > CONVERSATION_PAGE_BYTES) {
      return fail("resource-limit", "Conversation page exceeds its byte budget")
    }
    return { ...projected, page }
  }

  return {
    snapshot: (sessionId: string, state: ConversationState): PagedState =>
      read(sessionId, state) as PagedState,
    read,
    progress: (_sessionId: string, _state: ConversationState, event: unknown): unknown =>
      Buffer.byteLength(json(event)) <= CONVERSATION_MESSAGE_PREVIEW_BYTES ? event : {
        type: "tend_progress_interrupted",
        reason: "Progress exceeded the preview budget; awaiting authoritative settlement",
      },
    forget: (sessionId: string) => { indexes.delete(sessionId) },
    close: () => { closed = true; indexes.clear() },
  }
}
