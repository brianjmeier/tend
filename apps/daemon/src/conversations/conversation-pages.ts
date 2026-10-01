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
import {
  textOfItem,
  type ConversationPreview,
  type ConversationProgressEvent,
  type ConversationSnapshot,
  type ConversationTranscriptRow,
} from "../../../../packages/protocol/src/conversation-wire"
import type { ConversationItem, ConversationPart } from "../../../../packages/tend/src/index"
import { EMPTY_PROGRAM_DESCRIPTION, type ConversationState } from "./conversation-state"

/**
 * Bounded conversation pages over Tend's reading vocabulary (SDK-03 design
 * §5, commit 8). The pager knows items, parts and rows — never a program's
 * message shape: an item too large for its page is shaped head-first by its
 * parts (the words spend the budget before the thinking, a tool's output
 * reads by its head, the program's own `detail` waits behind a content
 * read), and the preview facts ride BESIDE the row, so the item stays the
 * item.
 */

const INDEX_BYTES = 16 * 1024 * 1024
const INDEX_SESSIONS = 32
const CONTROL_BYTES = 128 * 1024
// Conservative reservation for row objects, keys, hashes, weak-map facts and
// replacement bookkeeping. Original items remain owned by the host.
const ROW_OVERHEAD = 640
/* Filled in order against the control budget: `sent` comes last, so a full
   history is what pages out — never the asks, queue or program the
   composer needs to send. */
const CONTROL_FIELDS = [
  "draft", "pendingRequests", "queue", "statusLine", "chips", "widgets", "program", "exit", "modes", "sent",
] as const
type ControlField = (typeof CONTROL_FIELDS)[number]

type SourceFacts = { version: string; byteLength: number }
type Row = SourceFacts & {
  key: string
  entryId: string | null
  user: boolean
}
type Index = {
  facts: WeakMap<object, SourceFacts>
  timeline: ConversationTimeline
  items: readonly ConversationTranscriptRow[]
  rows: Row[]
  byKey: Map<string, number>
  bytes: number
}

/** What the pager pages: the daemon's own state, which is the wire's
 *  snapshot before its page. */
export type PagerState = Omit<ConversationSnapshot, "page"> | ConversationState
export type PagedState = Omit<ConversationSnapshot, "page"> & { page: ConversationPage }

const json = (value: unknown): string => JSON.stringify(value) ?? "null"
const byteLen = (value: unknown): number => Buffer.byteLength(json(value))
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

/* ————— what a shaped item still says —————
 *
 * An item too large for a page is NOT reduced to a notice: its identity
 * survives whole (a tool part keeps its call id, so the renderer still folds
 * a result under the call that made it) and its text survives head-first up
 * to the preview budget, with the omitted remainder counted. Only the tail —
 * and the program's own `detail` — waits behind a content read. */

const decoder = new TextDecoder("utf-8")

const lines = (text: string): number => text === "" ? 0 : text.split("\n").length

/** The head of `text` within `budget` bytes, cut at a whole line when one
 *  stands near the cut, never mid-character. */
const head = (text: string, budget: number): { text: string; omittedBytes: number; omittedLines: number } => {
  const bytes = Buffer.from(text)
  if (bytes.length <= budget) return { text, omittedBytes: 0, omittedLines: 0 }
  let kept = decoder.decode(bytes.subarray(0, Math.max(0, budget))).replace(/�+$/u, "")
  const lastLine = kept.lastIndexOf("\n")
  if (lastLine > kept.length * 0.6) kept = kept.slice(0, lastLine)
  return {
    text: kept,
    omittedBytes: bytes.length - Buffer.byteLength(kept),
    omittedLines: Math.max(0, lines(text) - lines(kept)),
  }
}

const TRIM_STRING = 512

/** Long strings inside a tool's input, trimmed — an opaque value Tend
 *  never reads is not trusted to be small. */
const trimmed = (value: unknown, depth = 0): unknown => {
  if (typeof value === "string") return value.length > TRIM_STRING ? `${value.slice(0, TRIM_STRING)}…` : value
  if (depth >= 4) return typeof value === "object" && value !== null ? "…" : value
  if (Array.isArray(value)) return value.slice(0, 32).map(entry => trimmed(entry, depth + 1))
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).slice(0, 64).map(([key, held]) => [key, trimmed(held, depth + 1)]))
  return value
}

/** Head-truncate the readable parts of an item, keeping the structural
 *  ones. The words spend the budget first, wherever they stand: thinking
 *  takes only what the words left, so a long deliberation never cuts the
 *  answer it produced; a tool's output reads by its head; an image is bytes
 *  in `detail`, not words, and its part stays. */
