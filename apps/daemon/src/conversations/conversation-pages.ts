import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { createHash } from "node:crypto"
import {
  CONVERSATION_CONTENT_SEGMENT_BYTES,
  CONVERSATION_INITIAL_TURNS,
  CONVERSATION_MESSAGE_PREVIEW_BYTES,
  CONVERSATION_MESSAGE_PREVIEW_HEAD_BYTES,
  CONVERSATION_OLDER_TURNS,
  CONVERSATION_PAGE_BYTES,
  spokenFingerprint,
  submittedWords,
  textFingerprint,
  ConversationReadFailure,
  type ConversationContentAnswer,
  type ConversationContentRef,
  type ConversationPage,
  type ConversationPageEntry,
  type ConversationRead,
  type ConversationTimeline,
  type Said,
} from "../../../../packages/protocol/src/conversation-pages"
import {
  textOfItem,
  type ConversationPreview,
  type ConversationProgressEvent,
  type ConversationSnapshot,
  type ConversationTranscriptRow,
} from "../../../../packages/protocol/src/conversation-wire"
import type { ConversationItem, ConversationPart } from "../../../../packages/tend/src/index"
import type { ConversationState } from "./conversation-state"
import { countLoad } from "../runtime/main-thread-watch"


const INDEX_BYTES = 16 * 1024 * 1024
const INDEX_SESSIONS = 32
const CONTROL_BYTES = 128 * 1024
const ROW_OVERHEAD = 640
const SLICE_MS = 10
const INDEX_PART = "a transcript index"
const PAGE_PART = "a transcript page"
const CONTROL_FIELDS = [
  "draft", "pendingRequests", "queue", "statusLine", "chips", "widgets", "program", "exit", "deliveries", "sent",
] as const
type ControlField = (typeof CONTROL_FIELDS)[number]

type SourceFacts = { version: string; byteLength: number }
type Shaped = { item: ConversationItem; preview: ConversationPreview }
type Row = {
  key: string
  user: boolean
}
type Index = {
  facts: WeakMap<object, SourceFacts>
  shaped: WeakMap<object, Shaped>
  timeline: ConversationTimeline
  items: readonly ConversationTranscriptRow[]
  prior: readonly ConversationTranscriptRow[]
  priorByCursor: Map<string, ConversationTranscriptRow> | undefined
  rows: Row[]
  byKey: Map<string, number>
  bytes: number
}

export type PagerState = Omit<ConversationSnapshot, "page"> | ConversationState
export type PagedState = Omit<ConversationSnapshot, "page"> & { page: ConversationPage }
export type PageSlicing = {
  readonly now: () => number
  readonly read: () => void
  readonly hold: <T>(part: string, work: () => T) => T
  readonly pause: () => Promise<void>
}

const json = (value: unknown): string => JSON.stringify(value) ?? "null"
const byteLen = (value: unknown): number => Buffer.byteLength(json(value))
const isJsonValue = (value: unknown): boolean =>
  value !== undefined && typeof value !== "function" && typeof value !== "symbol"
const sameJson = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((value, n) => sameJson(isJsonValue(value) ? value : null, isJsonValue(b[n]) ? b[n] : null))
  }
  if (!isRecord(a) || !isRecord(b)) return false
  const keys = Object.keys(a).filter(key => isJsonValue(a[key]))
  if (keys.length !== Object.keys(b).filter(key => isJsonValue(b[key])).length) return false
  return keys.every(key => Object.hasOwn(b, key) && sameJson(a[key], b[key]))
}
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



const decoder = new TextDecoder("utf-8")

const lines = (text: string): number => text === "" ? 0 : text.split("\n").length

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

const trimmed = (value: unknown, depth = 0): unknown => {
  if (typeof value === "string") return value.length > TRIM_STRING ? `${value.slice(0, TRIM_STRING)}…` : value
  if (depth >= 4) return typeof value === "object" && value !== null ? "…" : value
  if (Array.isArray(value)) return value.slice(0, 32).map(entry => trimmed(entry, depth + 1))
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).slice(0, 64).map(([key, held]) => [key, trimmed(held, depth + 1)]))
  return value
}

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

const wholeTextOf = (item: ConversationItem): string => {
  const text = textOfItem(item)
  if (text !== "") return text
  return item.parts.flatMap(part => part.kind === "tool" && part.output !== undefined ? [part.output] : part.kind === "note" ? [part.text] : []).join("")
}

