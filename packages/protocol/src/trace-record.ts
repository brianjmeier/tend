/**
 * The v1 trace-record vocabulary (TEL-01): what one diagnostic observation
 * may say, shared by every runtime that produces or reads one. A record is a
 * span — a stage of a named operation between two readings of the producer's
 * own monotonic clock — and an instantaneous event is a span whose end equals
 * its start. Records correlate by the trace id the diagnostic carrier
 * (diagnostic-context.ts) delivers; they carry no authority, no invocation
 * identity and no application content.
 *
 * Every word is closed: operation names, stages, outcomes and attribute keys
 * are fixed lists, and the one free-form attribute (`procedure`) admits
 * identifiers only. Prompts, code, board contents, tool output, messages and
 * credentials therefore have nowhere to sit, and the decoder refuses a record
 * that tries to carry one under a key of its own. Extend the lists; never
 * rename or remove a word — a copied record must keep decoding.
 */

import type { DiagnosticContextV1 } from "./diagnostic-context"

export const TRACE_RECORD_SCHEMA_VERSION = 1
/** The ownership boundaries of the first traced interaction (a session
 *  rename): renderer intent, client transport, the daemon's wire, the durable
 *  commit, its publication and the renderer seeing the committed revision.
 *  Only `daemon.rpc` has a producer today (daemon-server.ts). */
export const TRACE_NAMES = [
  "renderer.intent",
  "transport.request",
  "daemon.rpc",
  "state.commit",
  "state.publication",
  "renderer.observation",
] as const
export const TRACE_STAGES = ["arrival", "authorization", "execution", "commit", "publication", "outcome"] as const
/** `refused` is the daemon's own no (authority, shape, existence); `error` is
 *  the operation's spoken failure; `cancelled` is the caller leaving;
 *  `unavailable` is infrastructure that could not know the answer. */
export const TRACE_OUTCOMES = ["ok", "refused", "error", "cancelled", "unavailable"] as const
export const TRACE_ATTRIBUTE_KEYS = ["procedure", "arm", "caller", "status", "replay", "bytes"] as const
const TRACE_ARMS = ["socket", "gateway"] as const
const TRACE_CALLERS = ["user", "device", "agent", "forwarded-agent"] as const
/** A procedure name is an identifier, never text: no space, quote or slash. */
export const TRACE_PROCEDURE_LIMIT = 96
export const TRACE_PROCEDURE_PATTERN = /^[A-Za-z0-9_.:-]{1,96}$/
/** Every well-formed record encodes under this many bytes; the bound exists
 *  so a buffer can budget by size without trusting the producer. */
export const TRACE_RECORD_BYTE_LIMIT = 1024

export type TraceName = (typeof TRACE_NAMES)[number]
export type TraceStage = (typeof TRACE_STAGES)[number]
export type TraceOutcome = (typeof TRACE_OUTCOMES)[number]
export type TraceAttributes = {
  readonly procedure?: string
  readonly arm?: (typeof TRACE_ARMS)[number]
  readonly caller?: (typeof TRACE_CALLERS)[number]
  readonly status?: number
  readonly replay?: boolean
  readonly bytes?: number
}
export type TraceRecordV1 = {
  readonly schemaVersion: 1
  /** 32 lowercase hex, never all zero: the carrier's trace id. */
  readonly traceId: string
  /** 16 lowercase hex, never all zero: the producer's own span. */
  readonly spanId: string
  /** The carrier's parent span; absent on a root. */
  readonly parentSpanId?: string
  readonly name: TraceName
  readonly stage: TraceStage
  /** Producer-local monotonic milliseconds; comparable within one process only. */
  readonly start: number
  readonly end: number
  readonly outcome: TraceOutcome
  readonly attributes: TraceAttributes
}
export type TraceDropReason = "invalid" | "unsupported-version" | "oversized" | "forbidden-key"
export type TraceRecordOutcome =
  | { readonly kind: "valid"; readonly record: TraceRecordV1; readonly bytes: number }
  | { readonly kind: "dropped"; readonly reason: TraceDropReason }

