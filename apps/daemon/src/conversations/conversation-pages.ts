import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { createHash, randomUUID } from "node:crypto"
import {
  CONVERSATION_CONTENT_SEGMENT_BYTES,
  CONVERSATION_INITIAL_TURNS,
  CONVERSATION_MESSAGE_PREVIEW_BYTES,
  CONVERSATION_MESSAGE_PREVIEW_HEAD_BYTES,
  CONVERSATION_OLDER_TURNS,
  CONVERSATION_PAGE_BYTES,
  submittedWords,
  textFingerprint,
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
  "thinkingLevel", "stats", "exit", "forkMessages", "widgets",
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
  byKey: Map<string, number>
  bytes: number
}
type PagedState = ConversationState & { page: ConversationPage }

const json = (value: unknown): string => JSON.stringify(value) ?? "null"
const canonicalJson = (value: unknown): string => JSON.stringify(value, (_key, item) => isRecord(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item) ?? "null"
const hash = (value: string): string => createHash("sha256").update(value).digest("hex")
const object = (value: unknown): Record<string, unknown> | undefined =>
  isRecord(value) ? value : undefined
const pack = (value: unknown): string => Buffer.from(json(value)).toString("base64url")
const fail = (
  code: ConstructorParameters<typeof ConversationReadFailure>[0],
  message: string,
): never => { throw new ConversationReadFailure(code, message) }

const unpack = (value: string): Record<string, unknown> => {
  try {
    if (value.length > 4096 || Buffer.from(value, "base64url").toString("base64url") !== value) throw new Error()
    const parsed = object(JSON.parse(Buffer.from(value, "base64url").toString()))
    if (!parsed) throw new Error()
    return parsed
  } catch {
    return fail("invalid-cursor", "Invalid conversation reference")
  }
}

/** Source objects belong to the authoritative host. Only hashes and row metadata
 * are retained here; previews and full-content buffers are never cached. */

/* ————— what a deferred entry still says —————
 *
 * An entry too large for a page is NOT reduced to a notice: its identity
 * fields survive whole (so the renderer still folds a tool result under the
 * call that made it) and its text survives head-first up to the preview
 * budget, with the omitted remainder counted. Only the tail waits behind a
 * content read. */

const DEFERRED_TEXT = "Content deferred. Open the full content to read this entry."
const decoder = new TextDecoder("utf-8")

const textOf = (content: unknown): string =>
  typeof content === "string" ? content
    : Array.isArray(content)
      ? content.map(block => {
        const b = object(block)
        return b?.type === "text" && typeof b.text === "string" ? b.text : ""
      }).join("")
      : ""

const lines = (text: string): number => text === "" ? 0 : text.split("\n").length

/** The head of `text` within `budget` bytes, cut at a whole line when one
 *  stands near the cut, never mid-character. */
const head = (text: string, budget: number): { text: string; omittedBytes: number; omittedLines: number } => {
  const bytes = Buffer.from(text)
  if (bytes.length <= budget) return { text, omittedBytes: 0, omittedLines: 0 }
  let kept = decoder.decode(bytes.subarray(0, Math.max(0, budget))).replace(/\uFFFD+$/u, "")
  const lastLine = kept.lastIndexOf("\n")
  if (lastLine > kept.length * 0.6) kept = kept.slice(0, lastLine)
  return {
    text: kept,
    omittedBytes: bytes.length - Buffer.byteLength(kept),
    omittedLines: Math.max(0, lines(text) - lines(kept)),
  }
}

/** Head-truncate the readable blocks of a pi content array, keeping the
 *  structural ones (a tool call the renderer folds a result under). */
const shapeBlocks = (blocks: unknown[], budget: number): { blocks: unknown[]; omittedBytes: number; omittedLines: number } => {
  let left = budget
  let omittedBytes = 0
  let omittedLines = 0
  const cutField = (b: Record<string, unknown>, field: "text" | "thinking"): Record<string, unknown> => {
    const cut = head(typeof b[field] === "string" ? b[field] as string : "", left)
    left = Math.max(0, left - Buffer.byteLength(cut.text))
    omittedBytes += cut.omittedBytes
    omittedLines += cut.omittedLines
    return { ...b, [field]: cut.text }
  }
  /* The words spend the budget first, wherever they stand: thinking takes
     only what the words left, so a long deliberation never cuts the answer
     it produced. */
  const words = blocks.map(block => {
    const b = object(block)
    return b?.type === "text" ? cutField(b, "text") : block
  })
  const shaped = words.map(block => {
    const b = object(block)
    /* An image is bytes, not words: the block stays (the row still counts
       it) and its payload does not, so the text preview keeps its budget. */
    if (b?.type === "image") return { type: "image", deferred: true, ...(typeof b.mimeType === "string" ? { mimeType: b.mimeType } : {}) }
    /* An unknown block is not trusted to be small: its own long strings
       are trimmed, so one stranger cannot spend the whole entry's budget. */
    if (b === undefined) return block
    if (b.type === "thinking") return cutField(b, "thinking")
    if (b.type === "text" || b.type === "toolCall") return block
    return Object.fromEntries(
      Object.entries(b).map(([key, held]) =>
        [key, typeof held === "string" && held.length > 512 ? `${held.slice(0, 512)}…` : held]))
  })
  return { blocks: shaped, omittedBytes, omittedLines }
}

/** Long string arguments of a tool call, trimmed — the last resort when the
 *  structural blocks alone still exceed the entry budget. */
const trimArguments = (blocks: unknown[]): unknown[] => blocks.map(block => {
  const b = object(block)
  const args = b?.type === "toolCall" ? object(b.arguments) : undefined
  if (b === undefined || args === undefined) return block
  return {
    ...b,
    arguments: Object.fromEntries(Object.entries(args).map(([key, value]) =>
      [key, typeof value === "string" && value.length > 512 ? `${value.slice(0, 512)}…` : value])),
  }
})

const deferred = (
  shaped: Record<string, unknown>, omittedBytes: number, omittedLines: number,
  /** The whole text this entry was shaped from: its bounded witness travels
   *  with the head so a pending send can still be matched exactly. */
  whole: string,
): Record<string, unknown> => ({
  ...shaped,
  deferred: true,
  ...(whole === "" ? {} : { fingerprint: textFingerprint(whole) }),
  /* A prompt that carried files reaches pi with Tend's manifest appended to
     it. The words the hand actually submitted are witnessed on their own, or
     no send with an attachment could ever be claimed by the one who sent it. */
  ...(submittedWords(whole) === undefined ? {} : { submittedFingerprint: textFingerprint(submittedWords(whole)!) }),
  ...(omittedBytes > 0 ? { omitted: { bytes: omittedBytes, lines: omittedLines } } : {}),
})

const previewOf = (value: unknown, budget = CONVERSATION_MESSAGE_PREVIEW_HEAD_BYTES): unknown => {
  const record = object(value)
  if (record === undefined) {
    const whole = json(value)
    const cut = head(whole, budget)
    return deferred({ role: "unknown", content: [{ type: "text", text: cut.text }] }, cut.omittedBytes, cut.omittedLines, whole)
  }
  /* Structured details (pi's display diff) and image blocks are the part
     that waits: the head text is what the row reads by. */
  const { details: _details, ...rest } = record
  const body = typeof record.output === "string" ? "output"
    : typeof record.summary === "string" ? "summary"
    : null
  let shaped: Record<string, unknown>
  let omittedLines = 0
  /* The words this entry was shaped from, whole: what a pending send is
     matched against once only its head is on the page. */
  const whole = body !== null ? String(record[body]) : textOf(record.content)
  if (body !== null) {
    const cut = head(whole, budget)
    shaped = { ...rest, [body]: cut.text }
    omittedLines = cut.omittedLines
  } else if (Array.isArray(record.content)) {
    const cut = shapeBlocks(record.content, budget)
    shaped = { ...rest, content: cut.blocks }
    omittedLines = cut.omittedLines
  } else {
    /* Content with no words in it (images, an alien shape) leaves the row
       empty rather than putting Tend's sentence in the author's mouth: only
       a non-authored entry is narrated. */
    const cut = head(whole, budget)
    const empty = record.role === "user" || record.role === "assistant" ? "" : DEFERRED_TEXT
    shaped = { ...rest, content: [{ type: "text", text: cut.text === "" ? empty : cut.text }] }
    omittedLines = cut.omittedLines
  }
  /* What the page left behind, counted as one true fact: everything the
     original weighed that the shaped entry does not carry. */
  const weigh = (candidate: unknown): number =>
    Math.max(0, Buffer.byteLength(json(record)) - Buffer.byteLength(json(candidate)))
  let answer = deferred(shaped, weigh(shaped), omittedLines, whole)
  if (Buffer.byteLength(json(answer)) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) return answer
  if (Array.isArray(answer.content)) {
    const trimmed = { ...shaped, content: trimArguments(answer.content) }
    answer = deferred(trimmed, weigh(trimmed), omittedLines, whole)
    if (Buffer.byteLength(json(answer)) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) return answer
  }
  /* Nothing shapeable fits: identity only, and the notice says where the
     entry went. */
  const bare = {
    ...(typeof record.role === "string" ? { role: record.role } : { role: "unknown" }),
    ...(typeof record.toolCallId === "string" ? { toolCallId: record.toolCallId } : {}),
    ...(typeof record.toolName === "string" ? { toolName: record.toolName } : {}),
    ...(record.isError === true ? { isError: true } : {}),
    content: [{ type: "text", text: record.role === "user" || record.role === "assistant" ? "" : DEFERRED_TEXT }],
  }
  return deferred(bare, weigh(bare), omittedLines, whole)
}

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
    const next = { version: hash(canonicalJson(value)), byteLength: Buffer.byteLength(serialized) }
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
    index = {
      facts: cache, timeline, rows, bytes, byKey: new Map(rows.map((row, index) => [row.key, index])),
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
        : state.messages[index.byKey.get(String(data.key)) ?? -1]
      if (value === undefined || facts(value).version !== data.version) {
        return fail("stale-content", "The referenced content changed")
      }
      const bytes = Buffer.from(canonicalJson(value))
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
      const fieldBytes = Buffer.byteLength(json(value))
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
        message = previewOf(value)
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
    /* An oversized progress event is SHAPED, not dropped: a long tool result
       still paints its head where it belongs, and only an event with no
       message to shape costs the live paint its footing. */
    progress: (event: unknown): unknown => {
      const record = object(event)
      /* Widget state is authoritative only in the coarse snapshot that follows
         an accepted replacement. A refusal also needs no renderer paint: keep
         the generic event visible without reflecting opaque identity or text. */
      if (record?.type === "extension_ui_request" && record.method === "setWidget") {
        return { type: "extension_ui_request", method: "setWidget" }
      }
      if (Buffer.byteLength(json(event)) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) return event
      const message = record === undefined ? undefined : object(record.message)
      if (message !== undefined) {
        /* The delta itself is the live paint; an accumulated message riding
           beside it is redundant and shapes away first. */
        const shaped = { ...record, message: previewOf(message) }
        if (Buffer.byteLength(json(shaped)) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) return shaped
        if (record?.assistantMessageEvent !== undefined) {
          const bare = { ...record, message: previewOf(message, 0) }
          if (Buffer.byteLength(json(bare)) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) return bare
        }
      }
      return {
        type: "tend_progress_interrupted",
        reason: "Progress exceeded the preview budget; awaiting authoritative settlement",
      }
    },
    forget: (sessionId: string) => { indexes.delete(sessionId) },
    close: () => { closed = true; indexes.clear() },
  }
}