const previewFacts = (
  originalBytes: number,
  shaped: ConversationItem,
  omittedLines: number,
  whole: string,
): ConversationPreview => {
  const omittedBytes = Math.max(0, originalBytes - byteLen(shaped))
  const submitted = submittedWords(whole)
  return {
    ...(omittedBytes > 0 || omittedLines > 0 ? { omitted: { bytes: omittedBytes, lines: omittedLines } } : {}),
    ...(whole === "" ? {} : { fingerprint: spokenFingerprint(whole) }),
    ...(submitted === undefined ? {} : { submittedFingerprint: textFingerprint(submitted) }),
  }
}

/** An oversized row somebody else said ships its letters under the same
 *  head budget as its text: every sender and stamp whole, the words cut in
 *  order. A comment letter is bounded by the mail limit and ships whole. */
export const saidPreviewOf = (said: Said, budget = CONVERSATION_MESSAGE_PREVIEW_HEAD_BYTES): Said => {
  let left = budget
  return {
    letters: said.letters.map((letter) => {
      if (letter.content.kind !== "words") return letter
      const bytes = new TextEncoder().encode(letter.content.body)
      const kept = bytes.subarray(0, Math.max(0, left))
      left -= kept.byteLength
      return kept.byteLength === bytes.byteLength ? letter : { ...letter, content: { kind: "words", body: new TextDecoder().decode(kept) } }
    }),
  }
}

export const previewOf = (
  item: ConversationItem,
  budget = CONVERSATION_MESSAGE_PREVIEW_HEAD_BYTES,
): Shaped => previewMeasured(item, byteLen(item), budget)

const previewMeasured = (item: ConversationItem, originalBytes: number, budget: number): Shaped => {
  const { detail: _detail, ...rest } = item
  const whole = wholeTextOf(item)
  const cut = shapeParts(item.parts, budget)
  let shaped: ConversationItem = { ...rest, parts: cut.parts }
  if (byteLen(shaped) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) {
    return { item: shaped, preview: previewFacts(originalBytes, shaped, cut.omittedLines, whole) }
  }
  shaped = {
    ...rest,
    parts: item.parts.flatMap((part): ConversationPart[] =>
      part.kind === "tool" ? [{ kind: "tool", callId: part.callId, name: part.name, state: part.state }]
        : part.kind === "image" ? [part]
          : part.kind === "text" ? [{ kind: "text", text: "" }]
            : []),
  }
  return { item: shaped, preview: previewFacts(originalBytes, shaped, lines(whole), whole) }
}

const placeholderOf = (field: ControlField, value: unknown): unknown => {
  switch (field) {
    case "draft": return ""
    case "statusLine": return null
    case "exit": return null
    case "program": {
      const { detail: _detail, ...described } = (value as ConversationState["program"])
      return described
    }
    default: return []
  }
}

