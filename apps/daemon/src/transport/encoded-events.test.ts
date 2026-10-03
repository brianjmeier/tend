import { testClock } from "../../../../packages/protocol/src/test-clock"
import { expect, test } from "bun:test"
import { encodeConversationEvents, encodeFiniteObject } from "./encoded-events"
import { createStreamObjectConsumer, decodeStreamObjectText, platformGzip, STREAM_CHAT_MAX_BYTES } from "../../../../packages/protocol/src/stream-objects"

test("bounded finite reads compress and reconstruct the exact selected page", async () => {
  const value = { items: [{ content: "x".repeat(400_000) }] }
  const bytes = await encodeFiniteObject(value, { transferId: () => "fixture-transfer", gzip: platformGzip })
  expect(bytes.byteLength).toBeLessThan(20_000)
  expect(await decodeStreamObjectText(new TextDecoder().decode(bytes), { timers: testClock({ startsAt: 0 }).timers })).toEqual(value)
})

test("conversation event encoding preserves logical order and cancels its source", async () => {
  let cancelled = false
  const values = [{ type: "hello" }, { type: "snapshot", text: "x".repeat(100_000) }, { type: "progress", text: "later" }]
  const source = new ReadableStream<Record<string, unknown>>({
    start(controller) { for (const value of values) controller.enqueue(value) },
    cancel() { cancelled = true },
  })
  const stream = encodeConversationEvents(source, { transferId: () => "fixture-transfer", gzip: platformGzip })
  const reader = stream.getReader()
  const seen: unknown[] = []
  let failure: unknown
  const consumer = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, onObject: value => { seen.push(value) }, onFailure: error => { failure = error } })
  while (seen.length < values.length) { const next = await reader.read(); if (next.done) break; await consumer.receive(next.value) }
  await reader.cancel()
  consumer.cancel()
  expect(cancelled).toBe(true)
  expect(failure).toBeUndefined()
  expect(seen).toEqual(values)
})

test("conversation source cannot slip an oversized logical event through small encoding blocks", async () => {
  let cancelled = false
  const stream = encodeConversationEvents(new ReadableStream<Record<string, unknown>>({
    start(controller) { controller.enqueue({ text: "x".repeat(STREAM_CHAT_MAX_BYTES) }) },
    cancel() { cancelled = true },
  }), { transferId: () => "fixture-transfer",})
  const next = await stream.getReader().read()
  expect(JSON.parse(new TextDecoder().decode(next.value))).toMatchObject({ type: "failure", code: "resource-limit" })
  expect(cancelled).toBe(true)
})
