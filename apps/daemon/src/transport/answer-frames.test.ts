import { expect, test } from "bun:test"
import { createFrameAnswerer, type FrameOut } from "./answer-frames"
import { systemHomeLinkTimers } from "../phone/home-link-timers"
import type { RelayControl } from "../../../../packages/protocol/src/frames"

const req = { t: "req", id: 1, method: "GET", path: "/v1/board/stream", headers: {} } as const
const answererFor = (answer: (request: Request) => Promise<Response>) => createFrameAnswerer({
  answer, timers: systemHomeLinkTimers, now: Date.now, report: () => {},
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
    // Drain any orphan revealed by a failing assertion.
    for (const controller of controllers) {
      try { controller.close() } catch { /* Cancellation already closed it. */ }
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

test("phone uploads carry a 10 MiB attachment; ordinary calls retain their small bound", async () => {
  const bytes = new Uint8Array(10 * 1024 * 1024)
  const body = JSON.stringify({ machine: "local", name: "sample.pdf", mimeType: "application/pdf", base64: Buffer.from(bytes).toString("base64") })
  let received = ""
  const answerer = answererFor(async request => { received = await request.text(); return new Response(null, { status: 204 }) })
  const sent: RelayControl[] = []
  const out: FrameOut = { control: frame => { sent.push(frame); return true }, chunk: () => true }
  await answerer.serve({ ...req, method: "POST", path: "/v1/rpc/machines.upload", body: Buffer.from(body).toString("base64") }, out)
  expect(received).toBe(body)
  expect(sent[0]).toMatchObject({ status: 204 })
  sent.length = 0
  received = ""
  await answerer.serve({ ...req, method: "POST", path: "/v1/rpc/tools", body: Buffer.from("x".repeat(65537)).toString("base64") }, out)
  expect(received).toBe("")
  expect(sent[0]).toMatchObject({ status: 413 })
})