const shapeParts = (parts: readonly ConversationPart[], budget: number): { parts: ConversationPart[]; omittedLines: number } => {
  let left = budget
  let omittedLines = 0
  const cut = (text: string): string => {
    const shaped = head(text, left)
    left = Math.max(0, left - Buffer.byteLength(shaped.text))
    omittedLines += shaped.omittedLines
    return shaped.text
  }
  const words = parts.map(part => part.kind === "text" ? { ...part, text: cut(part.text) } : part)
  const shaped = words.map((part): ConversationPart => {
    switch (part.kind) {
      case "text":
      case "image":
        return part
      case "thinking":
      case "note":
        return { ...part, text: cut(part.text) }
      case "tool": {
        const { detail: _detail, ...rest } = part
        return {
          ...rest,
          ...(part.input === undefined ? {} : { input: trimmed(part.input) }),
          ...(part.output === undefined ? {} : { output: cut(part.output) }),
        }
      }
    }
  })
  return { parts: shaped, omittedLines }
}

/** The whole text an item was shaped from: what a pending send is matched
 *  against once only its head is on the page — a turn's words, a tool's
 *  output. */
const wholeTextOf = (item: ConversationItem): string => {
  const text = textOfItem(item)
  if (text !== "") return text
  return item.parts.flatMap(part => part.kind === "tool" && part.output !== undefined ? [part.output] : part.kind === "note" ? [part.text] : []).join("")
}

const previewFacts = (
  original: ConversationItem,
  shaped: ConversationItem,
  omittedLines: number,
  whole: string,
): ConversationPreview => {
  const omittedBytes = Math.max(0, byteLen(original) - byteLen(shaped))
  const submitted = submittedWords(whole)
  return {
    ...(omittedBytes > 0 || omittedLines > 0 ? { omitted: { bytes: omittedBytes, lines: omittedLines } } : {}),
    ...(whole === "" ? {} : { fingerprint: textFingerprint(whole) }),
    /* A prompt that carried files reaches the program with Tend's manifest
       appended to it. The words the hand actually submitted are witnessed on
       their own, or no send with an attachment could ever be claimed by the
       one who sent it. */
    ...(submitted === undefined ? {} : { submittedFingerprint: textFingerprint(submitted) }),
  }
}

/** An item shaped to the preview budget, with the facts of what it left
 *  behind. The program's `detail` is the part that waits; the head text is
 *  what the row reads by. */
export const previewOf = (
  item: ConversationItem,
  budget = CONVERSATION_MESSAGE_PREVIEW_HEAD_BYTES,
): { item: ConversationItem; preview: ConversationPreview } => {
  const { detail: _detail, ...rest } = item
  const whole = wholeTextOf(item)
  const cut = shapeParts(item.parts, budget)
  let shaped: ConversationItem = { ...rest, parts: cut.parts }
  if (byteLen(shaped) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) {
    return { item: shaped, preview: previewFacts(item, shaped, cut.omittedLines, whole) }
  }
  /* Nothing shapeable fits: identity only. A tool part keeps its call, so
     the renderer still knows whose result this is; the words are gone. */
  shaped = {
    ...rest,
    parts: item.parts.flatMap((part): ConversationPart[] =>
      part.kind === "tool" ? [{ kind: "tool", callId: part.callId, name: part.name, state: part.state }]
        : part.kind === "image" ? [part]
          : part.kind === "text" ? [{ kind: "text", text: "" }]
            : []),
  }
  return { item: shaped, preview: previewFacts(item, shaped, lines(whole), whole) }
}

