import { testClock } from "./test-clock"
import { describe, expect, test } from "bun:test"
import { createStreamObjectConsumer, encodeStreamObject, encodeStreamObjectFailure, STREAM_BOARD_MAX_BYTES, STREAM_RECORD_MAX_BYTES, platformGzip, StreamObjectError, createStreamObjectBudget } from "./stream-objects"
const wire = (value: unknown) => new TextEncoder().encode(JSON.stringify(value) + "\n")
const frames = async (value: unknown, gzip = platformGzip) => { const result: Uint8Array[] = []; for await (const frame of encodeStreamObject(value, { transferId: () => "fixture-transfer", gzip, maxObjectBytes: STREAM_BOARD_MAX_BYTES })) result.push(frame); return result }
test("the wire receiver correlates every block with the caller's transfer identity", async () => {
  const value = { text: "x".repeat(10000) }
  const records = await Array.fromAsync(encodeStreamObject(value, { transferId: () => "controlled-transfer" }))
  expect(records.map(record => JSON.parse(new TextDecoder().decode(record)).transferId)).toEqual([
    "controlled-transfer", "controlled-transfer", "controlled-transfer",
  ])
  const seen: unknown[] = []
  const consumer = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject: value => { seen.push(value) }, onFailure: error => { throw error } })
  for (const record of records) await consumer.receive(record)
  await consumer.closed()
  expect(seen).toEqual([value])
})

describe("bounded stream objects", () => {
  test("idle small records publish synchronously", () => {
    const seen: unknown[] = []; const consumer = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject: v => { seen.push(v) }, onFailure: e => { throw e } })
    expect(consumer.receive(wire({ type: "hello", protocolVersion: 1 }))).toBeUndefined()
    expect(seen).toEqual([{ type: "hello", protocolVersion: 1 }]); consumer.closed()
  })
  test("large opaque multibyte board publishes only after end without the old line bound", async () => {
    const value = { type: "snapshot", protocolVersion: 1, snapshot: { revision: 42, draw: { nested: ["🦋a".repeat(1_100_000)] } } }
    const chunks = await frames(value); const seen: unknown[] = []
    const consumer = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, maxObjectBytes: STREAM_BOARD_MAX_BYTES, onObject: v => { seen.push(v) }, onFailure: e => { throw e } })
    for (const chunk of chunks.slice(0, -1)) { expect(chunk.length).toBeLessThanOrEqual(STREAM_RECORD_MAX_BYTES); await consumer.receive(chunk); expect(seen).toHaveLength(0) }
    await consumer.receive(chunks.at(-1)!); await consumer.closed(); expect(seen).toEqual([value])
  })
  test("identity wins when gzip grows; cancellation never publishes partial objects", async () => {
    const chunks = await frames({ text: "x".repeat(10000) }, async bytes => new Uint8Array(bytes.length + 200))
    expect(JSON.parse(new TextDecoder().decode(chunks[1])).encoding).toBe("identity")
    const seen: unknown[] = []; const errors: StreamObjectError[] = []
    const c = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject: v => { seen.push(v) }, onFailure: e => errors.push(e) })
    await c.receive(chunks[0]!); c.cancel(); for (const chunk of chunks.slice(1)) await c.receive(chunk)
    expect(seen).toEqual([]); expect(errors).toEqual([])
  })
  test("truncated transfers and incorrect order refuse atomically and release reservations", async () => {
    const chunks = await frames({ text: "x".repeat(10000) }); const budget = createStreamObjectBudget(20000)
    const errors: StreamObjectError[] = []; const c = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, budget, onObject: () => { throw Error("partial") }, onFailure: e => errors.push(e) })
    await c.receive(chunks[0]!); expect(budget.usedBytes).toBeGreaterThan(0); await c.receive(chunks.at(-1)!)
    expect(errors[0]?.code).toBe("malformed-transfer"); expect(budget.usedBytes).toBe(0)
    const d = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, budget, onObject: () => {}, onFailure: e => errors.push(e) }); await d.receive(chunks[0]!); await d.closed()
    expect(errors).toHaveLength(2); expect(budget.usedBytes).toBe(0)
  })
  test("aggregate and declared size limits refuse before allocation", async () => {
    const chunks = await frames({ text: "x".repeat(10000) }); const budget = createStreamObjectBudget(11000); const errors: StreamObjectError[] = []
    const make = () => createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, budget, onObject: () => {}, onFailure: e => errors.push(e) })
    const a = make(), b = make(); await a.receive(chunks[0]!); await b.receive(chunks[0]!); expect(errors[0]?.code).toBe("resource-busy"); a.cancel(); expect(budget.usedBytes).toBe(0)
  })
  test("async input queue is bounded and cancelled decompression cannot publish", async () => {
    const chunks = await frames({ text: "x".repeat(10000) }); let resolve!: (bytes: Uint8Array) => void
    const errors: StreamObjectError[] = []; const seen: unknown[] = []
    const c = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, gunzip: () => new Promise(r => { resolve = r }), onObject: v => { seen.push(v) }, onFailure: e => errors.push(e) })
    c.receive(chunks[0]!); const pending = c.receive(chunks[1]!); c.receive(new Uint8Array(1024 * 1024 + 1)); resolve(new Uint8Array(10011)); await pending
    expect(errors[0]?.code).toBe("resource-limit"); expect(seen).toEqual([])
  })
})