export const createConversationPager = (
  { incarnation }: { incarnation: string },
) => {
  const indexes = new Map<string, Index>()
  let serial = 0
  let closed = false

  const facts = (value: unknown, cache?: WeakMap<object, SourceFacts>): SourceFacts => {
    const record = object(value)
    const prior = record && cache?.get(record)
    if (prior) return prior
    const canonical = canonicalJson(value)
    const next = { version: hash(canonical), byteLength: Buffer.byteLength(canonical) }
    if (record) cache?.set(record, next)
    return next
  }

  const rowBytes = (key: string, row: ConversationTranscriptRow): number =>
    ROW_OVERHEAD + key.length * 2 + (row.cursor?.length ?? 0) * 2

  const restartReason = (index: Index, state: PagerState): string | undefined => {
    if (index.timeline.epoch !== state.epoch) return "timeline changed"
    if (state.items.length < index.rows.length) return "rows shrank"
    const sameRow = (n: number): boolean => {
      const old = index.items[n]!
      const next = state.items[n]!
      if (old.cursor !== undefined && old.cursor !== next.cursor) return false
      if (old.item === next.item) return true
      if (!sameJson(old.item, next.item)) return false
      const known = index.facts.get(old.item)
      if (known) index.facts.set(next.item, known)
      return true
    }
    if (index.rows.length === 0) return undefined
    if (!sameRow(0)) return "first row rewritten"
    return sameRow(index.rows.length - 1) ? undefined : "last row rewritten"
  }

  const carried = (index: Index, n: number, row: ConversationTranscriptRow): boolean => {
    const at = index.prior[n]
    if (at === undefined) return false
    const old = at.cursor === row.cursor
      ? at
      : row.cursor === undefined ? undefined : priorByCursor(index).get(row.cursor)
    if (old === undefined || old.item === row.item) return false
    const known = index.facts.get(old.item)
    if (known === undefined || !sameJson(old.item, row.item)) return false
    index.facts.set(row.item, known)
    const shaped = index.shaped.get(old.item)
    if (shaped !== undefined) index.shaped.set(row.item, shaped)
    countLoad("transcript row carries")
    return true
  }

  const priorByCursor = (index: Index): Map<string, ConversationTranscriptRow> => {
    index.priorByCursor ??= new Map(index.prior.flatMap(row => row.cursor === undefined ? [] : [[row.cursor, row] as const]))
    return index.priorByCursor
  }

  const rowFacts = (index: Index, n: number, row: ConversationTranscriptRow): SourceFacts => {
    const known = index.facts.get(row.item)
    if (known !== undefined || carried(index, n, row)) return known ?? index.facts.get(row.item)!
    countLoad("transcript row measures")
    return facts(row.item, index.facts)
  }

  const rowPreview = (index: Index, row: ConversationTranscriptRow, measured: SourceFacts): Shaped => {
    const known = index.shaped.get(row.item)
    if (known !== undefined) return known
    const shaped = previewMeasured(row.item, measured.byteLength, CONVERSATION_MESSAGE_PREVIEW_HEAD_BYTES)
    index.shaped.set(row.item, shaped)
    return shaped
  }

  const keep = (sessionId: string, index: Index): Index => {
    indexes.delete(sessionId)
    while (
      indexes.size >= INDEX_SESSIONS ||
      [...indexes.values()].reduce((sum, item) => sum + item.bytes, index.bytes) > INDEX_BYTES
    ) indexes.delete(indexes.keys().next().value!)
    indexes.set(sessionId, index)
    return index
  }

  const obtain = (sessionId: string, state: PagerState): Index => {
    if (closed) return fail("resource-limit", "Conversation pager is closed")
    if (state.items.length * ROW_OVERHEAD > INDEX_BYTES) {
      return fail("resource-limit", "Conversation index exceeds its memory budget")
    }
    const prior = indexes.get(sessionId)
    if (prior && prior.timeline.epoch === state.epoch && prior.items === state.items) return keep(sessionId, prior)
    const restart = prior === undefined ? "built" : restartReason(prior, state)
    if (restart === "built") countLoad("transcript index builds")
    else if (restart !== undefined) countLoad(`transcript index restarts (${restart})`)
    const sameEpoch = prior?.timeline.epoch === state.epoch
    const index: Index = prior !== undefined && restart === undefined
      ? { ...prior, items: state.items, prior: prior.items, priorByCursor: undefined }
      : {
        facts: sameEpoch ? prior.facts : new WeakMap<object, SourceFacts>(),
        shaped: sameEpoch ? prior.shaped : new WeakMap<object, Shaped>(),
        timeline: { sessionId, incarnation, epoch: state.epoch, generation: ++serial },
        items: state.items, prior: sameEpoch ? prior.items : [], priorByCursor: undefined,
        rows: [], byKey: new Map(), bytes: 0,
      }
    let bytes = index.bytes
    for (let n = index.rows.length; n < state.items.length; n++) {
      bytes += rowBytes(`entry-${index.timeline.generation}-${n}`, state.items[n]!)
    }
    if (bytes > INDEX_BYTES) {
      return fail("resource-limit", "Conversation index exceeds its memory budget")
    }
    for (let n = index.rows.length; n < state.items.length; n++) {
      const key = `entry-${index.timeline.generation}-${n}`
      index.rows.push({ key, user: state.items[n]!.item.role === "user" })
      index.byKey.set(key, n)
    }
    index.bytes = bytes
    return keep(sessionId, index)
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

  function* steps(
    sessionId: string, state: PagerState, query: ConversationRead,
  ): Generator<string, PagedState | ConversationContentAnswer, void> {
    const index = obtain(sessionId, state)
    const total = state.items.length
    yield PAGE_PART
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
    let anchor = total
    if (query.read === "older" || query.read === "newer") {
      const data = unpack(query.cursor)
      validate(index, data)
      if (
        !Number.isSafeInteger(data.anchor) ||
        (data.anchor as number) < 0 || (data.anchor as number) > total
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
        const placeholder = placeholderOf(field, value)
        details.push({ field, content: reference(index, value, { field }) })
        ;(projected as unknown as Record<string, unknown>)[field] = placeholder
        controlBytes += byteLen(placeholder)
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
      n >= 0 && n < total;
      n += forward ? 1 : -1
    ) {
      const row = index.rows[n]!
      if (forward && row.user && entries.length > 0) turns++
      if (turns >= limit) break
      if (entries.length > 0) yield PAGE_PART
      const source = state.items[n]!
      const measured = rowFacts(index, n, source)
      const metadata: ConversationPageEntry = {
        key: row.key, entryId: source.cursor ?? null, order: n, version: measured.version,
      }
      let shipped: ConversationTranscriptRow = {
        item: source.item,
        ...(source.cursor === undefined ? {} : { cursor: source.cursor }),
        ...(source.turn === undefined ? {} : { turn: source.turn }),
        ...(source.said === undefined ? {} : { said: source.said }),
      }
      if (measured.byteLength > CONVERSATION_MESSAGE_PREVIEW_BYTES) {
        metadata.content = {
          id: token(index, { key: row.key, version: measured.version }),
          byteLength: measured.byteLength,
        }
        const shaped = rowPreview(index, source, measured)
        shipped = { ...shipped, item: shaped.item, preview: shaped.preview, ...(source.said === undefined ? {} : { said: saidPreviewOf(source.said) }) }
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
      if ((!forward && row.user) || entries.length % 32 === 0) turns++
    }
    if (entries.length === 0 && (forward ? anchor < total : anchor > 0)) {
      return fail("resource-limit", "One conversation entry exceeds the page metadata budget")
    }
    projected.items = items
    const page: ConversationPage = {
      timeline: index.timeline, mode, entries, start, end, total,
      before: start > 0 ? token(index, { anchor: start }) : null,
      after: end < total ? token(index, { anchor: end }) : null,
      continuedTurn: (start > 0 && !index.rows[start]?.user) || (end < total && !index.rows[end]?.user),
      ...(details.length ? { details } : {}),
    }
    if (byteLen({ ...projected, page }) > CONVERSATION_PAGE_BYTES) {
      return fail("resource-limit", "Conversation page exceeds its byte budget")
    }
    return { ...projected, page }
  }

  const read = (
    sessionId: string, state: PagerState, query: ConversationRead = {},
  ): PagedState | ConversationContentAnswer => {
    const work = steps(sessionId, state, query)
    for (;;) {
      const next = work.next()
      if (next.done) return next.value
    }
  }

  const readSliced = async (
    sessionId: string, state: PagerState, query: ConversationRead, slicing: PageSlicing,
  ): Promise<PagedState | ConversationContentAnswer> => {
    slicing.read()
    const work = steps(sessionId, state, query)
    let part = INDEX_PART
    let began = slicing.now()
    for (;;) {
      const next = slicing.hold(part, () => work.next())
      if (next.done) return next.value
      part = next.value
      if (slicing.now() - began < SLICE_MS) continue
      await slicing.pause()
      if (closed) return fail("resource-limit", "Conversation pager is closed")
      began = slicing.now()
    }
  }

  const interrupted: ConversationProgressEvent = {
    kind: "interrupted",
    reason: "Progress exceeded the preview budget; awaiting authoritative settlement",
  }

  return {
    snapshot: (sessionId: string, state: PagerState): PagedState =>
      read(sessionId, state) as PagedState,
    read,
    readSliced,
    progress: (event: ConversationProgressEvent): ConversationProgressEvent => {
      if (byteLen(event) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) return event
      if (event.kind === "item") {
        const shaped = previewOf(event.item)
        const bare = { ...event, item: shaped.item, preview: shaped.preview }
        if (byteLen(bare) <= CONVERSATION_MESSAGE_PREVIEW_BYTES) return bare
      }
      if (event.kind === "request") {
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