const placeholderOf = (field: ControlField): unknown => {
  switch (field) {
    case "draft": return ""
    case "statusLine": return null
    case "exit": return null
    case "program": return EMPTY_PROGRAM_DESCRIPTION
    default: return []
  }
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

  const obtain = (sessionId: string, state: PagerState): Index => {
    if (closed) return fail("resource-limit", "Conversation pager is closed")
    let index = indexes.get(sessionId)
    if (index && index.timeline.epoch === state.epoch && index.items === state.items) {
      indexes.delete(sessionId)
      indexes.set(sessionId, index)
      return index
    }
    if (state.items.length * ROW_OVERHEAD > INDEX_BYTES) {
      return fail("resource-limit", "Conversation index exceeds its memory budget")
    }
    const cache = index?.timeline.epoch === state.epoch
      ? index.facts
      : new WeakMap<object, SourceFacts>()
    const rows: Row[] = state.items.map((row) => ({
      key: "",
      ...facts(row.item, cache),
      entryId: row.cursor ?? null,
      user: row.item.role === "user",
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
      items: state.items,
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
    sessionId: string, state: PagerState, query: ConversationRead = {},
  ): PagedState | ConversationContentAnswer => {
    const index = obtain(sessionId, state)
    if (query.read === "content") {
      const data = unpack(query.contentId)
      validate(index, data, true)
      const value = typeof data.field === "string"
        ? (state as unknown as Record<string, unknown>)[data.field]
        : state.items[index.byKey.get(String(data.key)) ?? -1]?.item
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

    const projected = { ...(state as Omit<ConversationSnapshot, "page">), items: [] as ConversationTranscriptRow[] }
    const details: NonNullable<ConversationPage["details"]> = []
    let controlBytes = 0
    for (const field of CONTROL_FIELDS) {
      const value = state[field]
      const fieldBytes = byteLen(value)
      if (controlBytes + fieldBytes > CONTROL_BYTES) {
        details.push({ field, content: reference(index, value, { field }) })
        ;(projected as unknown as Record<string, unknown>)[field] = placeholderOf(field)
      } else {
        controlBytes += fieldBytes
      }
    }

    const entries: ConversationPageEntry[] = []
    const items: ConversationTranscriptRow[] = []
    let start = anchor
    let end = anchor
    let used = byteLen(projected) + byteLen(details) + 4096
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
      const source = state.items[n]!
      const metadata: ConversationPageEntry = {
        key: row.key, entryId: row.entryId, order: n, version: row.version,
      }
      let shipped: ConversationTranscriptRow = { item: source.item, ...(source.cursor === undefined ? {} : { cursor: source.cursor }) }
      if (row.byteLength > CONVERSATION_MESSAGE_PREVIEW_BYTES) {
        metadata.content = {
          id: token(index, { key: row.key, version: row.version }),
          byteLength: row.byteLength,
        }
        const shaped = previewOf(source.item)
        shipped = { ...shipped, item: shaped.item, preview: shaped.preview }
      }
      const cost = byteLen(shipped) + byteLen(metadata) + 64
      if (used + cost > CONVERSATION_PAGE_BYTES - 4096) break
      used += cost
      if (forward) {
        entries.push(metadata)
        items.push(shipped)
        end = n + 1
      } else {
        entries.unshift(metadata)
        items.unshift(shipped)
        start = n
      }
      // Unknown transcripts and oversized turns advance in bounded entry groups.
      if ((!forward && row.user) || entries.length % 32 === 0) turns++
    }
    if (entries.length === 0 && (forward ? anchor < index.rows.length : anchor > 0)) {
      return fail("resource-limit", "One conversation entry exceeds the page metadata budget")
    }
    projected.items = items
    const page: ConversationPage = {
      timeline: index.timeline, mode, entries, start, end, total: index.rows.length,
      before: start > 0 ? token(index, { anchor: start }) : null,
      after: end < index.rows.length ? token(index, { anchor: end }) : null,
      continuedTurn: (start > 0 && !index.rows[start]?.user) || (end < index.rows.length && !index.rows[end]?.user),
      ...(details.length ? { details } : {}),
    }
    if (byteLen({ ...projected, page }) > CONVERSATION_PAGE_BYTES) {
      return fail("resource-limit", "Conversation page exceeds its byte budget")
    }
    return { ...projected, page }
  }

  const interrupted: ConversationProgressEvent = {
    kind: "interrupted",
    reason: "Progress exceeded the preview budget; awaiting authoritative settlement",
  }

  return {
    snapshot: (sessionId: string, state: PagerState): PagedState =>
      read(sessionId, state) as PagedState,
    read,
    /* An oversized progress event is SHAPED, not dropped: a long tool result
       still paints its head where it belongs, and only an event with no
       item to shape costs the live paint its footing. */
    progress: (event: ConversationProgressEvent): ConversationProgressEvent => {
      if (byteLen(event) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) return event
      if (event.kind === "item") {
        const shaped = previewOf(event.item)
        const bare = { ...event, item: shaped.item, preview: shaped.preview }
        if (byteLen(bare) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) return bare
      }
      if (event.kind === "request") {
        /* The program's own request object is for the daemon's ledger and
           the detail pane; the card is built from the ask alone. */
        const { detail: _detail, ...ask } = event.ask
        const bare = { ...event, ask }
        if (byteLen(bare) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) return bare
      }
      return interrupted
    },
    forget: (sessionId: string) => { indexes.delete(sessionId) },
    close: () => { closed = true; indexes.clear() },
  }
}
