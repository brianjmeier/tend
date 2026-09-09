import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { TRACE_PROCEDURE_LIMIT, TRACE_RECORD_BYTE_LIMIT, type TraceRecordV1 } from "../../../../packages/protocol/src/trace-record"
import { createDaemonRuntime, type DaemonRuntime } from "./daemon-runtime"
import { createTraceCapture, type TraceCaptureView } from "./trace-capture"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

const traceId = "0123456789abcdef0123456789abcdef"
const recordAt = (start: number, attributes: TraceRecordV1["attributes"] = {}): TraceRecordV1 => ({
  schemaVersion: 1,
  traceId,
  spanId: "fedcba9876543210",
  parentSpanId: "0123456789abcdef",
  name: "daemon.rpc",
  stage: "arrival",
  start,
  end: start + 1,
  outcome: "ok",
  attributes,
})
const noDrops = { invalid: 0, "unsupported-version": 0, oversized: 0, "forbidden-key": 0, capacity: 0, closed: 0 }
const starts = (view: TraceCaptureView) => view.records.map(record => record.start)

describe("trace capture", () => {
  test("records synchronously, oldest first, and hands out copies", () => {
    const capture = createTraceCapture({ scope: runtime.scope("services") })
    capture.record(recordAt(1))
    capture.record(recordAt(2))
    const view = capture.read()
    expect(starts(view)).toEqual([1, 2])
    expect(view.dropped).toEqual(noDrops)
    expect(view.bytes).toBe(JSON.stringify(recordAt(1)).length * 2)
    ;(view.records as TraceRecordV1[]).length = 0
    expect(starts(capture.read())).toEqual([1, 2])
  })

  test("a full ring keeps the newest, drops the oldest and counts each drop", () => {
    const capture = createTraceCapture({ scope: runtime.scope("services"), capacity: 3 })
    for (let index = 1; index <= 5; index++) capture.record(recordAt(index))
    const view = capture.read()
    expect(starts(view)).toEqual([3, 4, 5])
    expect(view.dropped.capacity).toBe(2)
    expect(view.capacity).toBe(3)
    for (let index = 6; index <= 9; index++) capture.record(recordAt(index))
    expect(starts(capture.read())).toEqual([7, 8, 9])
    expect(capture.read().dropped.capacity).toBe(6)
  })

  test("the byte bound evicts the oldest until the newest fits, looping when one eviction is not enough, and never sits below one record", () => {
    const size = JSON.stringify(recordAt(1)).length
    const byteLimit = TRACE_RECORD_BYTE_LIMIT
    const fits = Math.floor(byteLimit / size)
    // The test only proves the bound if the ring overflows: guard the arithmetic.
    expect(fits).toBeGreaterThanOrEqual(2)
    expect(fits).toBeLessThan(8)
    const capture = createTraceCapture({ scope: runtime.scope("services"), byteLimit })
    for (let index = 1; index <= 8; index++) capture.record(recordAt(index))
    const full = capture.read()
    expect(full.byteLimit).toBe(byteLimit)
    expect(full.records.length).toBe(fits)
    expect(full.bytes).toBe(fits * size)
    expect(full.bytes).toBeLessThanOrEqual(byteLimit)
    expect(starts(full)).toEqual(Array.from({ length: fits }, (_, offset) => 8 - fits + 1 + offset))
    expect(full.dropped.capacity).toBe(8 - fits)
    // A wide record: too big for the room one eviction makes, admitted after two.
    const wide = recordAt(9, {
      procedure: "p".repeat(TRACE_PROCEDURE_LIMIT),
      arm: "gateway",
      caller: "forwarded-agent",
      status: 599,
      replay: false,
      bytes: Number.MAX_SAFE_INTEGER,
    })
    const wideSize = JSON.stringify(wide).length
    expect(wideSize).toBeGreaterThan(byteLimit - (fits - 1) * size)
    expect(wideSize).toBeLessThanOrEqual(byteLimit - (fits - 2) * size)
    capture.record(wide)
    const after = capture.read()
    expect(starts(after)).toEqual([...starts(full).slice(2), 9])
    expect(after.bytes).toBe((fits - 2) * size + wideSize)
    expect(after.bytes).toBeLessThanOrEqual(byteLimit)
    expect(after.dropped.capacity).toBe(8 - fits + 2)
    const tiny = createTraceCapture({ scope: runtime.scope("services"), byteLimit: 1 })
    tiny.record(recordAt(1))
    expect(tiny.read().byteLimit).toBe(TRACE_RECORD_BYTE_LIMIT)
    expect(starts(tiny.read())).toEqual([1])
  })

  test("a record carrying content under a foreign key is refused, counted and never stored", () => {
    const capture = createTraceCapture({ scope: runtime.scope("services") })
    capture.record({ ...recordAt(1), attributes: { message: "The rename of 'Quarterly plan' failed." } })
    capture.record({ ...recordAt(2), prompt: "Write a poem" })
    capture.record({ ...recordAt(3), schemaVersion: 2 })
    capture.record("not a record")
    capture.record(recordAt(4))
    const view = capture.read()
    expect(starts(view)).toEqual([4])
    expect(view.dropped).toEqual({ ...noDrops, "forbidden-key": 2, "unsupported-version": 1, invalid: 1 })
    expect(JSON.stringify(view)).not.toContain("Quarterly")
  })

  test("never throws into a caller, whatever it is handed", () => {
    const capture = createTraceCapture({ scope: runtime.scope("services") })
    const hostile = new Proxy({}, { ownKeys() { throw new Error("no keys for you") } })
    expect(() => capture.record(hostile)).not.toThrow()
    expect(() => capture.record(undefined)).not.toThrow()
    expect(capture.read().dropped.invalid).toBe(2)
  })

  test("drain empties the ring and keeps the counts; dispose drains to the owner and closes the ring", async () => {
    const drained: TraceCaptureView[] = []
    const capture = createTraceCapture({ scope: runtime.scope("services"), capacity: 2, drained: view => { drained.push(view) } })
    for (let index = 1; index <= 3; index++) capture.record(recordAt(index))
    const first = capture.drain()
    expect(starts(first)).toEqual([2, 3])
    expect(first.dropped.capacity).toBe(1)
    expect(capture.read().records).toEqual([])
    expect(capture.read().bytes).toBe(0)
    expect(capture.read().dropped.capacity).toBe(1)
    capture.record(recordAt(4))
    await runtime.dispose()
    expect(drained.length).toBe(1)
    expect(starts(drained[0]!)).toEqual([4])
    expect(() => capture.record(recordAt(5))).not.toThrow()
    const after = capture.read()
    expect(after.records).toEqual([])
    expect(after.dropped.closed).toBe(1)
  })

  test("a failing drain owner is reported by the runtime, and the ring still closes empty", async () => {
    const own = createDaemonRuntime()
    const capture = createTraceCapture({ scope: own.scope("services"), drained: () => { throw new Error("sink is gone") } })
    capture.record(recordAt(1))
    const failure = await own.dispose().then(() => undefined, (error: unknown) => error)
    expect(failure).toBeInstanceOf(AggregateError)
    expect((failure as AggregateError).errors.map(error => (error as Error).message)).toEqual(["sink is gone"])
    expect(capture.read().records).toEqual([])
    capture.record(recordAt(2))
    expect(capture.read().dropped.closed).toBe(1)
  })
})