test("async semantic consumers hold subsequent records until publication completes", async () => {
  const seen: unknown[] = []; let release!: () => void
  const c = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject: v => { seen.push(v); if (seen.length === 1) return new Promise<void>(r => { release = r }) }, onFailure: e => { throw e } })
  const first = c.receive(wire({ n: 1 })); const second = c.receive(wire({ n: 2 })); expect(seen).toEqual([{ n: 1 }]); release(); await first; await second
  expect(seen).toEqual([{ n: 1 }, { n: 2 }]); await c.closed()
})

test("every disconnect boundary refuses without partial publication", async () => {
  const chunks = await frames({ draw: "🧭".repeat(40000) })
  for (let boundary = 1; boundary < chunks.length; boundary++) {
    const seen: unknown[] = [], errors: StreamObjectError[] = []
    const c = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject: v => { seen.push(v) }, onFailure: e => errors.push(e) })
    for (const chunk of chunks.slice(0, boundary)) await c.receive(chunk)
    await c.closed(); expect(seen).toEqual([]); expect(errors[0]?.code).toBe("malformed-transfer")
  }
})

test("corrupt gzip and excessive decoded output refuse within block budget", async () => {
  const chunks = await frames({ text: "x".repeat(10000) }); const block = JSON.parse(new TextDecoder().decode(chunks[1]))
  const errors: StreamObjectError[] = []
  const c = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject: () => { throw Error("partial") }, onFailure: e => errors.push(e) })
  c.receive(chunks[0]!); await c.receive(wire({ ...block, data: "AAAA" })); expect(errors[0]?.code).toBe("malformed-transfer")
  const bomb = await platformGzip(new Uint8Array(200000), { maxOutputBytes: 1000 })
  const d = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject: () => { throw Error("partial") }, onFailure: e => errors.push(e) })
  d.receive(chunks[0]!); await d.receive(wire({ ...block, data: btoa(String.fromCharCode(...bomb)) })); expect(errors[1]?.code).toBe("resource-limit")
})

test("split outer UTF-8 and incompressible blocks round trip with no record over the limit", async () => {
  const bytes = crypto.getRandomValues(new Uint8Array(60000))
  const value = { opaque: Array.from(bytes, b => String.fromCharCode(b)).join(""), name: "🦋" }
  const chunks = await frames(value); const seen: unknown[] = []
  const c = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject: v => { seen.push(v) }, onFailure: e => { throw e } })
  for (const chunk of chunks) for (let index = 0; index < chunk.length; index += 137) await c.receive(chunk.subarray(index, index + 137))
  await c.closed(); expect(seen).toEqual([value])
})

