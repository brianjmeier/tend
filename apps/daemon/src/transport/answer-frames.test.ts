import { MACHINE_UPLOAD_CHUNK_BYTES } from "../../../../packages/protocol/src/request-limits"
import { afterEach, expect, test } from "bun:test"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { ANSWER_SEND_CEILING_BYTES, ANSWER_SEND_SLICE_BYTES, createFrameAnswerer, type FrameOut } from "./answer-frames"
import { realTimers } from "../runtime/timers"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { RelayControl } from "../../../../packages/protocol/src/frames"

const req = { t: "req", id: 1, method: "GET", path: "/v1/board/stream", headers: {} } as const
const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }
const answererFor = (answer: (request: Request) => Promise<Response>) => createFrameAnswerer({
  scope: fixtureScope(),
  answer, timers: realTimers, now: Date.now, report: () => {},
})

test("a reused request ID retires its old stream and owns the replacement through shutdown", async () => {
  const bodies: ReadableStream<Uint8Array>[] = []
  const controllers: ReadableStreamDefaultController<Uint8Array>[] = []
  const cancelled: number[] = []
  let headSent!: () => void
  const head = new Promise<void>(resolve => { headSent = resolve })
  const answerer = answererFor(async () => {
    const index = bodies.length
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controllers.push(controller) },
      cancel() { cancelled.push(index) },
    })
    bodies.push(body)
    return new Response(body)
  })
  const out: FrameOut = { control: () => { headSent(); return true }, chunk: () => true }
  const first = answerer.serve(req, out)
  await head
  const duplicate = answerer.serve(req, out)
  try {
    expect(bodies).toHaveLength(2)
    expect(cancelled).toEqual([0])
    answerer.abortAll()
    await Promise.all([first, duplicate])
    expect(cancelled).toEqual([0, 1])
    expect(bodies.every(body => !body.locked)).toBe(true)
    expect(answerer.inFlight).toBe(0)
  } finally {
    answerer.abortAll()
    for (const controller of controllers) {
      try { controller.close() } catch {  }
    }
    await Promise.all([first, duplicate])
  }
})

for (const failed of ["head", "chunk"] as const) {
  test(`a failed response ${failed} cancels and unlocks the upstream body`, async () => {
    let cancellations = 0
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array([1])) },
      cancel() { cancellations++ },
    })
    const answerer = answererFor(async () => new Response(body))
    await answerer.serve(req, { control: () => failed !== "head", chunk: () => false })
    expect(cancellations).toBe(1)
    expect(body.locked).toBe(false)
    expect(answerer.inFlight).toBe(0)
  })
}

test("a late response after cancellation is disposed without sending its head", async () => {
  let resolve!: (response: Response) => void
  let cancelled = false
  const body = new ReadableStream({ cancel() { cancelled = true } })
  const answerer = answererFor(() => new Promise(done => { resolve = done }))
  const sent: RelayControl[] = []
  const serving = answerer.serve(req, { control: frame => { sent.push(frame); return true }, chunk: () => true })
  answerer.abortAll()
  resolve(new Response(body))
  await serving
  expect(cancelled).toBe(true)
  expect(body.locked).toBe(false)
  expect(sent).toEqual([])
})

test("framed abort joins late headers and the accepted body's cancellation", async () => {
  const headers = Promise.withResolvers<Response>()
  const cancelled = Promise.withResolvers<void>()
  const cancellation = Promise.withResolvers<void>()
  const body = new ReadableStream<Uint8Array>({ cancel() { cancelled.resolve(); return cancellation.promise } })
  const answerer = answererFor(() => headers.promise)
  const frames: RelayControl[] = []
  const serving = answerer.serve(req, { control(frame) { frames.push(frame); return true }, chunk: () => true })
  let stopped = false
  const closing = Promise.resolve(answerer.abortAll()).then(() => { stopped = true })
  await Bun.sleep(0)
  const beforeHeaders = stopped
  headers.resolve(new Response(body))
  await cancelled.promise
  await Bun.sleep(0)
  const beforeCancel = { stopped, locked: body.locked }
  cancellation.resolve()
  await Promise.all([serving, closing])
  expect(beforeHeaders).toBe(false)
  expect(beforeCancel).toEqual({ stopped: false, locked: true })
  expect(body.locked).toBe(false)
  expect(frames).toEqual([])
})

