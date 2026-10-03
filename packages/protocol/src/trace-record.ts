
import type { DiagnosticContextV1 } from "./diagnostic-context"

export const TRACE_RECORD_SCHEMA_VERSION = 1
export const TRACE_NAMES = [
  "renderer.intent",
  "transport.request",
  "daemon.rpc",
  "state.commit",
  "state.publication",
  "renderer.observation",
] as const
export const TRACE_STAGES = ["arrival", "authorization", "execution", "commit", "publication", "outcome"] as const
export const TRACE_OUTCOMES = ["ok", "refused", "error", "cancelled", "unavailable"] as const
export const TRACE_ATTRIBUTE_KEYS = ["procedure", "arm", "caller", "status", "replay", "bytes"] as const
const TRACE_ARMS = ["socket", "gateway"] as const
const TRACE_CALLERS = ["user", "device", "agent", "forwarded-agent"] as const
export const TRACE_PROCEDURE_LIMIT = 96
export const TRACE_PROCEDURE_PATTERN = /^[A-Za-z0-9_.:-]{1,96}$/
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
  readonly traceId: string
  readonly spanId: string
  readonly parentSpanId?: string
  readonly name: TraceName
  readonly stage: TraceStage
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
  const bytes = JSON.stringify(record).length
  return bytes > TRACE_RECORD_BYTE_LIMIT ? dropped("oversized") : { kind: "valid", record, bytes }
}

export const traceCorrelation = (context: DiagnosticContextV1): {
  readonly traceId: string
  readonly parentSpanId: string
  readonly sampled: boolean
} => ({
  traceId: context.traceparent.slice(3, 35),
  parentSpanId: context.traceparent.slice(36, 52),
  sampled: context.traceparent.endsWith("-01"),
})

export const newSpanId = (): string => {
  const bytes = new Uint8Array(8)
  for (;;) {
    crypto.getRandomValues(bytes)
    if (bytes.some(byte => byte !== 0)) break
  }
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
}