test("unknown versions, encodings and oversized outer records refuse explicitly", async () => {
  const chunks = await frames({ text: "x".repeat(10000) }); const errors: StreamObjectError[] = []
  const make = () => createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject: () => {}, onFailure: e => errors.push(e) })
  const a = make(); a.receive(wire({ streamObjectVersion: 999, type: "begin", transferId: "x" }))
  const b = make(); b.receive(chunks[0]!); b.receive(wire({ ...JSON.parse(new TextDecoder().decode(chunks[1])), encoding: "zstd" }))
  const c = make(); c.receive(new Uint8Array(STREAM_RECORD_MAX_BYTES).fill(32))
  expect(errors.map(e => e.code)).toEqual(["unsupported-protocol", "unsupported-codec", "resource-limit"])
})

test("finite object text requires exactly one completed answer", async () => {
  const { decodeStreamObjectText } = await import("./stream-objects")
  const value = { items: ["x".repeat(10000)] }; const chunks = await frames(value)
  const text = chunks.map(c => new TextDecoder().decode(c)).join("")
  expect(await decodeStreamObjectText(text, { timers: testClock({ startsAt: 0 }).timers })).toEqual(value)
  await expect(decodeStreamObjectText("", { timers: testClock({ startsAt: 0 }).timers })).rejects.toThrow(/no complete/)
  await expect(decodeStreamObjectText(text + text, { timers: testClock({ startsAt: 0 }).timers })).rejects.toThrow(/multiple/)
  await expect(decodeStreamObjectText(chunks.slice(0, -1).map(c => new TextDecoder().decode(c)).join(""), { timers: testClock({ startsAt: 0 }).timers })).rejects.toThrow(/incomplete/)
})

test("producer refusal terminates an active transfer with its typed reason", async () => {
  const { encodeStreamObjectFailure } = await import("./stream-objects")
  const chunks = await frames({ text: "x".repeat(10000) }); const budget = createStreamObjectBudget(20000); const errors: StreamObjectError[] = []
  const c = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, budget, onObject() { throw Error("partial") }, onFailure: e => errors.push(e) })
  c.receive(chunks[0]!); c.receive(encodeStreamObjectFailure(new StreamObjectError("resource-limit", "Board exceeded its object budget.")))
  expect(errors[0]?.code).toBe("resource-limit"); expect(budget.usedBytes).toBe(0)
})

test("reentrant synchronous delivery queues work without corrupting input accounting", () => {
  const seen: unknown[] = []; const errors: StreamObjectError[] = []
  const c = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject(value) { seen.push(value); if (seen.length === 1) void c.receive(wire({ n: 2 })) }, onFailure: e => errors.push(e) })
  c.receive(wire({ n: 1 })); expect(seen).toEqual([{ n: 1 }, { n: 2 }])
  c.receive(new Uint8Array(1024 * 1024 + 1).fill(10)); expect(errors[0]?.code).toBe("resource-limit")
})

test("a throwing failure callback after asynchronous work rejects receive once", async () => {
  let release!: () => void; let failures = 0; const sentinel = new Error("application failed to handle refusal")
  const c = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject: () => new Promise<void>(r => { release = r }), onFailure() { failures++; throw sentinel } })
  const pending = c.receive(wire({ n: 1 })); c.receive(new TextEncoder().encode("not-json\n")); release()
  await expect(Promise.resolve(pending)).rejects.toBe(sentinel); expect(failures).toBe(1)
})

test("encoder reservations bound concurrent retained objects and release on early return", async () => {
  const budget = createStreamObjectBudget(30000)
  const first = encodeStreamObject({ draw: "x".repeat(20000) }, { transferId: () => "fixture-transfer", budget })
  await first.next(); expect(budget.usedBytes).toBeGreaterThan(20000)
  const second = encodeStreamObject({ draw: "x".repeat(20000) }, { transferId: () => "fixture-transfer", budget })
  await expect(second.next()).rejects.toMatchObject({ code: "resource-busy" })
  await first.return(undefined); expect(budget.usedBytes).toBe(0)
})

test("live EOF discards an incomplete object and closes transiently while finite EOF refuses", async () => {
  const chunks = await frames({ draw: "x".repeat(10000) }); const budget = createStreamObjectBudget(20000); let closed = 0; const errors: StreamObjectError[] = []
  const c = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, allowTruncatedClose: true, budget, onObject() { throw Error("partial") }, onFailure: e => errors.push(e), onClosed() { closed++ } })
  c.receive(chunks[0]!); await c.closed(); expect(closed).toBe(1); expect(errors).toEqual([]); expect(budget.usedBytes).toBe(0)
})