test("phone uploads carry one whole piece of a file; ordinary calls retain their small bound", async () => {
  const body = JSON.stringify({ machine: "local", upload: "u-1", offset: 0, data: Buffer.alloc(MACHINE_UPLOAD_CHUNK_BYTES).toString("base64") })
  let received = ""
  const answerer = answererFor(async request => { received = await request.text(); return new Response(null, { status: 204 }) })
  const sent: RelayControl[] = []
  const out: FrameOut = { control: frame => { sent.push(frame); return true }, chunk: () => true }
  await answerer.serve({ ...req, method: "POST", path: "/v1/rpc/machines.upload.append", body: Buffer.from(body).toString("base64") }, out)
  expect(received).toBe(body)
  expect(sent[0]).toMatchObject({ status: 204 })
  sent.length = 0
  received = ""
  await answerer.serve({ ...req, method: "POST", path: "/v1/rpc/tools", body: Buffer.from("x".repeat(65537)).toString("base64") }, out)
  expect(received).toBe("")
  expect(sent[0]).toMatchObject({ status: 413 })
})

test("framed retirement joins sibling cancellation after an independent cleanup failure", async () => {
  const runtime = createDaemonRuntime()
  const release = Promise.withResolvers<void>()
  const heads = Promise.withResolvers<void>()
  const failure = new Error("cancel failed")
  let headed = 0
  let secondCancelled = false
  const bodies = [new ReadableStream<Uint8Array>({ cancel() { throw failure } }), new ReadableStream<Uint8Array>({ cancel() { secondCancelled = true; return release.promise } })]
  let next = 0
  const answerer = createFrameAnswerer({ scope: runtime.scope("services"), answer: async () => new Response(bodies[next++]!), timers: realTimers, now: Date.now, report() {} })
  const out: FrameOut = { control() { if (++headed === 2) heads.resolve(); return true }, chunk: () => true }
  const flights = [answerer.serve(req, out), answerer.serve({ ...req, id: 2 }, out)]
  await heads.promise
  let stopped = false
  const closing = answerer.close().catch(error => error).finally(() => { stopped = true })
  await Bun.sleep(0)
  const beforeSibling = { stopped, secondCancelled }
  release.resolve()
  const error = await closing
  await Promise.allSettled(flights)
  await runtime.dispose().catch(() => undefined)
  expect(beforeSibling).toEqual({ stopped: false, secondCancelled: true })
  expect(error).toBe(failure)
  expect(bodies.every(body => !body.locked)).toBe(true)
})

test("framed cancellation recognizes a source's shared abort failure and releases its reader", async () => {
  const shared = new DOMException("source aborted", "AbortError")
  let body!: ReadableStream<Uint8Array>
  const head = Promise.withResolvers<void>()
  const answerer = answererFor(async request => new Response(body = new ReadableStream<Uint8Array>({
    start(controller) { request.signal.addEventListener("abort", () => controller.error(shared), { once: true }) },
  })))
  const serving = answerer.serve(req, { control() { head.resolve(); return true }, chunk: () => true })
  await head.promise
  await answerer.close()
  await serving
  expect(body.locked).toBe(false)
})

test("an answer that cannot drain within the stall window is cut and the cut is reported", async () => {
  const clock = testClock({ startsAt: 0 })
  const reported: string[] = []
  const answerer = createFrameAnswerer({
    scope: fixtureScope(),
    answer: async () => new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([1])) } })),
    timers: clock.timers, now: clock.now, report: (message) => { reported.push(message) }, sendStallMs: 1_000, sendCeilingBytes: 10,
  })
  const controls: RelayControl[] = []
  const out: FrameOut = { control: (frame) => { controls.push(frame); return true }, chunk: () => true, buffered: () => 100 }
  const served = answerer.serve(req, out)
  await clock.whenPending((pending) => pending.length > 0)
  await clock.advance(1_000)
  await served
  expect(controls.at(-1)).toEqual({ t: "abort", id: 1 })
  expect(reported).toEqual(["[tend] an answer to GET /v1/board/stream stalled for 1 s and was cut."])
  await answerer.close()
})

test("one large read is handed out a slice at a time, so the bytes in flight stay near the ceiling", async () => {
  const size = 4 * ANSWER_SEND_CEILING_BYTES
  let sent = 0, drained = 0, peak = 0
  const answerer = answererFor(async () => new Response(new Uint8Array(size)))
  await answerer.serve(req, {
    control: () => true,
    chunk: (_id, bytes) => { sent += bytes.byteLength; peak = Math.max(peak, sent - drained); return true },
    buffered: () => { drained = Math.min(sent, drained + 1024 * 1024); return sent - drained },
  })
  expect(sent).toBe(size)
  expect(peak).toBeLessThanOrEqual(ANSWER_SEND_CEILING_BYTES + ANSWER_SEND_SLICE_BYTES)
})