const dropped = (reason: TraceDropReason): TraceRecordOutcome => ({ kind: "dropped", reason })
const recordKeys = new Set(["schemaVersion", "traceId", "spanId", "parentSpanId", "name", "stage", "start", "end", "outcome", "attributes"])
const attributeKeys: ReadonlySet<string> = new Set(TRACE_ATTRIBUTE_KEYS)
const isWord = <T extends string>(words: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (words as readonly string[]).includes(value)
const isHex = (value: unknown, length: number): value is string =>
  typeof value === "string" && value.length === length && /^[0-9a-f]+$/.test(value) && !/^0+$/.test(value)
const isClock = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
const attributeRules: Record<(typeof TRACE_ATTRIBUTE_KEYS)[number], (value: unknown) => boolean> = {
  procedure: value => typeof value === "string" && TRACE_PROCEDURE_PATTERN.test(value) && value.length <= TRACE_PROCEDURE_LIMIT,
  arm: value => isWord(TRACE_ARMS, value),
  caller: value => isWord(TRACE_CALLERS, value),
  status: value => Number.isInteger(value) && (value as number) >= 100 && (value as number) <= 599,
  replay: value => typeof value === "boolean",
  bytes: value => Number.isSafeInteger(value) && (value as number) >= 0,
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)

/** The redaction rule: the only way a record enters a buffer, a report or a
 *  sink is through here, and a key outside the vocabulary — at the top or
 *  among the attributes — refuses the whole record as `forbidden-key`
 *  rather than being stripped, so a producer that tried to carry content is
 *  visible in the drop counts. */
export const decodeTraceRecord = (value: unknown): TraceRecordOutcome => {
  if (!isPlainObject(value)) return dropped("invalid")
  for (const key in value) {
    if (Object.hasOwn(value, key) && !recordKeys.has(key)) return dropped("forbidden-key")
  }
  const { schemaVersion, traceId, spanId, name, stage, start, end, outcome, attributes } = value
  if (schemaVersion !== TRACE_RECORD_SCHEMA_VERSION) {
    return dropped(
      typeof schemaVersion === "number" && Number.isSafeInteger(schemaVersion) && schemaVersion >= 0
        ? "unsupported-version" : "invalid",
    )
  }
  if (!isHex(traceId, 32) || !isHex(spanId, 16)) return dropped("invalid")
  const hasParent = Object.hasOwn(value, "parentSpanId")
  if (hasParent && !isHex(value.parentSpanId, 16)) return dropped("invalid")
  if (!isWord(TRACE_NAMES, name) || !isWord(TRACE_STAGES, stage) || !isWord(TRACE_OUTCOMES, outcome)) return dropped("invalid")
  if (!isClock(start) || !isClock(end) || end < start) return dropped("invalid")
  if (!isPlainObject(attributes)) return dropped("invalid")
  const admitted: Record<string, unknown> = {}
  for (const key in attributes) {
    if (!Object.hasOwn(attributes, key)) continue
    if (!attributeKeys.has(key)) return dropped("forbidden-key")
    const attribute = attributes[key]
    if (!attributeRules[key as (typeof TRACE_ATTRIBUTE_KEYS)[number]](attribute)) return dropped("invalid")
    admitted[key] = attribute
  }
  const record: TraceRecordV1 = {
    schemaVersion: 1,
    traceId,
    spanId,
    ...(hasParent ? { parentSpanId: value.parentSpanId as string } : {}),
    name,
    stage,
    start,
    end,
    outcome,
    attributes: admitted as TraceAttributes,
  }
  // Every admitted string is ASCII, so the JSON length is its UTF-8 size.
  const bytes = JSON.stringify(record).length
  return bytes > TRACE_RECORD_BYTE_LIMIT ? dropped("oversized") : { kind: "valid", record, bytes }
}

/** What a valid carrier says about where a record belongs. The parent is
 *  the caller's span; the daemon mints its own with `newSpanId`. */
export const traceCorrelation = (context: DiagnosticContextV1): {
  readonly traceId: string
  readonly parentSpanId: string
  readonly sampled: boolean
} => ({
  traceId: context.traceparent.slice(3, 35),
  parentSpanId: context.traceparent.slice(36, 52),
  sampled: context.traceparent.endsWith("-01"),
})

/** A fresh 16-hex span id; retried until it is not all zero, which W3C
 *  forbids and the decoder refuses. Works wherever `crypto` does. */
export const newSpanId = (): string => {
  const bytes = new Uint8Array(8)
  for (;;) {
    crypto.getRandomValues(bytes)
    if (bytes.some(byte => byte !== 0)) break
  }
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
}
