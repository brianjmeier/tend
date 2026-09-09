import { describe, expect, test } from "bun:test"
import {
  decodeTraceRecord,
  newSpanId,
  TRACE_ATTRIBUTE_KEYS,
  TRACE_NAMES,
  TRACE_OUTCOMES,
  TRACE_PROCEDURE_LIMIT,
  TRACE_RECORD_BYTE_LIMIT,
  TRACE_STAGES,
  traceCorrelation,
  type TraceRecordV1,
} from "./trace-record"

const traceId = "0123456789abcdef0123456789abcdef"
const record: TraceRecordV1 = {
  schemaVersion: 1,
  traceId,
  spanId: "fedcba9876543210",
  parentSpanId: "0123456789abcdef",
  name: "daemon.rpc",
  stage: "authorization",
  start: 12.5,
  end: 13.25,
  outcome: "ok",
  attributes: { arm: "socket", caller: "user", procedure: "sessions.rename", status: 200, replay: false, bytes: 42 },
}

const decoded = (value: unknown) => {
  const outcome = decodeTraceRecord(value)
  return outcome.kind === "valid" ? "valid" : outcome.reason
}

describe("trace record v1", () => {
  test("the vocabulary is closed and named", () => {
    expect(TRACE_NAMES).toEqual([
      "renderer.intent", "transport.request", "daemon.rpc", "state.commit", "state.publication", "renderer.observation",
    ])
    expect(TRACE_STAGES).toEqual(["arrival", "authorization", "execution", "commit", "publication", "outcome"])
    expect(TRACE_OUTCOMES).toEqual(["ok", "refused", "error", "cancelled", "unavailable"])
    expect(TRACE_ATTRIBUTE_KEYS).toEqual(["procedure", "arm", "caller", "status", "replay", "bytes"])
  })

  test("a well-formed record decodes to itself with its measured size", () => {
    const outcome = decodeTraceRecord(record)
    expect(outcome.kind).toBe("valid")
    if (outcome.kind !== "valid") return
    expect(outcome.record).toEqual(record)
    expect(outcome.record).not.toBe(record)
    expect(outcome.bytes).toBe(JSON.stringify(record).length)
    expect(outcome.bytes).toBeLessThanOrEqual(TRACE_RECORD_BYTE_LIMIT)
    const { parentSpanId: _parent, ...root } = record
    expect(decodeTraceRecord({ ...root, attributes: {} })).toMatchObject({ kind: "valid", record: { ...root, attributes: {} } })
    expect(decodeTraceRecord({ ...record, start: 5, end: 5 })).toMatchObject({ kind: "valid" })
  })

  test("a record carrying a key outside the closed set is refused, wherever it sits", () => {
    expect(decoded({ ...record, prompt: "Write a poem" })).toBe("forbidden-key")
    expect(decoded({ ...record, attributes: { ...record.attributes, message: "The rename failed." } })).toBe("forbidden-key")
    expect(decoded({ ...record, attributes: { ...record.attributes, "session.title": "x" } })).toBe("forbidden-key")
    expect(decoded({ ...record, attributes: { ...record.attributes, code: "export default 1" } })).toBe("forbidden-key")
    expect(decoded({ ...record, attributes: { board: {} } })).toBe("forbidden-key")
  })

  test("attribute values are identifiers, counts and closed words, never free text", () => {
    expect(decoded({ ...record, attributes: { procedure: "sessions.rename" } })).toBe("valid")
    expect(decoded({ ...record, attributes: { procedure: "actions.ctx_1.open-pr" } })).toBe("valid")
    expect(decoded({ ...record, attributes: { procedure: "please rename this session" } })).toBe("invalid")
    expect(decoded({ ...record, attributes: { procedure: 'x"y' } })).toBe("invalid")
    expect(decoded({ ...record, attributes: { procedure: "" } })).toBe("invalid")
    expect(decoded({ ...record, attributes: { procedure: "a".repeat(TRACE_PROCEDURE_LIMIT) } })).toBe("valid")
    expect(decoded({ ...record, attributes: { procedure: "a".repeat(TRACE_PROCEDURE_LIMIT + 1) } })).toBe("invalid")
    expect(decoded({ ...record, attributes: { arm: "relay" } })).toBe("invalid")
    expect(decoded({ ...record, attributes: { caller: "root" } })).toBe("invalid")
    expect(decoded({ ...record, attributes: { status: 99 } })).toBe("invalid")
    expect(decoded({ ...record, attributes: { status: "200" } })).toBe("invalid")
    expect(decoded({ ...record, attributes: { replay: "yes" } })).toBe("invalid")
    expect(decoded({ ...record, attributes: { bytes: -1 } })).toBe("invalid")
    expect(decoded({ ...record, attributes: { bytes: 1.5 } })).toBe("invalid")
    expect(decoded({ ...record, attributes: [] })).toBe("invalid")
    expect(decoded({ ...record, attributes: null })).toBe("invalid")
  })

  test("identity, vocabulary and clock fields are exact", () => {
    expect(decoded(null)).toBe("invalid")
    expect(decoded([])).toBe("invalid")
    expect(decoded("x")).toBe("invalid")
    expect(decoded({})).toBe("invalid")
    const { attributes: _attributes, ...missingAttributes } = record
    expect(decoded(missingAttributes)).toBe("invalid")
    expect(decoded({ ...record, schemaVersion: 2 })).toBe("unsupported-version")
    expect(decoded({ ...record, schemaVersion: 0 })).toBe("unsupported-version")
    expect(decoded({ ...record, schemaVersion: -1 })).toBe("invalid")
    expect(decoded({ ...record, schemaVersion: "1" })).toBe("invalid")
    expect(decoded({ ...record, traceId: traceId.toUpperCase() })).toBe("invalid")
    expect(decoded({ ...record, traceId: "0".repeat(32) })).toBe("invalid")
    expect(decoded({ ...record, traceId: traceId.slice(1) })).toBe("invalid")
    expect(decoded({ ...record, spanId: "0".repeat(16) })).toBe("invalid")
    expect(decoded({ ...record, parentSpanId: "abc" })).toBe("invalid")
    expect(decoded({ ...record, parentSpanId: undefined })).toBe("invalid")
    expect(decoded({ ...record, name: "session.rename" })).toBe("invalid")
    expect(decoded({ ...record, stage: "queue" })).toBe("invalid")
    expect(decoded({ ...record, outcome: "failed" })).toBe("invalid")
    expect(decoded({ ...record, start: -1 })).toBe("invalid")
    expect(decoded({ ...record, start: Number.NaN })).toBe("invalid")
    expect(decoded({ ...record, end: Number.POSITIVE_INFINITY })).toBe("invalid")
    expect(decoded({ ...record, start: 10, end: 9 })).toBe("invalid")
    expect(decoded({ ...record, start: "10" })).toBe("invalid")
    expect(decoded({ ...record, end: 1e308 })).toBe("valid")
  })

  test("a record keeps under its byte bound by construction", () => {
    const largest: TraceRecordV1 = {
      schemaVersion: 1, traceId, spanId: "fedcba9876543210", parentSpanId: "0123456789abcdef",
      name: "renderer.observation", stage: "authorization", start: 1.7976931348623157e308, end: 1.7976931348623157e308,
      outcome: "unavailable",
      attributes: { procedure: "a".repeat(TRACE_PROCEDURE_LIMIT), arm: "gateway", caller: "forwarded-agent", status: 599, replay: false, bytes: Number.MAX_SAFE_INTEGER },
    }
    const outcome = decodeTraceRecord(largest)
    expect(outcome.kind).toBe("valid")
    if (outcome.kind === "valid") expect(outcome.bytes).toBeLessThanOrEqual(TRACE_RECORD_BYTE_LIMIT)
  })

  test("correlation comes from the diagnostic carrier and span ids are fresh", () => {
    expect(traceCorrelation({ schemaVersion: 1, traceparent: `00-${traceId}-0123456789abcdef-01` })).toEqual({
      traceId, parentSpanId: "0123456789abcdef", sampled: true,
    })
    expect(traceCorrelation({ schemaVersion: 1, traceparent: `00-${traceId}-0123456789abcdef-00` }).sampled).toBe(false)
    const ids = new Set(Array.from({ length: 64 }, () => newSpanId()))
    expect(ids.size).toBe(64)
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{16}$/)
    for (const id of ids) expect(decoded({ ...record, spanId: id })).toBe("valid")
  })
})