test("partial transfer timeout releases reservations despite transport heartbeats", async () => {
  const clock = testClock({ startsAt: 0 })
  const chunks = await frames({ draw: "x".repeat(10000) }); const budget = createStreamObjectBudget(20000); let closed = 0
  const c = createStreamObjectConsumer({ timers: clock.timers, allowTruncatedClose: true, transferTimeoutMs: 5, budget, onObject() { throw Error("partial") }, onFailure(e) { throw e }, onClosed() { closed++ } })
  c.receive(chunks[0]!); c.receive(new TextEncoder().encode("\n")); await clock.advance(15)
  expect(closed).toBe(1); expect(budget.usedBytes).toBe(0); c.receive(chunks[1]!); expect(budget.usedBytes).toBe(0)
})

test("live shared-budget contention closes for recovery and a later attempt succeeds", async () => {
  const value = { text: "x".repeat(10000) }
  const chunks = await frames(value)
  const budget = createStreamObjectBudget(15000)
  const release = budget.reserve(14000)
  const closes: Array<string | undefined> = []
  const errors: StreamObjectError[] = [], seen: unknown[] = []
  const make = () => createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, allowTruncatedClose: true, budget, onObject: value => { seen.push(value) }, onFailure: error => errors.push(error), onClosed: reason => { closes.push(reason?.code) } })
  const first = make(); await first.receive(chunks[0]!)
  expect(closes).toEqual(["resource-busy"]); expect(errors).toEqual([])
  release()
  const retry = make(); for (const chunk of chunks) await retry.receive(chunk)
  expect(seen).toEqual([value]); retry.cancel(); expect(budget.usedBytes).toBe(0)
})

test("a peer's resource-busy refusal retains its reason while ordinary EOF has none", async () => {
  const closes: Array<string | undefined> = []
  const errors: StreamObjectError[] = []
  const consumer = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, allowTruncatedClose: true, onObject() {}, onFailure: error => errors.push(error), onClosed: reason => closes.push(reason?.code) })
  await consumer.receive(encodeStreamObjectFailure(new StreamObjectError("resource-busy", "the encoder is busy")))
  await consumer.closed()
  expect(closes).toEqual(["resource-busy"])
  expect(errors).toEqual([])
  const ended = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, allowTruncatedClose: true, onObject() {}, onFailure: error => errors.push(error), onClosed: reason => closes.push(reason?.code) })
  await ended.closed()
  expect(closes).toEqual(["resource-busy", undefined])
})

test("fragmented transfer progress keeps an active transfer alive between complete blocks", async () => {
  const clock = testClock({ startsAt: 0 })
  const chunks = await frames({ text: "x".repeat(10000) }, async bytes => bytes)
  let closed = 0; const seen: unknown[] = []
  const consumer = createStreamObjectConsumer({ timers: clock.timers, allowTruncatedClose: true, transferTimeoutMs: 40, onObject: value => { seen.push(value) }, onFailure: error => { throw error }, onClosed: () => { closed++ } })
  await consumer.receive(chunks[0]!)
  for (let offset = 0; offset < chunks[1]!.length; offset += 1000) {
    await clock.advance(10)
    await consumer.receive(chunks[1]!.subarray(offset, offset + 1000))
  }
  await consumer.receive(chunks[2]!)
  expect(closed).toBe(0); expect(seen).toHaveLength(1); consumer.cancel()
})

test("aborting a finite response during decoding discards the answer", async () => {
  const { decodeStreamObjectBytes } = await import("./stream-objects")
  const value = { text: "finite response 😀".repeat(10000) }
  const chunks = await frames(value)
  const abort = new AbortController()
  const answer = decodeStreamObjectBytes(Buffer.concat(chunks), { timers: testClock({ startsAt: 0 }).timers, signal: abort.signal }).catch(error => error)
  abort.abort()
  expect((await answer as Error).name).toBe("AbortError")
  expect(await decodeStreamObjectBytes(Buffer.concat(chunks), { timers: testClock({ startsAt: 0 }).timers })).toEqual(value)
})

describe("the budget's two admissions", () => {
  const settle = () => new Promise<void>(resolve => setImmediate(resolve))
  test("a waiter queues for room and is served in arrival order, ahead of a later one that would fit", async () => {
    const budget = createStreamObjectBudget(1000)
    const held = budget.reserve(800)
    const admitted: string[] = []
    const big = budget.reserveOrWait(500).then(release => { admitted.push("big"); return release })
    const small = budget.reserveOrWait(100).then(release => { admitted.push("small"); return release })
    await settle()
    expect(admitted).toEqual([])
    expect(budget.waitingCount).toBe(2)
    held()
    const releases = [await big, await small]
    expect(admitted).toEqual(["big", "small"])
    expect(budget.usedBytes).toBe(600)
    for (const release of releases) release()
    expect(budget.usedBytes).toBe(0)
  })
  test("an object larger than the whole budget is refused even by the waiting admission", async () => {
    const budget = createStreamObjectBudget(1000)
    const refused = await budget.reserveOrWait(1001).catch(error => error as StreamObjectError)
    expect((refused as StreamObjectError).code).toBe("resource-limit")
    expect(budget.waitingCount).toBe(0)
  })
  test("an aborted waiter leaves the queue and never takes room", async () => {
    const budget = createStreamObjectBudget(1000)
    const held = budget.reserve(1000)
    const controller = new AbortController()
    const waiter = budget.reserveOrWait(500, controller.signal)
    expect(budget.waitingCount).toBe(1)
    controller.abort()
    expect((await waiter.catch(error => error as Error)).name).toBe("AbortError")
    expect(budget.waitingCount).toBe(0)
    held()
    expect(budget.usedBytes).toBe(0)
  })
  test("aborting the head hands the room on: the next waiter that fits is admitted at once", async () => {
    const budget = createStreamObjectBudget(1000)
    const held = budget.reserve(800)
    const controller = new AbortController()
    const big = budget.reserveOrWait(500, controller.signal).catch(error => error as Error)
    const small = budget.reserveOrWait(100)
    expect(budget.waitingCount).toBe(2)
    controller.abort()
    expect((await big as Error).name).toBe("AbortError")
    expect(budget.waitingCount).toBe(0)
    expect(budget.usedBytes).toBe(900)
    ;(await small)()
    held()
    expect(budget.usedBytes).toBe(0)
  })
  test("a stream's object waits out a full budget where a one-shot answer is refused", async () => {
    const budget = createStreamObjectBudget(20000)
    const value = { text: "x".repeat(10000) }
    const held = budget.reserve(19000)
    const refusing = encodeStreamObject(value, { transferId: () => "fixture-transfer", budget, maxObjectBytes: STREAM_BOARD_MAX_BYTES })
    const refusal = await refusing.next().catch(error => error as StreamObjectError)
    expect((refusal as StreamObjectError).code).toBe("resource-busy")
    const patient = encodeStreamObject(value, { transferId: () => "fixture-transfer", budget, maxObjectBytes: STREAM_BOARD_MAX_BYTES, whenBudgetFull: "wait" })
    const opening = patient.next()
    await settle()
    expect(budget.waitingCount).toBe(1)
    held()
    const first = await opening
    expect(first.done).toBe(false)
    const seen: unknown[] = []
    const consumer = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, maxObjectBytes: STREAM_BOARD_MAX_BYTES, onObject: v => { seen.push(v) }, onFailure: e => { throw e } })
    await consumer.receive(first.value!)
    for (;;) { const next = await patient.next(); if (next.done) break; await consumer.receive(next.value) }
    await consumer.closed()
    expect(seen).toEqual([value])
    expect(budget.usedBytes).toBe(0)
  })
})

test("an object is measured in UTF-8 bytes, so multi-byte text past the limit is refused though its characters fit", async () => {
  const value = "é".repeat(600)
  const encode = (maxObjectBytes: number) => Array.fromAsync(encodeStreamObject(value, { transferId: () => "fixture-transfer", maxObjectBytes }))
  await expect(encode(1_000)).rejects.toThrow("Stream object exceeded its decoded byte limit.")
  expect(await encode(1_202)).toHaveLength(1)
})
